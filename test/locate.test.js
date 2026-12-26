// "Use my location" against a pretend GPS.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createLocator} from '../src/locate.js';

const at = (lat, lon, acc = 5) => ({coords: {latitude: lat, longitude: lon, accuracy: acc}});
const settle = () => new Promise(r => setImmediate(r));

function rig({state = 'granted'} = {}) {
  const gps = {
    asks: [], watches: new Map(), next: 1,
    getCurrentPosition(ok, fail) { gps.asks.push({ok, fail}); },
    watchPosition(ok, fail) { gps.watches.set(gps.next, {ok, fail}); return gps.next++; },
    clearWatch(id) { gps.watches.delete(id); }
  };
  const kept = [], time = {now: 0};
  const loc = createLocator({geo: gps, permission: async () => state, remember: on => kept.push(on), now: () => time.now});
  return {gps, kept, time, loc, watch: () => [...gps.watches.values()][0], line: () => { const v = loc.view(); return [v.kind, v.text]; }};
}

test('one tap: the phone’s own prompt, then it follows the guard', async () => {
  const {gps, kept, loc, watch, line} = rig({state: 'prompt'});
  assert.deepEqual(loc.view(), {on: false, me: null, kind: '', text: ''});
  loc.toggle();
  assert.equal(gps.asks.length, 1, 'asks at once, inside the tap');
  assert.deepEqual(line(), ['pend', 'Finding you…']);
  await settle();
  assert.deepEqual(line(), ['pend', 'Allow location when asked']);
  assert.ok(loc.view().on);
  gps.asks[0].ok(at(32.58, -117.13, 10));
  assert.deepEqual(line(), ['on', '±11 yd']);
  assert.deepEqual([loc.view().me.lat, loc.view().me.lon], [32.58, -117.13]);
  assert.equal(gps.watches.size, 1);
  watch().ok(at(32.59, -117.13));
  assert.equal(loc.view().me.lat, 32.59);
  assert.equal(kept.at(-1), true, 'and it’s remembered');
});

test('already allowed: no mention of a prompt', async () => {
  const {loc, line} = rig();
  loc.toggle();
  await settle();
  assert.deepEqual(line(), ['pend', 'Finding you…']);
});

test('refused: says so, and can be tried again', () => {
  const {gps, kept, loc, line} = rig();
  loc.toggle();
  gps.asks[0].fail({code: 1});
  assert.deepEqual(line(), ['off', 'Blocked']);
  assert.equal(loc.view().on, false);
  assert.equal(gps.watches.size, 0);
  assert.equal(kept.at(-1), false);
  loc.toggle();
  assert.equal(gps.asks.length, 2);
});

test('allowed but no position yet: keeps trying', () => {
  const {gps, loc, watch, line} = rig();
  loc.toggle();
  gps.asks[0].fail({code: 3});
  assert.deepEqual(line(), ['pend', 'Still looking…']);
  watch().fail({code: 2});
  assert.deepEqual(line(), ['off', 'No position']);
  watch().ok(at(32.6, -117.2));
  assert.equal(line()[0], 'on');
  watch().fail({code: 3});
  assert.equal(line()[0], 'on', 'a hiccup doesn’t lose the last position');
  assert.ok(loc.view().me);
});

test('Stop stops it, whatever arrives afterwards', () => {
  const {gps, kept, loc, watch} = rig();
  loc.toggle();
  loc.toggle();
  gps.asks[0].ok(at(32.6, -117.2));
  assert.deepEqual(loc.view(), {on: false, me: null, kind: '', text: ''}, 'stopped while the prompt was up');
  loc.toggle();
  gps.asks[1].ok(at(32.6, -117.2));
  const old = watch();
  loc.toggle();
  old.ok(at(32.7, -117.2));
  assert.equal(loc.view().me, null);
  assert.equal(gps.watches.size, 0);
  assert.equal(kept.at(-1), false);
});

test('turned off in the phone’s settings while following', () => {
  const {gps, loc, watch, line} = rig();
  loc.toggle();
  gps.asks[0].ok(at(32.6, -117.2));
  watch().fail({code: 1});
  assert.deepEqual(line(), ['off', 'Blocked']);
  assert.equal(loc.view().me, null);
  assert.equal(gps.watches.size, 0);
});

test('on last time: turns itself back on, unless the guard has refused', async () => {
  const yes = rig(), no = rig({state: 'denied'});
  await yes.loc.resume();
  assert.equal(yes.gps.asks.length, 1);
  await yes.loc.resume();
  assert.equal(yes.gps.asks.length, 1, 'only once');
  await no.loc.resume();
  assert.equal(no.gps.asks.length, 0);
});

test('back from the background: watches afresh, and drops an old position', () => {
  const {gps, time, loc, watch, line} = rig();
  loc.wake();
  assert.equal(gps.watches.size, 0, 'nothing to do when it’s off');
  loc.toggle();
  loc.wake();
  assert.equal(gps.asks.length, 1, 'leaves the prompt alone');
  gps.asks[0].ok(at(32.6, -117.2));
  const before = watch();
  time.now = 30000;
  loc.wake();
  assert.notEqual(watch(), before);
  assert.ok(loc.view().me, 'half a minute old is fine');
  time.now = 120000;
  loc.wake();
  assert.equal(loc.view().me, null);
  assert.deepEqual(line(), ['pend', 'Finding you…']);
  watch().ok(at(32.7, -117.2));
  assert.equal(loc.view().me.lat, 32.7);
});

test('a browser with no location at all', () => {
  const loc = createLocator({geo: undefined});
  loc.toggle();
  assert.deepEqual(loc.view(), {on: false, me: null, kind: 'off', text: 'Not available'});
});
