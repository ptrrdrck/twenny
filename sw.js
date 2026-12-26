// Twenny service worker: keeps a whole copy of the app on the phone, so it opens with
// no signal, and changes to a new version only when the guard taps "New version, tap
// to refresh".
//
// GitHub Pages serves the repo as it is, so there's no build to stamp a version on.
// When the page asks, the worker downloads the app's files and names the version after
// what's in them. Each version has a cache of its own, and a note says which one is
// live. Going live is changing that one note, so the app is never half one version and
// half another. Map tiles come from another site, always from the network.
//
// Every file the page loads must be listed in ASSETS (test/offline.test.js checks).

const ASSETS = [
  './',
  'index.html',
  'sw.js',
  'manifest.webmanifest',
  'css/theme.css',
  'css/app.css',
  'src/app.js',
  'src/entry.js',
  'src/fix.js',
  'src/locate.js',
  'src/map.js',
  'src/pwa.js',
  'src/twenny-core.js',
  'data/landmarks.js',
  'vendor/leaflet/leaflet.css',
  'vendor/leaflet/leaflet.js',
  'fonts/archivo-latin-wght-normal.woff2',
  'fonts/barlow-condensed-latin-500-normal.woff2',
  'fonts/barlow-condensed-latin-600-normal.woff2',
  'fonts/barlow-condensed-latin-700-normal.woff2',
  'icons/icon.svg',
  'icons/apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png'
];

const OURS = 'twenny-';   // every cache of ours starts with this; other sites share the address
const NOTES = OURS + 'notes';

/* ---------- versions ---------- */

// The notes: 'live' is the version the app runs from, 'next' a newer one waiting for
// the tap, 'installed' the one a new sw.js brought with it.
async function note(key) {
  const r = await (await caches.open(NOTES)).match(key);
  return r ? r.text() : '';
}
async function setNote(key, name) {
  const notes = await caches.open(NOTES);
  await (name ? notes.put(key, new Response(name)) : notes.delete(key));
}

// GitHub's servers each hold on to a file for ten minutes, so for a while after a
// deploy they can hand out old files and new ones together, or only old ones. One
// deploy's files all carry the same date, so different dates mean a mix, until the
// newest is too old for that. (No Age header: straight from the source, as when trying
// it out locally.)
const MIX_LASTS = 20 * 60 * 1000;
const dateOf = r => Date.parse(r.headers.get('last-modified'));
async function checkDates(files) {
  const dates = files.map(f => f.date), newest = Math.max(...dates);
  if (files.some(f => f.viaCache) && dates.some(d => d !== newest) && Date.now() - newest < MIX_LASTS) throw new Error('A deploy is still arriving');
  const current = await note('live'), ours = current ? await (await caches.open(current)).matchAll() : [];
  if (ours.some(r => dateOf(r) > newest)) throw new Error('Older than the version we have');
}

// Fresh copies of every file and the name of the version they make up, or an error if
// one is missing (offline) or the dates are wrong: never a bad copy in place of a good one.
async function download() {
  const files = await Promise.all(ASSETS.map(async url => {
    const r = await fetch(url, {cache: 'no-cache'});
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    return {url, body: await r.arrayBuffer(), type: r.headers.get('content-type') || '', date: dateOf(r), viaCache: r.headers.has('age')};
  }));
  await checkDates(files);
  const all = await new Blob(files.flatMap(f => [`${f.url} ${f.body.byteLength}\n`, f.body])).arrayBuffer();
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', all));
  return {files, name: OURS + [...hash.slice(0, 5)].map(b => b.toString(16).padStart(2, '0')).join('')};
}

async function isWhole(name) {
  if (!name || !(await caches.has(name))) return false;
  const c = await caches.open(name);
  return (await Promise.all(ASSETS.map(url => c.match(url)))).every(Boolean);
}

async function save({files, name}) {
  if (await isWhole(name)) return;
  const c = await caches.open(name);
  await Promise.all(files.map(f => c.put(f.url, new Response(f.body, {
    headers: {'content-type': f.type, ...(f.date && {'last-modified': new Date(f.date).toUTCString()})}
  }))));
}

let live = '';   // the 'live' note, once read
async function goLive(name) {
  await setNote('live', name);
  live = name;
}

// Throw out our copies that no note mentions, the first build's included.
async function tidy() {
  const keep = [NOTES, ...await Promise.all(['live', 'next', 'installed'].map(note))];
  for (const k of await caches.keys()) if (k.startsWith(OURS) && !keep.includes(k)) await caches.delete(k);
}

/* ---------- new versions ---------- */

// Has anything changed? Then put the new version aside and tell the page.
async function check() {
  const current = await note('live'), haveIt = await isWhole(current), latest = await download();
  if (haveIt && latest.name === current) return setNote('next', '');
  // A new sw.js may have a new list of files, so it fetches its own (below).
  await self.registration.update().catch(() => {});
  if (self.registration.installing || self.registration.waiting) return;
  await save(latest);
  if (!haveIt) return goLive(latest.name);   // the phone threw out our copy: put it back
  await setNote('next', latest.name);
  for (const c of await self.clients.matchAll({type: 'window'})) c.postMessage('update-ready');
}
let checking = null;
const checkOnce = () => checking = checking || check().catch(() => {}).finally(() => { checking = null; });

// The tap.
async function apply() {
  const next = await note('next');
  if (await isWhole(next)) await goLive(next);
  await setNote('next', '');
  await tidy();
}

// A new sw.js waits for the tap too (never skipWaiting on install). It brings its own
// copy of the files, which goes live when it takes over.
self.addEventListener('install', e => e.waitUntil((async () => {
  const latest = await download();
  await setNote('installed', latest.name);
  await save(latest);
})()));

self.addEventListener('activate', e => e.waitUntil((async () => {
  const installed = await note('installed');
  if (await isWhole(installed)) await goLive(installed);
  await setNote('installed', '');
  await setNote('next', '');
  await tidy();
  await self.clients.claim();
})()));

self.addEventListener('message', e => {
  if (e.data === 'skipWaiting') self.skipWaiting();
  else if (e.data === 'check') e.waitUntil(checkOnce());
  else if (e.data === 'apply') e.waitUntil(apply().finally(() => e.source.postMessage('applied')));
  else if (e.data === 'version') e.waitUntil(note('live').then(name => name && e.source.postMessage({version: name.slice(OURS.length)})));
});

/* ---------- serving ---------- */

async function saved(req) {
  live = live || await note('live');
  if (!live) return null;
  const c = await caches.open(live);
  return await c.match(req, {ignoreSearch: true}) || (req.mode === 'navigate' ? c.match('./') : null);
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(saved(req).catch(() => null).then(copy => copy || fetch(req)));
});
