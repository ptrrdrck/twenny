// A pretend phone for sw.js: runs the real file with fake caches, a fake GitHub Pages
// and no browser, so every step of a deploy can be played out (test/sw.test.js).
import {readFileSync} from 'node:fs';
import {createContext, runInContext} from 'node:vm';

const SRC = readFileSync(new URL('../../sw.js', import.meta.url), 'utf8');
const BASE = 'https://example.github.io/twenny/';
const full = url => new URL(url.url || url, BASE).href;
export const ASSETS = runInContext(SRC.match(/const ASSETS = (\[[\s\S]*?\]);/)[1], createContext({}));

// What the server has: every file says which deploy it's from, and carries its date.
export class Server {
  files = new Map();
  offline = false;
  viaCache = true;      // GitHub's servers say how long they've had their copy (Age)
  deploy(name, at, urls = ASSETS) {
    for (const u of urls) this.files.set(full(u), {body: `${u} of ${name}`, at});
  }
  fetch = async req => {
    if (this.offline) throw new TypeError('Failed to fetch');
    const f = this.files.get(full(req).split('?')[0]);
    if (!f) return new Response('', {status: 404});
    return new Response(f.body, {headers: {'last-modified': new Date(f.at).toUTCString(), 'content-type': 'text/plain', ...(this.viaCache && {age: '7'})}});
  };
}

class FakeCache {
  kept = new Map();
  async put(url, r) { this.kept.set(full(url), {body: await r.arrayBuffer(), headers: [...r.headers]}); }
  async match(url, {ignoreSearch} = {}) {
    const f = this.kept.get(ignoreSearch ? full(url).split('?')[0] : full(url));
    return f && new Response(f.body, {headers: f.headers});
  }
  async matchAll() { return Promise.all([...this.kept.keys()].map(url => this.match(url))); }
  async delete(url) { return this.kept.delete(full(url)); }
}

export class Phone {
  caches = new Map();     // name -> FakeCache; shared with every other site at the address
  told = [];              // what the pages were told
  registration = {installing: null, waiting: null, update: async () => {}};
  now = 0;
  constructor(server) { this.server = server; }

  // Start a worker, as the browser does with a new sw.js (or an old one it had put to sleep).
  worker() {
    const on = {}, phone = this;
    const self = {
      registration: this.registration, skipped: false,
      addEventListener: (type, f) => { on[type] = f; },
      skipWaiting() { self.skipped = true; },
      clients: {claim: async () => {}, matchAll: async () => [{postMessage: m => phone.told.push(m)}]}
    };
    const caches = {
      open: async name => { if (!phone.caches.has(name)) phone.caches.set(name, new FakeCache()); return phone.caches.get(name); },
      has: async name => phone.caches.has(name),
      keys: async () => [...phone.caches.keys()],
      delete: async name => phone.caches.delete(name)
    };
    runInContext(SRC, createContext({
      self, caches, location: new URL(BASE), fetch: this.server.fetch, Date: class extends Date { static now() { return phone.now; } },
      Response, Blob, URL, Uint8Array, crypto, Promise, Error
    }));
    const send = async (type, props = {}) => {
      const waits = [];
      on[type]({waitUntil: p => waits.push(p), source: {postMessage: m => phone.told.push(m)}, ...props});
      await Promise.all(waits);
    };
    return {
      self,
      install: () => send('install'),
      activate: () => send('activate'),
      say: data => send('message', {data}),
      // What a page gets for a file: its text, or null when the worker leaves it alone.
      async get(url, {mode = 'no-cors', method = 'GET'} = {}) {
        let answer = null;
        on.fetch({request: {url: full(url), mode, method}, respondWith: p => { answer = p; }});
        return answer && (await answer).text();
      }
    };
  }

  // The first visit: install and take over.
  async firstVisit() {
    const w = this.worker();
    await w.install();
    await w.activate();
    return w;
  }
}
