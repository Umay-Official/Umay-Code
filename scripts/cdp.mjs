// Drives a running Umay Code window over the Chrome DevTools Protocol, for checks without a person at the
// keyboard. Start the app with --remote-debugging-port=<port>, then:
//   node scripts/cdp.mjs <port> eval "<js>"        prints the result
//   node scripts/cdp.mjs <port> shot <file.png>    saves a screenshot
//   node scripts/cdp.mjs <port> wait "<js>" [ms]   waits until the expression is truthy
//   node scripts/cdp.mjs <port> reload             reloads the page
const [port, command, arg, extra] = process.argv.slice(2);

async function target() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      const page = list.find(item => item.type === 'page' && item.url.startsWith('file:'));
      if (page) return page.webSocketDebuggerUrl;
    } catch { /* not up yet */ }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw new Error('pencere bulunamadı');
}

const socket = new WebSocket(await target());
await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
let id = 0;
const pending = new Map();
socket.onmessage = event => {
  const message = JSON.parse(event.data);
  pending.get(message.id)?.(message);
  pending.delete(message.id);
};
const send = (method, params = {}) => new Promise(resolve => { pending.set(++id, resolve); socket.send(JSON.stringify({ id, method, params })); });
const evaluate = async expression => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;

try {
  if (command === 'eval') console.log(JSON.stringify(await evaluate(arg)));
  else if (command === 'shot') {
    const { result } = await send('Page.captureScreenshot', { format: 'png' });
    (await import('node:fs')).writeFileSync(arg, Buffer.from(result.data, 'base64'));
    console.log('kaydedildi:', arg);
  } else if (command === 'reload') {
    // location.reload() from the page is blocked by the app's navigation guard.
    await send('Page.reload');
    console.log('yeniden yüklendi');
  } else if (command === 'wait') {
    const until = Date.now() + Number(extra ?? 60000);
    let value;
    while (!(value = await evaluate(arg).catch(() => undefined)) && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 300));
    console.log(value ? 'tamam' : 'zaman aşımı');
    if (!value) process.exitCode = 1;
  }
} finally { socket.close(); }
