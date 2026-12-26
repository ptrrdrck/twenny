// The steps from the big button to a saved fix, as the page would report them.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createEntry, isCorrection} from '../src/entry.js';

const near = (a, b) => Math.abs(a - b) < 5e-6;
function entry(options) {
  let clock = 1000;
  const e = createEntry({now: () => ++clock, ...options});
  // Tap the button, say it (the text grows as dictation goes), tap Done.
  const say = (text, steps = [text]) => { const had = e.start(); for (const s of steps) e.input(had + s); e.done(); };
  return {e, say, status: () => e.view().status, fix: () => e.view().fix, recents: () => e.view().recents};
}

test('say a fix, tap Done: it shows and is saved once', () => {
  const {e, say, status, fix, recents} = entry();
  assert.deepEqual(status(), {kind: '', text: 'Waiting for a fix'});
  assert.equal(e.view().button, 'Say or type a fix');
  assert.equal(e.start(), '');
  assert.deepEqual(status(), {kind: '', text: 'Waiting for a fix'});
  e.input('32');
  assert.deepEqual(status(), {kind: 'pend', text: 'Heard 32 degrees. Keep going.'});
  e.input('32 34.5 north');
  assert.deepEqual(status(), {kind: 'pend', text: 'Heard the latitude. Keep going with the longitude.'});
  assert.equal(fix(), null);
  e.input('32 34.5 north 117 8.4 west');
  assert.match(status().text, /of Imperial Beach Pier$/, 'the answer shows in the box’s own card, above the keyboard');
  assert.ok(near(fix().lat, 32.575));
  assert.equal(recents().length, 0, 'nothing is saved while the box is open');
  assert.equal(e.start(), '32 34.5 north 117 8.4 west', 'and its text is left alone');
  e.done();
  e.done();
  assert.deepEqual(status(), {kind: 'on', text: 'Fix: degrees, decimal minutes'});
  assert.deepEqual(recents().map(r => r.text), ['32 34.5 north 117 8.4 west']);
  say('32.68, -117.18');
  assert.deepEqual(recents().map(r => r.text), ['32.68, -117.18', '32 34.5 north 117 8.4 west']);
});

test('mid-sentence, a fix far away is not shown or saved', () => {
  const {e, fix, recents, status} = entry();
  e.start();
  e.input('32 34.5 17 8.4');
  assert.equal(fix(), null);
  assert.deepEqual(status(), {kind: 'pend', text: 'Keep going. Tap Done when the whole fix is in.'});
  e.done();
  assert.deepEqual(status(), {kind: 'off', text: 'Far from San Diego. Check the fix.'});
  assert.ok(near(fix().lon, -17.14), 'but once it’s done, it shows what was said');
  assert.equal(recents().length, 1);
});

// The first build put "32 40.5" in the Atlantic, saved that, and wiped it when
// the guard tapped to say the rest.
test('half a fix is kept, not saved, and the rest is added to it', () => {
  const {e, say, status, fix, recents} = entry();
  say('32 40.5');
  assert.deepEqual(status(), {kind: 'pend', text: 'Heard the latitude. Keep going with the longitude.'});
  assert.equal(fix(), null);
  assert.equal(recents().length, 0);
  assert.equal(e.view().button, 'Say or type the rest');
  assert.equal(e.start(), '32 40.5 ');
  e.input('32 40.5 117 8.4');
  e.done();
  assert.ok(near(fix().lat, 32.675) && near(fix().lon, -117.14));
  assert.deepEqual(recents().map(r => r.text), ['32 40.5 117 8.4']);
  assert.equal(e.view().button, 'Say or type a fix');
  assert.equal(e.start(), '', 'a whole fix is cleared for the next one');
});

test('starting over after half a fix works too', () => {
  const {say, fix} = entry();
  say('32 40.5');
  say('32 34.5 117 8.4');
  assert.ok(near(fix().lat, 32.575) && near(fix().lon, -117.14));
});

// In the first build, tapping Clear closed the box first, which saved the wrong fix.
test('Clear empties the box and saves nothing', () => {
  const {e, recents, status, fix} = entry();
  e.start();
  e.input('32 34.5 118 8.4');
  e.clear();
  e.done();
  assert.deepEqual([recents().length, fix(), e.view().text, e.view().open], [0, null, '', false]);
  assert.equal(status().text, 'Waiting for a fix');
  assert.equal(e.input('32 34.5 118 8.4 west'), false, 'dictation’s last words are turned away');
  assert.equal(e.view().text, '');
  assert.equal(recents().length, 0);
});

test('Clear after half a fix starts afresh', () => {
  const {e, say} = entry();
  say('32 40.5');
  e.clear();
  assert.equal(e.view().button, 'Say or type a fix');
  assert.equal(e.start(), '');
});

