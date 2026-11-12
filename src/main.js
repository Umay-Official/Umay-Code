const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, ipcMain, shell, safeStorage } = require('electron');
const log = require('electron-log/main');
const { setupUpdater } = require('./updater');
const umay = require('./umay');
const { createKeystore, readCliKey } = require('./keystore');
const { createChatStore } = require('./chats');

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
    },
  });
  win.once('ready-to-show', () => win.show());
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  // Links open in the browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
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

ipcMain.handle('chats:list', () => chats.list());
ipcMain.handle('chats:save', (_event, chat) => chats.save(chat));
ipcMain.handle('chats:delete', (_event, id) => { chats.remove(String(id)); return true; });

// The reply streams back as chat:event messages carrying the request id.
ipcMain.handle('chat:send', async (event, { id, messages, model, thinking }) => {
  const apiKey = keys.load();
  const send = payload => { if (!event.sender.isDestroyed()) event.sender.send('chat:event', { id, ...payload }); };
  if (!apiKey) { send({ type: 'error', message: 'Önce Umay API anahtarını gir.' }); return; }
  const controller = new AbortController();
  running.set(id, controller);
  try {
    const result = await umay.streamChat({
      apiKey, model, thinking, signal: controller.signal,
      messages: [{ role: 'system', content: systemPrompt() }, ...messages.map(({ role, content }) => ({ role, content }))],
      onText: text => send({ type: 'text', text }),
      onReasoning: text => send({ type: 'reasoning', text }),
    });
    send({ type: 'done', model: result.model, seconds: result.seconds });
  } catch (error) {
    if (error.stopped) send({ type: 'stopped' });
    else { log.warn('chat failed', error.message); send({ type: 'error', message: error.message }); }
  } finally { running.delete(id); }
});
ipcMain.handle('chat:stop', (_event, id) => { running.get(id)?.abort(); return true; });

function systemPrompt() {
  const today = new Date().toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return `Sen Umay'sın: Türkiye'nin bağımsız yapay zeka asistanı. Umay Code masaüstü uygulamasında, çoğunlukla yazılımcılarla konuşuyorsun. Kullanıcının dilinde açık, doğru ve anlaşılır yanıt ver; kod bloklarında dili belirt; uygun olduğunda Markdown başlıkları, maddeler ve tablolar kullan. Bugünün tarihi: ${today}.`;
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
