// Parser and geo-helper tests. Run with `npm test` (node --test, no dependencies).
// The CASES table is the prototype's known-good list; add a row whenever a new
// way of saying a fix turns up on the radio.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  parseFix, tokenize, distNm, bearing, compass, fmtDist, nearestLandmarks, toDDM, toDMS, LANDMARKS
} from '../src/twenny-core.js';

const TOL = 5e-6; // degrees, about half a metre

const CASES = [
  ['32 degrees 34.5 minutes north 117 degrees 8.4 minutes west', 32.575, -117.14],
  ['32.6795, -117.1840', 32.6795, -117.184],
  ['32°39\'10"N 117°15\'05"W', 32.652778, -117.251389],
  ['thirty two thirty seven point two, one seventeen oh nine point one', 32.62, -117.151667],
  ['N 32 40.77 W 117 11.04', 32.6795, -117.184],
  ['32 40 52 117 10 44', 32.681111, -117.178889],
  ['latitude 32.68 longitude -117.18', 32.68, -117.18],
  ['117.18 W 32.68 N', 32.68, -117.18],
  ['32.68 117.18', 32.68, -117.18],
  ['32-40.5N 117-08.4W', 32.675, -117.14],
  ['32° 34.500′ N   117° 08.400′ W', 32.575, -117.14],
  ['thirty two degrees forty minutes fifty two seconds north one hundred seventeen degrees ten minutes forty four seconds west', 32.681111, -117.178889],
  ['32 34 point 7 6 north 117 8 point 0 3 west', 32.579333, -117.133833],
  ['32 41.7 1:17 10.5', 32.695, -117.175],
  // Packed by dictation or written NMEA-style: DDMM.m, DDDMM.m, DDMMSS, DDDMMSS
  ['3234.5 11708.4', 32.575, -117.14],
  ['3234.5N 11708.4W', 32.575, -117.14],
  ['32 34.5 11708.4', 32.575, -117.14],
  ['323430 1170824', 32.575, -117.14],
  // Two numbers run together with no space, so one "number" has two decimal points
  ['32 39.61311708.168', 32.660217, -117.136133],
  ['32.6795117.184', 32.6795, -117.184],
  // Punctuation and units as people and phones write them
  ['32, 34.5, 117, 8.4', 32.575, -117.14],
  ['32,34.5,117,8.4', 32.575, -117.14],
  ['3,234.5 11,708.4', 32.575, -117.14],
  ['32:34:30 117:08:24', 32.575, -117.14],
  ['32 degrees 34.5 117 degrees 8.4', 32.575, -117.14],
  ['3234.500,N,11708.400,W', 32.575, -117.14],
  ['lat: 32.575 lon: -117.14', 32.575, -117.14],
  ['lat long 32.575 117.14', 32.575, -117.14],
  ['north west 32 34.5 117 8.4', 32.575, -117.14],
  ['32 34.5 1-17 8.4', 32.575, -117.14],
  // Words
  ['thirty-two thirty-four point five, one-seventeen eight point four', 32.575, -117.14],
  ['thirty two thirty four and a half one seventeen eight and a half', 32.575, -117.141667],
  ['one hundred and seventeen degrees eight minutes west thirty two degrees thirty four minutes north', 32.566667, -117.133333],
  ['thirty two forty point three zero one seventeen oh eight point four', 32.671667, -117.14],
  ['It’s 32 34.5, 117 8.4, over', 32.575, -117.14],
  // Said again
  ['32 34.5 north 117 8.4 west 32 34.5 north 117 8.4 west', 32.575, -117.14]
];

for (const [text, lat, lon] of CASES) {
  test(`parses: ${text}`, () => {
    const r = parseFix(text);
    assert.equal(r.state, 'ok', JSON.stringify(r));
    assert.ok(Math.abs(r.lat - lat) < TOL, `lat ${r.lat} != ${lat}`);
    assert.ok(Math.abs(r.lon - lon) < TOL, `lon ${r.lon} != ${lon}`);
  });
}

