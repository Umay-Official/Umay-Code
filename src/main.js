const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, ipcMain, shell } = require('electron');
const log = require('electron-log/main');
const { setupUpdater } = require('./updater');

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

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
