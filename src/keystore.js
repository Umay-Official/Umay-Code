// The Umay API key, kept with Electron's safeStorage (DPAPI on Windows, Keychain on macOS, libsecret on Linux)
// in the app's data folder. The page never sees it.
// If Umay CLI already saved a key for this Windows user (~/.umay/anahtar.dpapi), it is offered on first start,
// so a CLI user does not type it again.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

function createKeystore({ app, safeStorage }) {
  const file = () => path.join(app.getPath('userData'), 'anahtar.bin');
  let cached;

  function load() {
    if (cached !== undefined) return cached;
    cached = null;
    try {
      if (safeStorage.isEncryptionAvailable()) cached = safeStorage.decryptString(fs.readFileSync(file())).trim() || null;
    } catch { /* none, or saved by another Windows user */ }
    return cached;
  }

  function save(key) {
    key = String(key ?? '').trim();
    if (!key) throw new Error('Anahtar boş olamaz.');
    if (/\s/.test(key)) throw new Error('Anahtar boşluk içeremez.');
    if (!safeStorage.isEncryptionAvailable()) throw new Error('Bu bilgisayarda güvenli saklama kullanılamıyor.');
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    fs.writeFileSync(file(), safeStorage.encryptString(key));
    cached = key;
  }

  function remove() {
    cached = null;
    try { fs.rmSync(file(), { force: true }); } catch { /* already gone */ }
  }

  return { load, save, remove, has: () => Boolean(load()) };
}

// Reads the key Umay CLI keeps for this Windows user (DPAPI, entropy "umay-cli"), or null.
function readCliKey() {
  const file = path.join(os.homedir(), '.umay', 'anahtar.dpapi');
  if (process.platform !== 'win32' || !fs.existsSync(file)) return Promise.resolve(null);
  const script = "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $e=New-Object Text.UTF8Encoding $false; "
    + "[Console]::OutputEncoding=$e; $in=[Console]::In.ReadToEnd(); $x=$e.GetBytes('umay-cli'); "
    + "[Console]::Out.Write($e.GetString([Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($in.Trim()), $x, 'CurrentUser')))";
  return new Promise(resolve => {
    const child = execFile('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
      { windowsHide: true, timeout: 15_000 }, (error, stdout) => resolve(error ? null : stdout.trim() || null));
    child.stdin.on('error', () => {});
    child.stdin.end(fs.readFileSync(file, 'utf8'));
  });
}

module.exports = { createKeystore, readCliKey };
