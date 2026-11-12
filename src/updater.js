// Updates: on start (and every few hours) the app asks GitHub for a newer release in the public
// Umay-Official/umay-code-releases repository. When there is one the window shows a banner; the button
// downloads it and the app restarts as the new version. The code itself lives in a private repository, so
// only the installers are published there.
const { autoUpdater } = require('electron-updater');
const log = require('electron-log/main');

const CHECK_EVERY = 4 * 60 * 60 * 1000;

function setupUpdater({ app, ipcMain, getWindow }) {
  autoUpdater.logger = log;
  // The user decides when to download; an update that is already downloaded is still installed on quit.
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;

  let state = { status: 'idle' };
  const send = next => {
    state = next;
    getWindow()?.webContents.send('update:state', state);
  };

  autoUpdater.on('checking-for-update', () => {
    // A check while a download runs or waits must not hide its banner.
    if (!['downloading', 'ready'].includes(state.status)) send({ status: 'checking' });
  });
  autoUpdater.on('update-available', info => send({ status: 'available', version: info.version, notes: plainNotes(info.releaseNotes) }));
  autoUpdater.on('update-not-available', () => send({ status: 'none' }));
  autoUpdater.on('download-progress', progress => send({
    status: 'downloading', version: state.version, percent: Math.round(progress.percent ?? 0),
    transferred: progress.transferred, total: progress.total,
  }));
  autoUpdater.on('update-downloaded', info => {
    send({ status: 'ready', version: info.version });
    // Silent install, then the new version opens by itself. A short pause lets the window show the message.
    setTimeout(() => autoUpdater.quitAndInstall(true, true), 1200);
  });
  autoUpdater.on('error', error => {
    log.error('update failed', error);
    send({ status: 'error', version: state.version, message: friendly(error) });
  });

  const check = async () => {
    // A development run (npm start) has no installer to replace.
    if (!app.isPackaged) { send({ status: 'dev' }); return state; }
    try { await autoUpdater.checkForUpdates(); } catch { /* reported through the error event */ }
    return state;
  };

  ipcMain.handle('update:state', () => state);
  ipcMain.handle('update:check', () => check());
  ipcMain.handle('update:download', async () => {
    if (state.status !== 'available' && state.status !== 'error') return state;
    send({ status: 'downloading', version: state.version, percent: 0 });
    try { await autoUpdater.downloadUpdate(); } catch { /* reported through the error event */ }
    return state;
  });

  app.whenReady().then(() => {
    setTimeout(check, 3000);
    setInterval(check, CHECK_EVERY).unref?.();
  });
}

function plainNotes(notes) {
  if (!notes) return '';
  const text = Array.isArray(notes) ? notes.map(item => item.note ?? '').join('\n') : String(notes);
  return text.replace(/<[^>]+>/g, '').trim().slice(0, 600);
}

function friendly(error) {
  const text = String(error?.message ?? error);
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|net::ERR_/i.test(text)) return 'Güncelleme sunucusuna ulaşılamadı. İnternet bağlantını kontrol et.';
  if (/sha512 checksum mismatch/i.test(text)) return 'İndirilen dosya bozuk geldi. Tekrar dene.';
  return 'Güncelleme yapılamadı. Biraz sonra tekrar dene.';
}

module.exports = { setupUpdater };