// Nothing here says where one number stops and the next starts, so Twenny has to
// work it out. It has to be right, near San Diego, and shown to the guard to check.
const GUESSES = [
  ['32 34.5 1 17 8.4', 32.575, -117.14, '32 34.5, 117 8.4'],
  ['32 34.5117 8.4', 32.575, -117.14, '32 34.5, 117 8.4'],
  ['3234.5117 8.4', 32.575, -117.14, '32 34.5, 117 8.4'],
  ['3 2 3 4.5 1 1 7 0 8.4', 32.575, -117.14, '32 34.5, 117 08.4'],
  ['32 34.5 north 1 17 8.4 west', 32.575, -117.14, '32 34.5, 117 8.4'],
  // Reported on the phone: "32 39.613" then "117 08.168", run together
  ['32 3911708', 32.65, -117.133333, '32 39, 117 08'],
  ['32 39.61311708', 32.660217, -117.133333, '32 39.613, 117 08'],
  // From the voice log: Safari on an iPhone dropped every point and space
  ['323961311708168', 32.660217, -117.136133, '32 39.613, 117 08.168'],
  // Said as digits only, with no "point", however the transcript groups them
  ['32 39 613 117 08 168', 32.660217, -117.136133, '32 39.613, 117 08.168'],
  ['3239613 11708168', 32.660217, -117.136133, '32 39.613, 117 08.168'],
  ['thirty two thirty nine six one three one seventeen oh eight one six eight', 32.660217, -117.136133, '32 39.613, 117 08.168'],
  ['three two three four decimal five one one seven zero eight decimal four', 32.575, -117.14, '32 34.5, 117 08.4'],
  ['three to three for decimal five one one seven oh ate decimal for', 32.575, -117.14, '32 34.5, 117 08.4'],
  // One number shared out between two
  ['30 2 34.5 100 17 8.4', 32.575, -117.14, '32 34.5, 117 8.4'],
  ['30 239.613 1 17:08.168', 32.660217, -117.136133, '32 39.613, 117 08.168'],
  ['thirty two forty one seventeen oh eight', 32.666667, -117.133333, '32 40, 117 08'],
  ['32 41 17 08', 32.666667, -117.133333, '32 40, 117 08'],
  ['32.34.5 117.08.4', 32.575, -117.14, '32 34.5, 117 08.4'],
  // Half a fix, then the whole of it from the start
  ['32 34.5 32 34.5 117 8.4', 32.575, -117.14, '32 34.5, 117 8.4']
];

for (const [text, lat, lon, readAs] of GUESSES) {
  test(`works out: ${text}`, () => {
    const r = parseFix(text);
    assert.equal(r.state, 'ok', JSON.stringify(r));
    assert.ok(Math.abs(r.lat - lat) < TOL && Math.abs(r.lon - lon) < TOL, JSON.stringify(r));
    assert.ok(r.near);
    assert.ok(r.guess);
    assert.equal(r.readAs, readAs);
    assert.ok(r.notes.includes('Re-read'));
  });
}

test('a fix that reads plainly isn’t flagged', () => {
  for (const s of ['32 34.5 117 8.4', '32.575, -117.14', '3234.5 11708.4', '32 40 52 117 10 44']) assert.equal(parseFix(s).guess, false, s);
});

test('offers the other reading when it’s close', () => {
  const others = s => parseFix(s).others.map(o => o.readAs);
  // Seconds, or hundredths of a minute with no "point"?
  assert.deepEqual(others('32 40 52 117 10 44'), ['32 40.52, 117 10.44']);
  assert.deepEqual(others('323430 1170824'), ['32 34.30, 117 08.24']);
  assert.deepEqual(others('32 39 6 117 08 1'), ['32 39 6, 117 08 1']);
  // Saying it any of these ways settles it.
  for (const s of ['32 40.52 117 10.44', '32 degrees 40 minutes 52 seconds 117 degrees 10 minutes 44 seconds', '323961311708168']) assert.deepEqual(others(s), [], s);
});

