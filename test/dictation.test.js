// The reader against thousands of made-up transcripts (test/helpers/dictation.js):
// random fixes on this coast, said in every format, written down the ways phones
// have written them. One wrong position shown as if it were certain is a failure.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseFix} from '../src/twenny-core.js';
import {rng, randomFix, say, WRITERS, FORMATS} from './helpers/dictation.js';

const PER_FORMAT = 25;
const TOL = 5e-6;   // degrees, about half a metre
const hits = (f, s) => Math.abs(f.lat - s.lat.val) < TOL && Math.abs(f.lon + s.lon.val) < TOL;

for (const [name, {write, sure}] of Object.entries(WRITERS)) {
  test(`dictation: ${name}`, () => {
    const r = rng(32117);
    for (const [fmt, places] of FORMATS) {
      for (let i = 0; i < PER_FORMAT; i++) {
        const s = say(randomFix(r), fmt, places), text = write(s.lat, s.lon);
        if (text === null) continue;
        const got = parseFix(text), what = `${fmt}, ${places} places: "${text}" -> ${JSON.stringify(got)}`;
        assert.equal(got.state, 'ok', what);
        if (sure) {
          assert.ok(hits(got, s), 'wrong: ' + what);
          assert.equal(got.guess, false, 'nothing to guess here: ' + what);
        } else {
          // Right, or the right one is among "Could also be".
          assert.ok([got, ...got.others].some(f => hits(f, s)), 'wrong: ' + what);
        }
        assert.ok(got.others.length <= 5, 'too many alternatives: ' + what);
      }
    }
  });
}

// A fix that reads plainly as it stands is never pulled over to San Diego, however far off it is.
test('a plain fix anywhere on earth stays where it was said', () => {
  const r = rng(90180);
  for (let i = 0; i < 4000; i++) {
    // Half of them worldwide, half just outside the local waters, where the pull is strongest.
    const fix = i % 2 ? {lat: 1 + r() * 88, lon: 1 + r() * 178} : {lat: 30 + r() * 6, lon: 114 + r() * 6};
    const [fmt, places] = FORMATS[i % FORMATS.length], s = say(fix, fmt, places), text = WRITERS['as said'].write(s.lat, s.lon);
    // Whole minutes with a local latitude are the exception: "32 55 41 27" is more likely
    // a latitude to the second and the start of a longitude, "32 56 100 18" the start of 118.
    if (fmt === 'DDM' && !places && Math.abs(fix.lat - 32.65) < 2 && fix.lon < 114) continue;
    const got = parseFix(text);
    assert.ok(got.state === 'ok' && !got.guess, `"${text}" -> ${JSON.stringify(got)}`);
    // "32 40 52" can be 32 40.52 too: then the plain one still has to be on offer.
    assert.ok([got, ...got.others].some(f => hits(f, s) || (Math.abs(Math.abs(f.lat) - s.lon.val) < TOL)), `"${text}" -> ${JSON.stringify(got)}`);
  }
});

test('stray numbers don’t turn into a fix off San Diego', () => {
  const r = rng(7);
  for (let i = 0; i < 5000; i++) {
    const text = Array.from({length: 1 + Math.floor(r() * 6)}, () => Math.floor(r() * 10 ** (1 + Math.floor(r() * 4))) + (r() < .3 ? '.' + Math.floor(r() * 1000) : '')).join(' ');
    const got = parseFix(text);
    assert.ok(!(got.state === 'ok' && got.near && got.guess), `"${text}" -> ${JSON.stringify(got)}`);
  }
});

test('long text is refused quickly instead of freezing the page', () => {
  const start = performance.now();
  for (const text of ['3 2 3 9 6 1 3 1 1 7 0 8 1 6 8 '.repeat(3), '32 34.5 117 8.4 '.repeat(5), '1 '.repeat(5000)]) parseFix(text);
  assert.ok(performance.now() - start < 2000);
});
