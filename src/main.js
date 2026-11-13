const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, ipcMain, shell, safeStorage, dialog } = require('electron');
const log = require('electron-log/main');
const { setupUpdater } = require('./updater');
const umay = require('./umay');
const { createKeystore, readCliKey } = require('./keystore');
const { createChatStore } = require('./chats');
const { createToolbox } = require('./tools');
const { runTurn } = require('./agent');

// A development run (npm start) keeps its own data: otherwise it shares the installed app's single-instance
// lock, quits at once when the installed app is open and brings that window forward instead.
if (!app.isPackaged) app.setPath('userData', path.join(app.getPath('appData'), 'Umay Code (geliştirme)'));

log.initialize();
log.info(`Umay Code ${app.getVersion()} başlıyor`);

// One window: a second launch brings the open one forward.
if (!app.requestSingleInstanceLock()) app.quit();

let win;
const getWindow = () => (win && !win.isDestroyed() ? win : null);

function createWindow() {
  win = new BrowserWindow({
    width: 1100,
    height: 720,
    minWidth: 720,
    minHeight: 480,
    title: 'Umay Code',
    backgroundColor: '#0d0d10',
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'renderer', 'icon.png'),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Umay keeps working while the window is in the background; its progress and approval boxes must be
      // drawn by the time the user looks again.
      backgroundThrottling: false,
    },
  });
  win.once('ready-to-show', () => win.show());
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  // Links open in the browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    // Web pages, and the local servers Umay starts (http://localhost:PORT).
    if (/^https:\/\//.test(url) || /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', event => event.preventDefault());
}

app.on('second-instance', () => {
  const current = getWindow();
  if (!current) return;
  if (current.isMinimized()) current.restore();
  current.focus();
});

// The version that ran last time, so the first start after an update can say what changed.
const updatedFrom = (() => {
  const file = path.join(app.getPath('userData'), 'surum.json');
  let previous = null;
  try { previous = JSON.parse(fs.readFileSync(file, 'utf8')).version ?? null; } catch { /* first start */ }
  try { fs.writeFileSync(file, JSON.stringify({ version: app.getVersion() })); } catch { /* not important */ }
  return previous && previous !== app.getVersion() ? previous : null;
})();
if (updatedFrom) log.info(`${updatedFrom} sürümünden güncellendi`);

ipcMain.handle('app:info', () => ({ version: app.getVersion(), packaged: app.isPackaged, updatedFrom }));

setupUpdater({ app, ipcMain, getWindow });

// ---------- Umay ----------

const keys = createKeystore({ app, safeStorage });
const chats = createChatStore({ dir: app.getPath('userData') });
const running = new Map();

ipcMain.handle('key:status', async () => {
  if (keys.has()) return { saved: true };
  // A key Umay CLI saved for this Windows user can be taken over with one click.
  return { saved: false, cli: Boolean(await readCliKey()) };
});
ipcMain.handle('key:save', async (_event, key) => {
  const accepted = await umay.verifyKey(String(key ?? '').trim());
  if (accepted === false) return { ok: false, message: 'Umay bu anahtarı kabul etmedi. Panelden kopyalayıp tekrar yapıştır.' };
  keys.save(key);
  return { ok: true, checked: accepted === true };
});
ipcMain.handle('key:import-cli', async () => {
  const key = await readCliKey();
  if (!key) return { ok: false, message: 'Umay CLI’nin kayıtlı anahtarı okunamadı.' };
  if ((await umay.verifyKey(key)) === false) return { ok: false, message: 'Umay CLI’deki anahtar artık kabul edilmiyor.' };
  keys.save(key);
  return { ok: true };
});
ipcMain.handle('key:delete', () => { keys.remove(); return { ok: true }; });

ipcMain.handle('models:list', () => umay.listModels());
ipcMain.handle('models:names', () => umay.MODEL_NAMES);

ipcMain.handle('chats:list', () => chats.list());
ipcMain.handle('chats:save', (_event, chat) => chats.save(chat));
ipcMain.handle('chats:delete', (_event, id) => { chats.remove(String(id)); return true; });

// The reply streams back as chat:event messages carrying the request id. With a project folder the turn may
// call tools; calls that change files or run commands wait for chat:approve from the window.
const toolboxes = new Map();
const approvals = new Map();
const alwaysByChat = new Map();
// Keyed by the resolved path: "C:/x" and "C:\x" are one folder with one set of processes and one undo list.
const folderKey = folder => (process.platform === 'win32' ? path.resolve(folder).toLowerCase() : path.resolve(folder));
const toolboxFor = folder => {
  const key = folderKey(folder);
  if (!toolboxes.has(key)) toolboxes.set(key, createToolbox(folder, { onProcessChange: sendProcesses }));
  return toolboxes.get(key);
};

