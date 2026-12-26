// A real Chrome for the browser tests, driven over its DevTools protocol, so there's
// nothing to install. Set CHROME to use one that isn't in the usual places.
import {spawn} from 'node:child_process';
import {existsSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

export const CHROME = [
  process.env.CHROME, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
].find(p => p && existsSync(p));

const PATIENCE = 15000;

export async function launch() {
  const dir = mkdtempSync(join(tmpdir(), 'twenny-chrome-'));
  // No sites but our own: map tiles are never fetched from a test.
  const proc = spawn(CHROME, ['--headless=new', '--no-sandbox', '--no-first-run', '--no-proxy-server',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--remote-debugging-port=0', '--user-data-dir=' + dir], {stdio: ['ignore', 'ignore', 'pipe']});
  const address = await new Promise((ok, fail) => {
    let said = '';
    proc.stderr.on('data', d => { said += d; const m = said.match(/ws:\/\/\S+/); if (m) ok(m[0]); });
    proc.on('error', fail);
    proc.on('exit', () => fail(new Error('Chrome didn’t start: ' + said)));
  });
  const ws = new WebSocket(address), asked = new Map(), listeners = new Map();
  await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = fail; });
  let id = 0;
  ws.onmessage = ({data}) => {
    const m = JSON.parse(data);
    if (!m.id) return (listeners.get(m.sessionId) || (() => {}))(m.method, m.params);
    const {ok, fail, method} = asked.get(m.id);
    asked.delete(m.id);
    if (m.error) fail(new Error(`${method}: ${m.error.message}`)); else ok(m.result);
  };
  const send = (method, params = {}, sessionId) => new Promise((ok, fail) => {
    asked.set(++id, {ok, fail, method});
    ws.send(JSON.stringify({id, method, params, sessionId}));
  });

  // A phone of its own: nothing saved on it, no permissions given.
  async function newPhone({width = 390, height = 844} = {}) {
    const {browserContextId} = await send('Target.createBrowserContext');
    const {targetId} = await send('Target.createTarget', {url: 'about:blank', browserContextId});
    const {sessionId} = await send('Target.attachToTarget', {targetId, flatten: true});
    const cdp = (method, params) => send(method, params, sessionId);
    const problems = [];
    listeners.set(sessionId, (method, p) => {
      if (method === 'Runtime.exceptionThrown') problems.push(p.exceptionDetails.exception?.description || p.exceptionDetails.text);
      if (method === 'Runtime.consoleAPICalled' && /error|warn/.test(p.type)) problems.push(p.args.map(a => a.value ?? a.description).join(' '));
      if (method === 'Log.entryAdded' && p.entry.level === 'error' && !/openstreetmap/.test(p.entry.url)) problems.push(`${p.entry.text} ${p.entry.url}`);
      if (method === 'Page.javascriptDialogOpening') { phone.asked = p.message; cdp('Page.handleJavaScriptDialog', {accept: true}); }
    });
    for (const domain of ['Page', 'Runtime', 'Log']) await cdp(domain + '.enable');
    await cdp('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile: true});
    await cdp('Emulation.setTouchEmulationEnabled', {enabled: true});
    await cdp('Emulation.setFocusEmulationEnabled', {enabled: true});
    await cdp('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: 'reduce'}]});   // scrolling is done at once

    const phone = {
      cdp, problems, asked: '',
      grant: permissions => send('Browser.grantPermissions', {permissions, browserContextId}),
      // Runs f in the page, with plain values passed along.
      async run(f, ...args) {
        const {result, exceptionDetails: e} = await cdp('Runtime.evaluate', {expression: `(${f})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true});
        if (e) throw new Error(e.exception?.description || e.text);
        return result.value;
      },
      async until(what, f, ...args) {
        for (const end = Date.now() + PATIENCE; ;) {
          const v = await phone.run(f, ...args).catch(() => null);   // the page may be reloading
          if (v) return v;
          if (Date.now() > end) throw new Error(`Waited in vain for ${what}. ${problems.join('\n')}`);
          await new Promise(r => setTimeout(r, 20));
        }
      },
      async open(url) {
        await cdp('Page.navigate', {url});
        await phone.until('the page', u => location.href === u && document.readyState === 'complete', url);
      },
      // A finger on the middle of an element. Fails if something else is on top of it.
      async tap(selector) {
        const [x, y, hit] = await phone.run(s => {
          const el = document.querySelector(s);
          el.scrollIntoView({block: 'nearest', behavior: 'instant'});
          const r = el.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2, top = document.elementFromPoint(x, y);
          return [x, y, !!top && (el.contains(top) || top.contains(el))];
        }, selector);
        if (!hit) throw new Error(`Something covers ${selector}`);
        await cdp('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x, y}]});
        await cdp('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
        await phone.run(() => new Promise(r => setTimeout(r, 30))).catch(() => {});   // the click comes after the touch, and may reload the page
      },
      // Text arriving in the box, as the keyboard and its dictation send it.
      say: text => cdp('Input.insertText', {text}),
      enter: () => cdp('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r'}),
      close: () => send('Target.disposeBrowserContext', {browserContextId})
    };
    return phone;
  }

  return {
    newPhone,
    async close() {
      const gone = new Promise(r => proc.once('close', r));
      await send('Browser.close');
      await gone;
      ws.close();
      rmSync(dir, {recursive: true, force: true, maxRetries: 5, retryDelay: 100});
    }
  };
}
