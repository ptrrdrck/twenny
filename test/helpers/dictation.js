// Pretend dictation: random fixes on this coast, said in each format and written
// down the ways phones have written them. Seeded, so a failure comes back.

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The water from the border to Mission Beach, out to about 12 nm.
export const randomFix = r => ({lat: 32.52 + r() * 0.27, lon: 117.10 + r() * 0.25});

// How a guard might give it: format and decimal places.
export const FORMATS = [['DDM', 3], ['DDM', 2], ['DDM', 1], ['DDM', 0], ['DMS', 0], ['DMS', 1], ['DD', 4], ['DD', 5]];

// One coordinate as said: the digits of each field, and the exact value they stand for.
function said(v, fmt, places) {
  const per = {DD: 1, DDM: 60, DMS: 3600}[fmt], unit = 10 ** places;
  const total = Math.round(v * per * unit);
  const whole = Math.floor(total / unit), frac = places ? String(total % unit).padStart(places, '0') : '';
  const two = n => String(n).padStart(2, '0');
  const fields = fmt === 'DD' ? [String(whole)] : fmt === 'DDM' ? [String(Math.floor(whole / 60)), two(whole % 60)]
    : [String(Math.floor(whole / 3600)), two(Math.floor(whole / 60) % 60), two(whole % 60)];
  return {fields, frac, val: total / unit / per, fmt};
}
export const say = (fix, fmt, places) => ({lat: said(fix.lat, fmt, places), lon: said(fix.lon, fmt, places)});

const UNITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const TEENS = ['ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
function twoWords(s) {
  const n = +s;
  if (s[0] === '0') return 'oh ' + (n ? UNITS[n] : 'oh');
  return n < 20 ? TEENS[n - 10] : TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + UNITS[n % 10] : '');
}
const digitWords = s => [...s].map(d => UNITS[d]).join(' ');

const write = (c, between = ' ', dot = '.') => c.fields.join(between) + (c.frac && dot + c.frac);
const both = (a, b, f, gap = ' ') => f(a) + gap + f(b);
const inWords = c => (c.fields[0].length === 3 ? 'one ' + twoWords(c.fields[0].slice(1)) : twoWords(c.fields[0])) +
  c.fields.slice(1).map(f => ' ' + twoWords(f)).join('') + (c.frac && ' point ' + digitWords(c.frac));
const inDigits = c => digitWords(c.fields.join('')) + (c.frac && ' decimal ' + digitWords(c.frac));
const named = (c, dir, [deg, min, sec]) => c.fields.map((f, i) => f + (i === c.fields.length - 1 && c.frac ? '.' + c.frac : '') + [deg, min, sec][i]).join(' ') + dir;
const noZeros = c => ({...c, fields: c.fields.map(f => String(+f))});
const degreesOnly = c => c.fields.length === 1;

// How it can come out as text. Each takes the two coordinates and gives the
// transcript, or null when it doesn't apply. `sure` ones leave nothing to guess:
// they must read right, with no "check it".
export const WRITERS = {
  'as said': {sure: true, write: (a, b) => both(a, b, write)},
  'with directions': {sure: true, write: (a, b) => `${write(a)} north ${write(b)} west`},
  'with a comma': {sure: true, write: (a, b) => both(a, b, write, ', ')},
  'with every unit named': {sure: true, write: (a, b) => named(a, ' north', [' degrees', ' minutes', ' seconds']) + ' ' + named(b, ' west', [' degrees', ' minutes', ' seconds'])},
  'with symbols': {sure: true, write: (a, b) => named(a, 'N', ['°', "'", '"']) + ' ' + named(b, 'W', ['°', "'", '"'])},
  'hyphens': {sure: true, write: (a, b) => degreesOnly(a) ? null : both(a, b, c => write(c, '-'))},
  'commas everywhere': {sure: true, write: (a, b) => both(a, b, c => write(c, ', '), ', ')},
  'packed (3239.613)': {sure: true, write: (a, b) => both(a, b, c => write(c, ''))},
  '117 as 1:17': {sure: true, write: (a, b) => `${write(a)} ${write(b).replace(/^1/, '1:')}`},
  'said twice': {sure: true, write: (a, b) => (t => t + ' ' + t)(`${write(a)} north ${write(b)} west`)},
  'no leading zeros': {write: (a, b) => both(noZeros(a), noZeros(b), write)},
  'no gap between the two': {write: (a, b) => a.frac ? write(a) + write(b) : null},
  'packed, no gap': {write: (a, b) => a.frac ? write(a, '') + write(b, '') : null},
  '117 as 1 17': {write: (a, b) => `${write(a)} ${write(b).replace(/^1/, '1 ')}`},
  'decimals split (39.6 13)': {write: (a, b) => a.frac.length < 3 ? null : both(a, b, c => write({...c, frac: c.frac[0] + ' ' + c.frac.slice(1)}))},
  'dots everywhere': {write: (a, b) => degreesOnly(a) || !a.frac ? null : both(a, b, c => write(c, '.'))},
  'no "point"': {write: (a, b) => a.frac ? both(a, b, c => write(c, ' ', ' ')) : null},
  'no "point", two numbers': {write: (a, b) => a.frac ? both(a, b, c => write(c, '', '')) : null},
  'no "point", one number': {write: (a, b) => a.frac ? both(a, b, c => write(c, '', ''), '') : null},
  'no "point", one number, handed over twice': {write: (a, b) => a.frac ? (t => t + ' ' + t)(both(a, b, c => write(c, '', ''), '')) : null},
  'one digit at a time': {write: (a, b) => both(a, b, c => [...c.fields.join('')].join(' ') + (c.frac && '.' + [...c.frac].join(' ')))},
  'number words': {write: (a, b) => both(a, b, inWords)},
  'digit words': {write: (a, b) => both(a, b, inDigits)},
  'digit words, radio style': {write: (a, b) => both(a, b, inDigits).replace(/\bnine\b/g, 'niner').replace(/\bfive\b/g, 'fife')},
  'sound-alikes': {write: (a, b) => both(a, b, inDigits).replace(/\btwo\b/g, 'to').replace(/\bfour\b/g, 'for').replace(/\beight\b/g, 'ate')}
};