// Background processes of every project folder, for the strip above the composer.
const allProcesses = () => [...toolboxes.values()].flatMap(toolbox => toolbox.processes.list());
function sendProcesses() { getWindow()?.webContents.send('process:update', allProcesses()); }
ipcMain.handle('process:list', () => allProcesses());
ipcMain.handle('process:stop', async (_event, { folder, id }) => {
  const toolbox = toolboxes.get(folderKey(String(folder)));
  if (!toolbox) return false;
  try { await toolbox.processes.stop(String(id)); return true; } catch { return false; }
});
// Only an address on this computer opens in the browser.
ipcMain.handle('process:open', (_event, url) => {
  try {
    const target = new URL(String(url));
    if (!['http:', 'https:'].includes(target.protocol) || !['localhost', '127.0.0.1', '[::1]'].includes(target.hostname)) return false;
    shell.openExternal(target.href);
    return true;
  } catch { return false; }
});

// Nothing Umay started keeps running after the app closes.
let quitting = false;
app.on('before-quit', event => {
  if (quitting || !allProcesses().some(item => item.status === 'running')) return;
  event.preventDefault();
  quitting = true;
  Promise.all([...toolboxes.values()].map(toolbox => toolbox.processes.stopAll())).finally(() => app.quit());
});

ipcMain.handle('chat:send', async (event, { id, chatId, messages, model, thinking, folder }) => {
  const apiKey = keys.load();
  const send = payload => { if (!event.sender.isDestroyed()) event.sender.send('chat:event', { id, ...payload }); };
  if (!apiKey) { send({ type: 'error', message: 'Önce Umay API anahtarını gir.' }); return; }
  let toolbox = null;
  if (folder) {
    try { toolbox = toolboxFor(folder); }
    catch (error) { send({ type: 'error', message: error.message }); return; }
  }
  if (!alwaysByChat.has(chatId)) alwaysByChat.set(chatId, new Set());
  const controller = new AbortController();
  running.set(id, controller);
  try {
    const result = await runTurn({
      apiKey, model, thinking, toolbox, signal: controller.signal, always: alwaysByChat.get(chatId),
      system: systemPrompt(), history: messages.map(({ role, content }) => ({ role, content })),
      emit: send,
      approve: ({ callId }) => new Promise(resolve => {
        approvals.set(`${id}:${callId}`, resolve);
        controller.signal.addEventListener('abort', () => resolve('no'), { once: true });
      }),
    });
    send({ type: 'done', model: result.model, seconds: result.seconds, transcript: result.transcript });
  } catch (error) {
    if (controller.signal.aborted) send({ type: 'stopped', transcript: error.transcript, seconds: error.seconds });
    else { log.warn('chat failed', error.message); send({ type: 'error', message: error.message, transcript: error.transcript }); }
  } finally {
    running.delete(id);
    for (const key of approvals.keys()) if (key.startsWith(`${id}:`)) approvals.delete(key);
  }
});
ipcMain.handle('chat:stop', (_event, id) => { running.get(id)?.abort(); return true; });
ipcMain.handle('chat:approve', (_event, { id, callId, verdict }) => {
  const resolve = approvals.get(`${id}:${callId}`);
  approvals.delete(`${id}:${callId}`);
  resolve?.(['yes', 'no', 'always'].includes(verdict) ? verdict : 'no');
  return Boolean(resolve);
});

ipcMain.handle('folder:pick', async () => {
  const result = await dialog.showOpenDialog(getWindow(), { title: 'Proje klasörü seç', properties: ['openDirectory'] });
  return result.canceled ? null : result.filePaths[0];
});
ipcMain.handle('folder:undo', (_event, folder) => {
  try { return toolboxFor(folder).undoLast() ?? 'Geri alınacak bir değişiklik yok.'; }
  catch (error) { return error.message; }
});

function systemPrompt() {
  const today = new Date().toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return `Sen Umay'sın: Türkiye'nin bağımsız yapay zeka asistanı. Umay Code masaüstü uygulamasında, çoğunlukla yazılımcılarla konuşuyorsun. Kullanıcının dilinde açık, doğru ve anlaşılır yanıt ver; kod bloklarında dili belirt; uygun olduğunda Markdown başlıkları, maddeler ve tablolar kullan. Bugünün tarihi: ${today}.`;
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
