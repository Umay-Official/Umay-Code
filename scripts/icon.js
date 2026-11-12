// Draws build/icon.png (512x512) with Electron itself: a red crescent and a white star on a dark tile.
//   npx electron scripts/icon.js
const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1d1d24"/><stop offset="1" stop-color="#0b0b0e"/></linearGradient></defs>
  <rect width="512" height="512" rx="112" fill="url(#g)"/>
  <rect x="10" y="10" width="492" height="492" rx="104" fill="none" stroke="#e30a17" stroke-opacity=".35" stroke-width="4"/>
  <circle cx="226" cy="256" r="150" fill="#e30a17"/>
  <circle cx="266" cy="256" r="122" fill="#121217"/>
  <polygon fill="#ffffff" transform="translate(338 256) rotate(-18)"
    points="0,-62 14.6,-20.1 59,-19.2 23.6,7.6 36.4,50.2 0,24.8 -36.4,50.2 -23.6,7.6 -59,-19.2 -14.6,-20.1"/>
</svg>`;

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 512, height: 512, show: false, frame: false, transparent: true, webPreferences: { offscreen: true } });
  await win.loadURL(`data:text/html,<body style="margin:0;background:transparent">${encodeURIComponent(svg)}</body>`);
  await new Promise(resolve => setTimeout(resolve, 300));
  const image = await win.webContents.capturePage({ x: 0, y: 0, width: 512, height: 512 });
  const out = path.join(__dirname, '..', 'build', 'icon.png');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, image.resize({ width: 512, height: 512 }).toPNG());
  console.log('yazıldı:', out);
  app.quit();
});
