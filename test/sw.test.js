// The service worker through first visits, deploys and dead zones, on a pretend phone.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Phone, Server, ASSETS} from './helpers/phone.js';

const MIN = 60000, T1 = Date.UTC(2026, 9, 1), T2 = T1 + 60 * MIN;
const OTHER = 'forecast-v3';   // a cache of another site at the same address

async function setUp() {
  const server = new Server(), phone = new Phone(server);
  server.deploy('one', T1);
  phone.now = T1 + 30 * MIN;
  phone.caches.set(OTHER, 'theirs');
  return {server, phone, w: await phone.firstVisit()};
}
// Everything the phone would open now, and which deploy it's from. More than one is a mix.
const runs = async w => [...new Set((await Promise.all(ASSETS.map(u => w.get(u)))).map(t => t.split(' of ')[1]))].join('+');

test('after one visit the whole app opens with no signal', async () => {
  const {server, phone, w} = await setUp();
  server.offline = true;
  assert.equal(await runs(w), 'one');
  assert.equal(await runs(phone.worker()), 'one', 'and when the phone has put the worker to sleep');
  assert.equal(await w.get('?source=home', {mode: 'navigate'}), './ of one');
  assert.equal(await w.get('src/app.js?v=2'), 'src/app.js of one');
  assert.equal(await w.get('somewhere', {mode: 'navigate'}), './ of one');
  assert.equal(await w.get('https://tile.openstreetmap.org/11/357/826.png'), null, 'map tiles aren’t ours to answer');
  assert.equal(await w.get('./', {method: 'POST'}), null);
});

test('a new version waits for the tap, then all of it goes live at once', async () => {
  const {server, phone, w} = await setUp();
  await w.say('check');
  assert.deepEqual(phone.told, [], 'nothing new');
  server.deploy('two', T2);
  phone.now = T2 + MIN;
  await w.say('check');
  assert.deepEqual(phone.told, ['update-ready']);
  assert.equal(await runs(w), 'one', 'nothing changes before the tap');
  assert.equal(await runs(phone.worker()), 'one');
  server.offline = true;
  await w.say('apply');
  assert.equal(phone.told.at(-1), 'applied');
  assert.equal(await runs(w), 'two', 'and the tap works with no signal');
  assert.equal(await runs(phone.worker()), 'two');
  assert.deepEqual([...phone.caches.keys()].filter(k => !/^twenny-[0-9a-f]{10}$/.test(k)), [OTHER, 'twenny-notes']);
  assert.equal(phone.caches.size, 3, 'the old copy is gone, the other site’s cache isn’t');
});

test('one changed file is a new version; a deploy that changes nothing isn’t', async () => {
  const {server, phone, w} = await setUp();
  server.deploy('one', T2);
  phone.now = T2 + MIN;
  await w.say('check');
  assert.deepEqual(phone.told, []);
  server.files.get('https://example.github.io/twenny/data/landmarks.js').body = 'a pier moved';
  await w.say('check');
  assert.deepEqual(phone.told, ['update-ready']);
});

// GitHub keeps each file for ten minutes, on its own clock.
test('half a deploy is never saved', async () => {
  const {server, phone, w} = await setUp();
  server.deploy('two', T2, ASSETS.slice(0, 9));
  phone.now = T2 + 9 * MIN;
  await w.say('check');
  await assert.rejects(phone.worker().install(), /still arriving/);
  assert.deepEqual(phone.told, []);
  server.deploy('two', T2);
  await w.say('check');
  await w.say('apply');
  assert.equal(await runs(w), 'two');
});

test('a server that hasn’t caught up can’t bring an old version back', async () => {
  const {server, phone, w} = await setUp();
  server.deploy('zero', T1 - MIN);
  await w.say('check');
  await assert.rejects(phone.worker().install(), /Older than/);
  assert.deepEqual(phone.told, []);
  server.deploy('two', T2);
  phone.now = T2 + MIN;
  await w.say('check');
  await w.say('apply');
  assert.equal(await runs(w), 'two');
  phone.told = [];
  server.deploy('one', T1);
  await w.say('check');
  assert.deepEqual(phone.told, []);
});

test('files that always have different dates only hold an update up for a while', async () => {
  const {server, phone, w} = await setUp();
  server.deploy('two', T2, ['src/app.js']);
  phone.now = T2 + 21 * MIN;
  await w.say('check');
  assert.deepEqual(phone.told, ['update-ready']);
  const local = await setUp();
  local.server.viaCache = false;
  local.server.deploy('two', T2, ['src/app.js']);
  local.phone.now = T2;
  await local.w.say('check');
  assert.deepEqual(local.phone.told, ['update-ready'], 'and not at all on a plain local server');
});

test('no signal, or a file missing: the working copy stays', async () => {
  const {server, phone, w} = await setUp();
  server.deploy('two', T2);
  server.offline = true;
  await w.say('check');
  server.offline = false;
  server.files.delete('https://example.github.io/twenny/src/map.js');
  await w.say('check');
  await assert.rejects(phone.worker().install(), /map\.js: 404/);
  assert.deepEqual(phone.told, []);
  assert.equal(await runs(w), 'one');
  await w.say('apply');
  assert.equal(await runs(w), 'one', 'a tap with nothing waiting is only a refresh');
});

test('a new sw.js brings its own files and waits for the tap', async () => {
  const {server, phone, w} = await setUp();
  phone.caches.set('twenny-live', 'the first build kept its copy here');
  server.deploy('two', T2);
  phone.now = T2 + MIN;
  const newer = phone.worker();
  phone.registration.update = async () => { phone.registration.installing = newer; };
  await w.say('check');
  assert.deepEqual(phone.told, [], 'the old worker leaves it to the new one, which may know of more files');
  await newer.install();
  assert.equal(newer.self.skipped, false);
  assert.equal(await runs(w), 'one', 'installed, not running');
  await newer.say('skipWaiting');
  assert.equal(newer.self.skipped, true);
  await newer.activate();
  assert.equal(await runs(newer), 'two');
  assert.equal(phone.caches.size, 3);
  assert.ok(phone.caches.has(OTHER));
});

test('if the phone throws out the copy, the next check puts it back', async () => {
  const {server, phone, w} = await setUp();
  for (const k of [...phone.caches.keys()]) if (/^twenny-[0-9a-f]+$/.test(k)) phone.caches.delete(k);
  assert.equal(await runs(w), 'one', 'from the network meanwhile');
  await w.say('check');
  assert.deepEqual(phone.told, []);
  server.offline = true;
  assert.equal(await runs(w), 'one');
});

test('the version shown is named after what’s in the files', async () => {
  const [a, b] = [await setUp(), await setUp()];
  await a.w.say('version');
  await b.w.say('version');
  assert.match(a.phone.told[0].version, /^[0-9a-f]{10}$/);
  assert.equal(a.phone.told[0].version, b.phone.told[0].version);
});