test('dictation’s last words after Done update the same fix', () => {
  const {e, say, fix, recents} = entry();
  say('32 34.5 117 8');
  assert.equal(e.input('32 34.5 117 8.4'), true);
  assert.ok(near(fix().lon, -117.14));
  assert.deepEqual(recents().map(r => r.text), ['32 34.5 117 8.4']);
  say('32 40.5');
  e.input('32 40.5 117 8.4');
  assert.equal(recents().length, 2, 'and finish a half one');
});

test('correcting the text replaces the wrong fix; a new one gets its own row', () => {
  const {e, say, recents} = entry();
  say('32 34.5 118 8.4');
  e.edit();
  for (const s of ['32 34.5 118', '32 34.5 1', '32 34.5 117 8', '32 34.5 117 8.4']) e.input(s);
  e.done();
  assert.deepEqual(recents().map(r => r.text), ['32 34.5 117 8.4']);
  e.edit();
  e.done();
  assert.equal(recents().length, 1, 'opening and closing the box changes nothing');
  e.edit();
  e.input('32 40.2 117 10.9');
  e.done();
  assert.deepEqual(recents().map(r => r.text), ['32 40.2 117 10.9', '32 34.5 117 8.4']);
});

test('what counts as a correction', () => {
  assert.ok(isCorrection('32 34.5 117 8.4', '32 35.5 117 8.4'));
  assert.ok(isCorrection('32 34.5 117 8', '32 34.5 117 8.4'));
  assert.ok(isCorrection('323961311708168', '32 39.613 11708168'));
  assert.ok(!isCorrection('32 34.5 117 8.4', '32 40.2 117 10.9'));
  assert.ok(!isCorrection('32 34.5 117 8.4', ''));
});

test('a reading that had to be worked out says so', () => {
  const {e, say, status, recents} = entry();
  e.start();
  e.input('323961311708168');
  assert.deepEqual(status(), {kind: 'on', text: 'Read as 32 39.613, 117 08.168'});
  e.done();
  assert.deepEqual(status(), {kind: 'on', text: 'Read as 32 39.613, 117 08.168. Check it.'});
  assert.ok(recents()[0].notes.includes('Re-read'));
});

test('“Could also be”: picking one swaps it in and updates the saved fix', () => {
  const {e, say, status, fix, recents} = entry();
  say('32 40 52 117 10 44');
  assert.equal(status().text, 'Could be read more than one way. Check the fix.');
  assert.deepEqual(fix().others.map(o => o.readAs), ['32 40.52, 117 10.44']);
  e.choose(0);
  assert.ok(near(fix().lat, 32.675333));
  assert.deepEqual(status(), {kind: 'on', text: 'Read as 32 40.52, 117 10.44'});
  assert.deepEqual(fix().others.map(o => o.readAs), ['32 40 52, 117 10 44'], 'and back again');
  assert.equal(recents().length, 1);
  assert.ok(near(recents()[0].lat, 32.675333));
  e.choose(0);
  assert.ok(near(recents()[0].lat, 32.681111));
  e.choose(5);
  assert.ok(near(fix().lat, 32.681111), 'nothing there to pick');
});

test('a recent fix shows as it was saved and isn’t saved again', () => {
  const old = {lat: 32.6, lon: -117.2, fmt: 'Decimal degrees', notes: ['Assumed west'], text: '32.6 117.2', t: 5};
  const {e, status, fix, recents} = entry({recents: [old], now: () => 60000});
  e.pick(old);
  assert.match(status().text, /^From recent fixes, /);
  assert.equal(fix().lat, 32.6);
  assert.equal(e.view().text, '32.6 117.2');
  assert.equal(e.input('32.6 117.2 west'), false, 'late words don’t touch it');
  e.edit();
  e.done();
  assert.deepEqual(recents(), [old]);
  e.edit();
  e.input('32.7 117.2');
  e.done();
  assert.deepEqual(recents().map(r => r.lat), [32.7, 32.6], 'changing it makes a new one');
  // Saved by an old version as something else, or with bits missing: shown as saved.
  e.pick({lat: 32, lon: -40.5, t: 6});
  assert.equal(status().kind, 'on');
  assert.equal(fix().near, false);
});

test('Assume N & W re-reads the fix that’s showing', () => {
  const {e, say, fix, recents, status} = entry();
  say('32 34.5 117 8.4');
  e.setAssume(false);
  assert.ok(near(fix().lon, 117.14));
  assert.equal(status().kind, 'off');
  e.setAssume(true);
  assert.ok(near(fix().lon, -117.14));
  assert.equal(recents().length, 1);
  assert.ok(near(recents()[0].lon, -117.14));
});

test('forgetting recent fixes keeps the one on screen', () => {
  const {e, say, fix, recents} = entry();
  say('32 34.5 117 8.4');
  e.forget();
  assert.equal(recents().length, 0);
  assert.ok(fix());
  e.input('32 34.5 117 8.45');
  assert.equal(recents().length, 1, 'a fix that changes afterwards is saved afresh');
});