test('a far-off fix is shown as said, not moved closer', () => {
  for (const [s, lat, lon] of [['32 34.5 118 8.4', 32.575, -118.14], ['32.2008, 117.2254', 32.2008, -117.2254], ['45 10 120 5', 45.166667, -120.083333], ['40.7128 N 74.0060 W', 40.7128, -74.006]]) {
    const r = parseFix(s);
    assert.equal(r.state, 'ok', s);
    assert.ok(Math.abs(r.lat - lat) < TOL && Math.abs(r.lon - lon) < TOL, JSON.stringify(r));
    assert.equal(r.near, false, s);
    assert.equal(r.guess, false, s);
  }
});

test('two fixes: the last one wins, the first is offered', () => {
  const r = parseFix('32 34.5 117 8.4 correction 32 35.5 117 8.4');
  assert.ok(Math.abs(r.lat - 32.591667) < TOL);
  assert.ok(r.notes.includes('Heard two fixes'));
  assert.ok(Math.abs(r.others[0].lat - 32.575) < TOL);
});

test('a word it doesn’t know in the middle of a fix is reported', () => {
  assert.ok(parseFix('32 34.5 plenty 117 8.4').notes.includes('Skipped “plenty”'));
  assert.deepEqual(parseFix('swimmer at 32 34.5 north 117 8.4 west heading out').notes, []);
});

test('reports the format that was used', () => {
  assert.equal(parseFix('32.6795, -117.1840').fmt, 'Decimal degrees');
  assert.equal(parseFix('N 32 40.77 W 117 11.04').fmt, 'Degrees, decimal minutes');
  assert.equal(parseFix('32 40 52 117 10 44').fmt, 'Degrees, minutes, seconds');
});

test('one coordinate is partial', () => {
  assert.deepEqual(parseFix('32 40.5 north'), {state: 'partial', msg: 'Heard the latitude. Keep going with the longitude.'});
  assert.deepEqual(parseFix('117 10 west'), {state: 'partial', msg: 'Heard the longitude. Now say the latitude.'});
});

test('half a fix is never a position', () => {
  // The first build read the first two of these as a spot in the Atlantic.
  const msg = s => { const r = parseFix(s); assert.equal(r.state, 'partial', `${s}: ${JSON.stringify(r)}`); return r.msg; };
  assert.equal(msg('32 40.5'), 'Heard the latitude. Keep going with the longitude.');
  assert.equal(msg('32 34.5 117'), 'Heard the latitude and 117 degrees. Keep going with the minutes.');
  assert.equal(msg('32 34.5 1 17'), 'Heard the latitude and 117 degrees. Keep going with the minutes.');
  assert.equal(msg('32 34.5 117 0'), 'Heard the latitude and 117 degrees. Keep going with the minutes.');
  assert.equal(msg('32 34.5 1'), 'Heard the latitude. Keep going with the longitude.');
  assert.equal(msg('lat long 32 34.5'), 'Heard the latitude. Keep going with the longitude.');
  assert.equal(msg('32 39 613'), 'Heard the latitude. Keep going with the longitude.');
  assert.equal(msg('117 8.4'), 'Heard the longitude. Now say the latitude.');
  assert.equal(msg('32'), 'Heard 32 degrees. Keep going.');
  assert.equal(msg('32 117'), 'Only heard whole degrees. Say the minutes too.');
});

test('a big number is only unpacked when its minutes and seconds make sense', () => {
  assert.equal(parseFix('3275 11708.4').state, 'error', '75 minutes');
});

test('no numbers is empty', () => {
  assert.deepEqual(parseFix(''), {state: 'empty'});
  assert.deepEqual(parseFix('hello'), {state: 'empty'});
});

