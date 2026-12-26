import {test} from 'node:test';
import assert from 'node:assert/strict';
import {nearest, fromYou, relTo, farWarning, formats, copyText, mapLinks, addRecent, usableRecents, when} from '../src/fix.js';

const PIER = {lat: 32.5794, lon: -117.1339};

test('landmark line', () => {
  const fix = {lat: 32.577385, lon: -117.139674}; // 640 yd WSW of the pier
  const n = nearest(fix);
  assert.equal(n.name, 'Imperial Beach Pier');
  assert.equal(n.line, '640 yd WSW of Imperial Beach Pier');
  assert.equal(relTo(PIER, PIER, 'Imperial Beach Pier'), 'At Imperial Beach Pier');
});

test('line from you', () => {
  assert.equal(fromYou({lat: 32.58, lon: -117.13}, PIER), '410 yd W of you');
});

test('no warning for local fixes', () => {
  assert.equal(farWarning({lat: 32.62, lon: -117.15}), null);
  assert.equal(farWarning({lat: 32.66, lon: -117.40}), null); // ~9 nm off Point Loma
});

test('far warning names the likely mistake', () => {
  assert.match(farWarning({lat: -32.58, lon: -117.14}), /^3,909 nm .*came out south\. Did they say north\?$/);
  assert.match(farWarning({lat: 32.58, lon: 117.14}), /came out east\. Did they say west\?$/);
  assert.match(farWarning({lat: -32.58, lon: 117.14}), /south and east/);
  assert.match(farWarning({lat: 33.58, lon: -117.14}), /^49 nm .*Check the numbers\.$/);
});

test('three formats, copy text and map links', () => {
  const fix = {lat: 32.6795, lon: -117.184};
  assert.deepEqual(formats(fix), {
    ddm: '32° 40.770′ N  117° 11.040′ W',
    dms: '32° 40′ 46.2″ N  117° 11′ 02.4″ W',
    dd: '32.67950, -117.18400'
  });
  assert.equal(copyText(fix), '32° 40.770′ N 117° 11.040′ W (32.67950, -117.18400)');
  const l = mapLinks(fix);
  assert.equal(l.apple, 'https://maps.apple.com/?ll=32.679500,-117.184000&q=Twenny%20fix');
  assert.equal(l.google, 'https://www.google.com/maps/search/?api=1&query=32.679500,-117.184000');
});

test('addRecent keeps newest first, skips repeats, caps length', () => {
  const a = {lat: 32.6, lon: -117.1, t: 1}, b = {lat: 32.7, lon: -117.2, t: 2};
  assert.deepEqual(addRecent([], a), [a]);
  assert.deepEqual(addRecent([a], b), [b, a]);
  const again = {...b, t: 3};
  assert.deepEqual(addRecent([b, a], again), [again, a]);
  const many = Array.from({length: 30}, (_, i) => ({lat: 32 + i / 100, lon: -117, t: i}));
  assert.equal(many.reduce((l, e) => addRecent(l, e, 25), []).length, 25);
});

test('recent fixes saved on the phone: anything that isn’t a fix is dropped', () => {
  const good = {lat: 32.6, lon: -117.1, t: 1};
  assert.deepEqual(usableRecents([good, null, {}, {lat: '32', lon: 5, t: 1}, {lat: 1, lon: NaN, t: 2}]), [good]);
  for (const junk of [null, 'x', {}, 7]) assert.deepEqual(usableRecents(junk), []);
});

test('when: a time today, a date before that', () => {
  const now = new Date(2026, 9, 26, 14, 5).getTime();
  assert.match(when(now, now), /2:05/);
  assert.doesNotMatch(when(now, now), /26/);
  assert.match(when(now - 3 * 86400000, now), /23.*2:05/);
});
