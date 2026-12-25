// @ts-check
/**
 * Opens a packaged Cratekeep the way a person would, and goes through it with a real mouse:
 *
 *   node scripts/try-packaged.mjs <program> <folder for pictures> [flags for the program]
 *
 * In the demo it visits every page and takes 25 items out of a storage unit. Then it opens the app
 * without the demo and reads what protects saved sign-ins. It fails on a page that does not open or on
 * any error in the window. The workflows run it on Linux and on Windows, on the package itself.
 */
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [program, pictures, ...flags] = process.argv.slice(2);
if (!program || !pictures) throw new Error('Which program, and where should the pictures go?');
mkdirSync(pictures, { recursive: true });
const PORT = 9377;
const sleep = (/** @type {number} */ ms) => new Promise((done) => setTimeout(done, ms));

/** @param {string} what @param {() => Promise<unknown>} check @param {number} seconds */
async function until(what, check, seconds = 90) {
  const end = Date.now() + seconds * 1000;
  for (;;) {
    const answer = await check().catch(() => null);
    if (answer) return answer;
    if (Date.now() > end) throw new Error(`Waited ${seconds} seconds for ${what}`);
    await sleep(500);
  }
}

/** @param {string[]} extra */
async function open(extra) {
  const child = spawn(program, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'cratekeep-try-'))}`, ...flags, ...extra], { stdio: 'ignore' });
  const page = /** @type {{ webSocketDebuggerUrl: string }} */ (await until('the window', async () =>
    (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((/** @type {{ type: string }} */ row) => row.type === 'page')));
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((done) => { socket.onopen = done; });
  let id = 0;
  /** @type {Map<number, (message: any) => void>} */
  const waiting = new Map();
  /** @type {string[]} */
  const errors = [];
  socket.onmessage = (event) => {
    const message = JSON.parse(String(event.data));
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
    waiting.get(message.id)?.(message);
  };
  const send = (/** @type {string} */ method, params = {}) => new Promise((/** @type {(message: any) => void} */ done) => {
    id += 1; waiting.set(id, done); socket.send(JSON.stringify({ id, method, params }));
  });
  const read = async (/** @type {string} */ expression) => {
    const { result } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? 'The page threw');
    return result.result.value;
  };
  const click = async (/** @type {string} */ name) => {
    const at = /** @type {{ x: number, y: number }} */ (await until(`"${name}"`, () => read(`(() => {
      const all = [...document.querySelectorAll('button, a, label, input')].filter((e) => e.getClientRects().length && !e.disabled);
      const name = ${JSON.stringify(name)};
      const it = all.find((e) => e.getAttribute('aria-label') === name) ?? all.find((e) => e.textContent.trim() === name) ?? all.find((e) => e.textContent.trim().startsWith(name));
      if (!it) return null;
      it.scrollIntoView({ block: 'nearest' });
      const box = it.getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    })()`), 30));
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, ...at, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 });
  };
  const picture = async (/** @type {string} */ name) => {
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(pictures, `${name}.png`), Buffer.from(shot.result.data, 'base64'));
  };
  const close = async () => {
    void send('Browser.close');
    const gone = await Promise.race([new Promise((done) => { child.once('exit', () => done(true)); }), sleep(20_000)]);
    if (!gone) { child.kill(); throw new Error('The app did not close within 20 seconds'); }
  };
  await send('Runtime.enable');
  return { read, click, picture, close, errors, type: (/** @type {string} */ text) => send('Input.insertText', { text }) };
}

const demo = await open(['--demo']);
await until('the demo accounts', () => demo.read(`document.body.innerText.includes('harbour_main')`));
console.log('Window', await demo.read(`innerWidth + ' by ' + innerHeight + ' at ' + devicePixelRatio`));
for (const page of ['Portfolio', 'Inventory', 'Crates', 'Trades', 'Market', 'Item', 'Listings', 'Buy orders', 'Trade-ups', 'Profit', 'Records', 'Settings']) {
  await demo.click(page);
  await until(`the ${page} page`, () => demo.read(`document.querySelector('.topbar h1, main h1, h1')?.textContent.trim().length > 0 && document.body.innerText.length > 300`), 30);
  await sleep(1500);
  await demo.picture(page.toLowerCase().replace(' ', '-'));
  console.log('Opened', page);
}

await demo.click('Crates');
const count = () => demo.read(`Number([...document.querySelectorAll('.ck-crate')].find((e) => e.textContent.includes('Cases 01'))?.querySelector('.ck-crate-count')?.textContent.match(/^[\\d,]+/)?.[0].replace(',', '') ?? NaN)`);
await until('the crates to be counted', async () => (await count()) > 0);
const before = await count();
await demo.click('Cases 01');
await sleep(1500);
await demo.click('Dreams & Nightmares Case');
await until('the number box', () => demo.read(`(() => { const box = document.querySelector('.ck-contents-list input:not([type=checkbox])'); box?.focus(); box?.select(); return !!box; })()`), 15);
await demo.type('25');
await sleep(500);
await demo.click('Take out 25 items');
await until('25 items to leave the crate', async () => (await count()) === before - 25, 120);
await demo.picture('taken-out');
console.log(`Took 25 items out: ${before} to ${before - 25}`);
const errors = [...demo.errors];
await demo.close();

const real = await open([]);
await until('the first page', () => real.read(`document.body.innerText.length > 100`));
await sleep(2500);
await real.picture('first-page');
const { version, vault, platform } = await real.read(`window.trading.invoke({ type: 'app.info' })`);
console.log(`Cratekeep ${version} on ${platform}. Sign-ins protected by ${vault.kind === 'keyring' ? vault.name : 'a key file'}`);
if (process.platform === 'win32') {
  if (vault.kind !== 'keyring') throw new Error('Windows is not protecting sign-ins');
  await real.read(`window.trading.invoke({ type: 'settings.desktop', desktop: { tray: true, background: false, autostart: true, notifications: true } })`);
  const entry = execFileSync('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', '/v', 'Cratekeep'], { encoding: 'utf8' });
  if (!/Cratekeep\.exe"? .*--hidden/i.test(entry)) throw new Error(`The startup entry is wrong: ${entry}`);
  console.log('Starts with Windows:', entry.trim().split('\n').at(-1)?.trim());
}
const info = await real.read(`document.body.innerText`);
console.log('First page:', info.split('\n').filter(Boolean).slice(0, 6).join(' / '));
errors.push(...real.errors);
await real.close();

if (errors.length > 0) throw new Error(`Errors in the window:\n${errors.join('\n')}`);
console.log('No errors in the window, and it closed when asked.');