test('assume north and west', () => {
  const on = parseFix('32.68 117.18', true);
  assert.equal(on.lon, -117.18);
  assert.deepEqual(on.notes, ['Assumed west']);
  const off = parseFix('32.68 117.18', false);
  assert.equal(off.lon, 117.18);
  assert.deepEqual(off.notes, []);
  // A spoken direction always wins over the assumption.
  assert.equal(parseFix('32.68 N 117.18 E', true).lon, 117.18);
  assert.equal(parseFix('-32.68, -117.18', true).lat, -32.68);
});

test('errors', () => {
  assert.equal(parseFix('32 north 33 north').msg, 'Heard two latitudes. Check the directions.');
  assert.equal(parseFix('32 40 north 117 10 west 33 north').msg, 'Heard more than two coordinates. Clear the box and say it again.');
  for (const s of ['32 61 117 10', 'one two three four five six seven eight']) assert.equal(parseFix(s).state, 'error', s);
  assert.equal(parseFix('32 34.5 117 68.4').msg, 'Minutes must be under 60.');
  assert.equal(parseFix('32 117 8.4').msg, 'Only heard whole degrees for the first number. Clear the box and say it again.');
});

test('tokenize reads spoken numbers', () => {
  const nums = tokenize('one seventeen oh nine point one').filter(t => t.t === 'num').map(t => t.v);
  assert.deepEqual(nums, [117, 9.1]);
});

test('"oh eight" keeps its zero', () => {
  assert.deepEqual(tokenize('oh eight').filter(t => t.t === 'num').map(t => [t.v, t.raw]), [[8, '08']]);
});

test('distance and bearing', () => {
  const pier = {lat: 32.5794, lon: -117.1339}, west = {lat: 32.5794, lon: -117.14};
  assert.ok(Math.abs(distNm(pier, west) - 0.30862) < 1e-4);
  assert.ok(Math.abs(bearing(pier, west) - 270) < 0.01);
  assert.equal(compass(bearing(pier, west)), 'W');
  assert.equal(compass(0), 'N');
  assert.equal(compass(359), 'N');
  assert.equal(compass(11.26), 'NNE');
  assert.equal(compass(247.5), 'WSW');
});

test('fmtDist uses yards close in, nautical miles further out', () => {
  assert.equal(fmtDist(0.3), '610 yd');
  assert.equal(fmtDist(3.456), '3.5 nm');
  assert.equal(fmtDist(12.6), '13 nm');
});

test('DDM and DMS output', () => {
  assert.equal(toDDM(32.6795, true), '32° 40.770′ N');
  assert.equal(toDDM(-117.184, false), '117° 11.040′ W');
  assert.equal(toDMS(32.681111, true), '32° 40′ 52.0″ N');
  assert.equal(toDMS(-117.178889, false), '117° 10′ 44.0″ W');
  assert.equal(toDDM(32.99999999, true), '33° 00.000′ N');
  assert.equal(toDMS(32.9999999, true), '33° 00′ 00.0″ N');
});

test('nearest landmark', () => {
  const [first] = nearestLandmarks({lat: 32.575, lon: -117.14});
  assert.equal(first.name, 'Imperial Beach Pier');
  assert.ok(Math.abs(first.d - 0.40625) < 1e-4);
  assert.ok(LANDMARKS.length >= 10);
});

test('landmarks file is sane (catches a dropped minus or a typo)', () => {
  const names = new Set();
  for (const l of LANDMARKS) {
    assert.equal(typeof l.name, 'string', JSON.stringify(l));
    assert.ok(!names.has(l.name), 'duplicate name ' + l.name);
    names.add(l.name);
    assert.ok(l.lat > 32.4 && l.lat < 33.0, `${l.name}: lat ${l.lat} is not near San Diego`);
    assert.ok(l.lon > -117.5 && l.lon < -117.0, `${l.name}: lon ${l.lon} is not near San Diego (west is negative)`);
  }
});
