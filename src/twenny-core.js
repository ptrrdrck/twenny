// twenny-core.js: turns what was heard into a fix. Geo helpers are at the end.
//
// Dictation doesn't write a fix down the way it was said. "Thirty two thirty nine
// point six one three, one seventeen oh eight point one six eight" can arrive as
//   32 39.613 117 08.168      3239.613 11708.168      32 39.613 1 17 8.168
//   32 39.61311708.168        32 39 613 117 08 168    323961311708168
// so no one grammar covers it. Twenny boils the text down to its digits and what
// sat between them, tries every way of cutting those digits into a latitude and a
// longitude, and charges each reading for what it has to assume (HABITS, SLIPS).
// The cheapest wins and close runners-up are offered as well. A reading that had
// to guess only counts if it lands near San Diego, and is shown for checking.
//
// parseFix(text, assumeNW) returns one of
//   {state: 'ok', lat, lon, fmt, notes, near, readAs, guess, others}
//       near: within FAR_NM of a landmark; readAs: "32 39.613, 117 08.168"; guess:
//       it had to work that out; others: the runners-up, same shape
//   {state: 'partial', msg}   part of a fix: what was heard, what's missing
//   {state: 'error', msg}
//   {state: 'empty'}          no numbers yet
// Tests: test/parser.test.js (known ways of saying a fix) and
// test/dictation.test.js (thousands of simulated transcripts).

import {LANDMARKS} from '../data/landmarks.js';
export {LANDMARKS};

/* ---------- words to tokens ---------- */

const DIGIT = {
  zero: '0', oh: '0', o: '0', one: '1', won: '1', two: '2', too: '2', three: '3', tree: '3', four: '4', fower: '4',
  five: '5', fife: '5', six: '6', seven: '7', eight: '8', ate: '8', nine: '9', niner: '9'
};
const TEEN = {
  ten: '10', eleven: '11', twelve: '12', thirteen: '13', fourteen: '14', fifteen: '15',
  sixteen: '16', seventeen: '17', eighteen: '18', nineteen: '19'
};
const TENS = {
  twenty: '2', thirty: '3', forty: '4', fourty: '4', fifty: '5', sixty: '6', seventy: '7', eighty: '8', ninety: '9'
};
// Could be a digit or just a word: "three to three for" is 3234, "32 34.5 to 117 8.4" isn't 2.
const MAYBE = {to: '2', for: '4', fore: '4'};

const mark = (t, v, ...words) => words.map(w => [w, {t, v}]);
const MARKS = new Map([
  ...mark('unit', 'deg', 'degrees', 'degree', 'deg', 'degs', 'd', '°', 'º', '˚'),
  ...mark('unit', 'min', 'minutes', 'minute', 'min', 'mins', 'm', '′', "'", '’', '‘', '`', '´'),
  ...mark('unit', 'sec', 'seconds', 'second', 'sec', 'secs', '″', '"', '“', '”', "''", '’’', '′′'),
  ...mark('dir', 'N', 'north', 'n'), ...mark('dir', 'S', 'south', 's'),
  ...mark('dir', 'E', 'east', 'e'), ...mark('dir', 'W', 'west', 'w'),
  ...mark('axis', 'lat', 'latitude', 'lat'),
  ...mark('axis', 'lon', 'longitude', 'lon', 'long', 'lng'),
  ...mark('minus', '-', 'minus', 'negative', 'neg', '-'),
  ...mark('sep', ',', 'comma', ',', ';', '|', '\n')
]);
// Said around a fix without meaning anything for it. Any other word in the
// middle of one is reported ("Skipped …"): it may be a number misheard.
const FILLER = new Set(('a about again and approximately at break by copy correction er fix gps i is it its over position ' +
  'repeat roger s say slash so space that the then um uh we were with').split(' '));

const num = raw => ({t: 'num', raw, v: parseFloat(raw)});

// Number words from ws[i]: "thirty two" -> 32, "one seventeen" -> 117, "oh eight" -> 08.
function numberWords(ws, i) {
  const twoDigits = j => TEEN[ws[j]] ? {raw: TEEN[ws[j]], next: j + 1}
    : !TENS[ws[j]] ? null
    : DIGIT[ws[j + 1]] > 0 ? {raw: TENS[ws[j]] + DIGIT[ws[j + 1]], next: j + 2}
    : {raw: TENS[ws[j]] + '0', next: j + 1};
  const w = ws[i], bare = w === 'hundred';
  if (bare || (DIGIT[w] > 0 && ws[i + 1] === 'hundred')) {
    let j = i + (bare ? 1 : 2);
    if (ws[j] === 'and') j++;
    const rest = twoDigits(j) || (DIGIT[ws[j]] > 0 ? {raw: '0' + DIGIT[ws[j]], next: j + 1} : {raw: '00', next: j});
    return {raw: (bare ? '1' : DIGIT[w]) + rest.raw, next: rest.next};
  }
  if (DIGIT[w] === undefined) return twoDigits(i);
  const after = DIGIT[w] === '1' ? twoDigits(i + 1) : null;
  if (after) return {raw: '1' + after.raw, next: after.next};
  // "oh eight" -> 08, but "zero one seventeen" is 0 and 117.
  if (DIGIT[w] === '0' && DIGIT[ws[i + 1]] > 0 && !(DIGIT[ws[i + 1]] === '1' && twoDigits(i + 2))) return {raw: '0' + DIGIT[ws[i + 1]], next: i + 2};
  return {raw: DIGIT[w], next: i + 1};
}

// Numbers keep the punctuation typed inside them ("1:17", "32-40-52", "3,234.5"):
// cells() below decides what it means.
const LEXER = /\d+(?:[.:,/-]\d+)*|\.\d+|''|’’|′′|½|[a-z]+|\n|[^\s\w]/g;

export function tokenize(input) {
  // "thirty-two" is two words, and the s in "it's" isn't south.
  const ws = String(input).toLowerCase().replace(/[−–—]/g, '-')
    .replace(/([a-z])-(?=[a-z])/g, '$1 ').replace(/([a-z])['’‘](?=[a-z])/g, '$1').match(LEXER) || [];
  const toks = [];
  // The number a decimal belongs to: the last one, even past its unit ("34 minutes decimal 5").
  const addDecimals = digits => {
    let k = toks.length - 1;
    if (k > 0 && toks[k].t === 'unit') k--;
    if (k >= 0 && (toks[k].t === 'num' || toks[k].t === 'maybe') && !toks[k].raw.includes('.')) toks[k] = num(toks[k].raw + '.' + digits);
    else toks.push(num('0.' + digits));
  };
  for (let i = 0; i < ws.length;) {
    const w = ws[i];
    const spoken = numberWords(ws, i);
    if (w === 'point' || w === 'dot' || w === 'decimal') {
      const digits = /^\d+$/.test(ws[i + 1]) ? ws[i + 1] : MAYBE[ws[i + 1]];
      const next = numberWords(ws, i + 1) || (digits ? {raw: digits, next: i + 2} : null);
      if (next) addDecimals(next.raw);
      i = next ? next.next : i + 1;
    } else if (w === 'half' || w === '½' || (w === '1/2' && toks.length)) {
      addDecimals('5');
      i++;
    } else if (w[0] === '.' && w.length > 1) {
      addDecimals(w.slice(1));
      i++;
    } else if (/^\d/.test(w)) {
      toks.push(num(w));
      i++;
    } else if (spoken) {
      // "oh 8.4": the zero belongs to the digit after it.
      const glued = spoken.raw === '0' && /^\d(?!\d)/.test(ws[spoken.next] || '');
      toks.push(num(glued ? '0' + ws[spoken.next] : spoken.raw));
      i = spoken.next + (glued ? 1 : 0);
    } else {
      if (MARKS.has(w)) toks.push({...MARKS.get(w)});
      else if (MAYBE[w]) toks.push({t: 'maybe', raw: MAYBE[w]});
      else if (/^[a-z]/.test(w) && !FILLER.has(w)) toks.push({t: 'word', v: w});
      i++;
    }
  }
  return toks;
}

/* ---------- tokens to digits and gaps ---------- */

// The digits, and the gap before each one (gaps[n] is what followed the last):
//   {kind, marks, before, after}
// kind is 'none' (run together), 'point', 'space', 'colon', 'hyphen', 'thousands'
// ("3,234") or 'marks', with the unit, direction and separator tokens in `marks`.
// before and after are how many digits run together on each side.
function cells(toks) {
  const digits = [], gaps = [];
  let marks = [];
  const add = (d, kind) => {
    digits.push(d);
    gaps.push({kind: marks.length ? 'marks' : kind, marks});
    marks = [];
  };
  for (const t of toks) {
    if (t.t === 'word' || t.t === 'maybe') continue;
    if (t.t !== 'num') { marks.push(t); continue; }
    let kind = 'space', hasPoint = false;
    for (const [part] of t.raw.matchAll(/\d+|\D/g)) {
      if (/\d/.test(part)) {
        // "3,234.5" is a thousands comma; "32.68,117.18" and "32,34.5" separate two numbers.
        if (kind === ',') {
          kind = part.length === 3 && !hasPoint ? 'thousands' : 'space';
          if (kind === 'space') marks.push({t: 'sep', v: ','});
          hasPoint = false;
        }
        [...part].forEach((d, k) => add(d, k ? 'none' : kind));
      } else {
        kind = {'.': 'point', '-': 'hyphen', ',': ','}[part] || 'colon';
        hasPoint = hasPoint || part === '.';
      }
    }
  }
  gaps.push({kind: 'marks', marks});

  return {digits, gaps: measured(gaps)};
}

function measured(gaps) {
  gaps.forEach((g, i) => { g.before = !i ? 0 : i > 1 && gaps[i - 1].kind === 'none' ? gaps[i - 1].before + 1 : 1; });
  for (let i = gaps.length - 2; i >= 0; i--) gaps[i].after = gaps[i + 1].kind === 'none' ? gaps[i + 1].after + 1 : 1;
  return gaps;
}

// Three or more digits read out one at a time ("1 1 7 0 8", "1 1 7 08") are one
// run of digits. Returns the cells joined up like that, or null if there are none.
// The gaps that were joined are marked `apart` in the originals, so the text as it
// stands is only read with those digits as separate numbers.
function spelledOut({digits, gaps}) {
  const one = i => gaps[i].before === 1, zero = i => gaps[i].before === 2 && digits[i - 2] === '0';
  const single = i => gaps[i].after === 1, zeroed = i => gaps[i].after === 2 && digits[i] === '0';
  const breaks = gaps.map((_, i) => i).filter(i => i > 0 && gaps[i].kind !== 'none');
  const between = i => i !== undefined && gaps[i].kind === 'space' && ((one(i) && (single(i) || zeroed(i))) || (zero(i) && single(i)));
  const joined = breaks.filter((g, i) => between(g) && (between(breaks[i - 1]) || between(breaks[i + 1])));
  if (!joined.length) return null;
  for (const i of joined) gaps[i].apart = true;
  return {digits, gaps: measured(gaps.map((g, i) => (joined.includes(i) ? {...g, kind: 'none'} : {...g})))};
}

/* ---------- what a reading costs ---------- */

// What a reading has to assume. A habit (not saying "point", running degrees and
// minutes together) is charged once per fix, however many numbers show it.
const HABITS = {
  packed: 1,           // "3234.5" for 32 34.5
  comma: 1,            // "32, 34.5"
  dots: 2,             // "32.34.5"
  oneDigit: 1,         // "1178.4" for 117 8.4: no leading zero to go by
  noPointDDM: 1.5,     // "39 613" for 39.613
  noPointDMS: 2.5,
  noPointDD: 3,
  shortSeconds: 1      // "39 6" for 39′ 06″: more likely 39.6
};
// A slip is charged every time.
const SLIPS = {
  spelled: .25,        // "3 2" for 32
  oneSeventeen: 1.5,   // "1 17" for 117
  join: 2,             // any other number written as two
  splitDecimals: 1,    // "39.6 13" for 39.613
  runOn: 3,            // nothing between latitude and longitude: "39.61311708"
  lonFirst: 1.5,
  maybe: 1,            // "to" for 2, "for" for 4
  refill: 2            // "30 2" for 32, "41 17" for 40 117
};
// Everything else makes the reading a guess: it only counts if it lands near San
// Diego, and the guard is shown how it was read.
const SURE = new Set(['packed', 'comma', 'lonFirst']);

const price = uses => uses.reduce((c, u, i) => c + (SLIPS[u] || (uses.indexOf(u) === i ? HABITS[u] : 0)), 0);
const isGuess = uses => uses.some(u => !SURE.has(u));

// On this coast it's usually degrees and decimal minutes. `places` is how many
// decimals the format usually has; each one past that costs LONG, 6 at most.
const FORMATS = {
  DDM: {name: 'Degrees, decimal minutes', cost: 0, places: 3},
  DD: {name: 'Decimal degrees', cost: .5, places: 6},
  DMS: {name: 'Degrees, minutes, seconds', cost: 1, places: 1}
};
const LONG = 1;
const MIXED = 2.5;          // two formats in one fix
const UNEVEN = 1;           // per decimal place one coordinate has over the other, 2 at most
const NM_PER_POINT = 4;     // the further from a landmark the less likely, up to OFFSHORE
const OFFSHORE = 2.5;
const REGION_NM = 200;      // this far down the coast or out to sea is still a real call...
const FAR = 10;             // ...and beyond it, more likely something misheard
const UNFINISHED = 4;       // only part of a fix

const GUESS_LIMIT = 11;     // a guess that costs more than this is no reading at all
const HALF_LIMIT = 5;       // the same for half a fix, with no second number to check it against
const OFFER_WITHIN = 2.5;   // runners-up this close to the winner are offered too
const MAX_DIGITS = 50;      // more than any fix has, even said twice

const formatCost = c => FORMATS[c.fmt].cost + longCost(c);
const longCost = c => Math.min(6, Math.max(0, c.places - FORMATS[c.fmt].places)) * LONG;

/* ---------- reading the digits ---------- */

const local = (val, isLat) => Math.abs(val - (isLat ? HOME.lat : HOME.lon)) < 1.5;

const LEVELS = [
  {unit: 'deg', width: 3, per: 1, fmt: 'DD'},
  {unit: 'min', width: 2, per: 60, fmt: 'DDM', over: 'Minutes must be under 60.'},
  {unit: 'sec', width: 2, per: 3600, fmt: 'DMS', over: 'Seconds must be under 60.'}
];

// Every coordinate that could start at digit `start` (and end at `to`, if given), as
//   {end, val, fmt, places, text, uses, guess, bad, unfinished}
function coordinates({digits, gaps}, start, to = 0) {
  const out = [], n = digits.length;
  const unitAt = k => (gaps[k].marks.find(m => m.t === 'unit') || {}).v;
  const runsOn = k => gaps[k].kind === 'none' || gaps[k].kind === 'thousands';

  // What it takes to read straight across gap k inside a number; null if it can't be.
  const across = (k, inDecimals) => {
    const {kind, before, after, apart} = gaps[k];
    const oneSeventeen = digits[k - 1] === '1' && before === 1 && after === 2;
    if (runsOn(k) || (oneSeventeen && (kind === 'colon' || kind === 'hyphen'))) return [];
    if (kind !== 'space' || apart) return null;
    if (before === 1 && after === 1) return inDecimals ? [] : ['spelled'];
    return [inDecimals ? 'splitDecimals' : oneSeventeen ? 'oneSeventeen' : 'join'];
  };

  // What it takes to start the minutes or the seconds at gap k, `width` digits of them.
  const into = (k, width, lastUnit) => {
    const {kind, marks} = gaps[k], unit = unitAt(k);
    if ((unit && unit !== lastUnit) || marks.some(m => m.t === 'dir' || m.t === 'axis')) return null;
    if (unit || kind === 'space' || kind === 'colon' || kind === 'hyphen') return [];
    if (kind === 'marks') return ['comma'];
    if (kind === 'point') return ['dots'];
    return width === 1 ? ['packed', 'oneDigit'] : ['packed'];
  };

  const add = (level, end, c) => {
    const named = unitAt(end), guess = isGuess(c.uses);
    if ((to && end !== to) || (named && named !== LEVELS[level].unit) || (guess && !(local(c.val, true) || local(c.val, false)))) return;
    out.push({fmt: LEVELS[level].fmt, end, places: 0, unfinished: false, ...c, guess});
  };

  // Decimals from digit k on, however many there are, with or without their point.
  const decimals = (level, k, so, cut) => {
    const {kind, marks} = gaps[k], {fmt, per} = LEVELS[level];
    let uses = so.uses;
    if (kind !== 'point') {
      const comma = kind === 'marks' && marks.every(m => m.t === 'sep');
      if (!runsOn(k) && kind !== 'space' && !comma) return;
      uses = [...uses, 'noPoint' + fmt, ...(runsOn(k) ? ['packed'] : comma ? ['comma'] : []), ...(cut ? ['oneDigit'] : [])];
    }
    for (let end = k + 1; end <= n; end++) {
      const more = end > k + 1 ? across(end - 1, true) : [];
      if (!more) return;
      uses = more.length ? [...uses, ...more] : uses;
      if (to && end !== to) continue;
      if (level === 0 && kind !== 'point' && end - k < 3) continue;   // nobody gives decimal degrees as rough as 32.6
      const frac = digits.slice(k, end).join('');
      add(level, end, {...so, uses, places: end - k, val: so.val + ('0.' + frac) / per, text: so.text + '.' + frac});
    }
  };

  const read = (level, from, so) => {
    const {width, per, over} = LEVELS[level];
    let inside = [];
    for (let end = from + 1; end <= Math.min(from + width, n); end++) {
      const more = end > from + 1 ? across(end - 1) : [];
      if (!more) return;
      inside = [...inside, ...more];
      const raw = digits.slice(from, end).join('');
      const cut = end - from === 1 && end < n && runsOn(end);   // one digit off a longer run
      if (cut && (level === 0 || raw === '0')) continue;        // "32" isn't 3 and 2, "08" isn't 0 and 8
      const start = level ? into(from, end - from, LEVELS[level - 1].unit) : [];
      if (!start) return;
      const short = level === 2 && end - from === 1 && !unitAt(end) ? ['shortSeconds'] : [];
      const c = {
        val: so.val + raw / per, text: level ? so.text + ' ' + raw : raw, uses: [...so.uses, ...start, ...inside, ...short],
        bad: so.bad || (over && raw >= 60 ? over : '')
      };
      // Whole degrees aren't a position, and a lone 0 at the end is the start of "oh eight".
      if (!cut) add(level, end, {...c, unfinished: level === 0 || (level === 1 && raw === '0' && end === n && !unitAt(end))});
      if (end < n) decimals(level, end, c, cut);
      if (level < 2 && !cut && end < n) read(level + 1, end, c);
    }
  };
  read(0, start, {val: 0, text: '', uses: [], bad: ''});
  return out;
}

const axisOf = m => (m ? (m.t === 'axis' ? m.v : m.v === 'N' || m.v === 'S' ? 'lat' : 'lon') : null);

// Which direction, "latitude"/"longitude" label and minus sign goes with which
// coordinate, given the gaps before, between (at digit m; 0 when there's only one)
// and after them. A direction said before the first number means they all lead.
function labels({gaps}, m) {
  const pick = t => {
    const at = i => gaps[i].marks.filter(x => x.t === t);
    const lead = at(0), mid = m ? at(m) : [], tail = at(gaps.length - 1);
    if (lead.length > 1 && !mid.length && !tail.length) return lead.slice(-2);   // "lat long 32.6 117.1"
    if (lead.length) {
      const first = lead[lead.length - 1], rest = [...mid, ...tail];
      return [first, rest.find(x => axisOf(x) !== axisOf(first)) || rest[0]];
    }
    if (mid.length) return [mid[0], mid[1] || tail[0]];
    return tail.length > 1 ? [tail[0], tail[1]] : [undefined, tail[0]];
  };
  const dir = pick('dir'), axis = pick('axis');
  return [0, 1].map(i => ({
    dir: (dir[i] || {}).v,
    axis: axisOf(axis[i]) || axisOf(dir[i]),
    minus: gaps[i ? m : 0].marks.some(x => x.t === 'minus')
  }));
}

// Two coordinates as a position: {lat, lon, notes, uses}, or {bad} when they can't both be right.
function pair(a, b, [la, lb], assumeNW) {
  if (la.axis && la.axis === lb.axis) return {bad: `Heard two ${la.axis === 'lat' ? 'latitudes' : 'longitudes'}. Check the directions.`};
  const notes = [], uses = [...a.uses, ...b.uses];
  let latFirst = la.axis ? la.axis === 'lat' : lb.axis !== 'lat';
  if (!la.axis && !lb.axis && a.val > 90 && b.val <= 90) {
    latFirst = false;
    notes.push('Longitude was said first');
    uses.push('lonFirst');
  }
  const [lat, lon, nS, eW] = latFirst ? [a.val, b.val, la, lb] : [b.val, a.val, lb, la];
  if (lat > 90) return {bad: 'Latitude has to be 90 or less.'};
  if (lon > 180) return {bad: 'Longitude has to be 180 or less.'};
  const said = eW.dir === 'E' || eW.dir === 'W' || eW.minus;
  if (!said && assumeNW) notes.push('Assumed west');
  const west = said ? eW.dir === 'W' || eW.minus : assumeNW;
  return {lat: nS.dir === 'S' || nS.minus ? -lat : lat, lon: west ? -lon : lon, notes, uses, latFirst};
}

// Every reading of the tokens: whole fixes, parts of one, and what's wrong with
// the likeliest reading that can't be right.
function readings(cs, assumeNW) {
  const n = cs.digits.length;
  const fixes = [], parts = [];
  let bad = {cost: Infinity, msg: ''};
  const reject = (msg, uses) => { if (!isGuess(uses) && price(uses) < bad.cost) bad = {msg, cost: price(uses)}; };

  const half = a => {
    if (a.bad) return reject(a.bad, a.uses);
    const [x, y] = labels(cs, 0), axis = x.axis || y.axis || (a.val > 90 ? 'lon' : 'lat');
    const isLat = axis === 'lat', here = local(a.val, isLat), cost = price(a.uses) + formatCost(a);
    if (a.val > (isLat ? 90 : 180)) return;
    if (a.guess && (!here || cost > HALF_LIMIT || a.uses.includes('splitDecimals'))) return;
    parts.push({here, cost: cost + UNFINISHED + (here ? 0 : 3), msg: a.unfinished ? `Heard ${Math.floor(a.val)} degrees. Keep going.`
      : isLat ? 'Heard the latitude. Keep going with the longitude.' : 'Heard the longitude. Now say the latitude.'});
  };

  const whole = (a, b) => {
    const runOn = ['none', 'thousands', 'point'].includes(cs.gaps[a.end].kind), guess = a.guess || b.guess || runOn;
    if (guess && !(local(a.val, true) && local(b.val, false)) && !(local(a.val, false) && local(b.val, true))) return;
    const p = a.bad || b.bad ? {bad: a.bad || b.bad} : pair(a, b, labels(cs, a.end), assumeNW);
    const uses = p.uses || [...a.uses, ...b.uses];
    if (runOn) uses.push('runOn');
    if (p.bad) return reject(p.bad, uses);
    if (a.unfinished && !b.unfinished) return reject('Only heard whole degrees for the first number. Clear the box and say it again.', uses);
    let cost = price(uses) + longCost(a) + longCost(b);
    if (b.unfinished) {
      const here = local(a.val, p.latFirst) && local(b.val, !p.latFirst);
      if (guess && !(here && cost <= GUESS_LIMIT)) return;
      parts.push({here, cost: cost + UNFINISHED + (here ? 0 : local(a.val, p.latFirst) ? 3 : FAR), msg: a.unfinished ? 'Only heard whole degrees. Say the minutes too.'
        : !here ? `Heard the ${p.latFirst ? 'latitude' : 'longitude'}. Keep going with the ${p.latFirst ? 'longitude' : 'latitude'}.`
        : `Heard the ${p.latFirst ? 'latitude' : 'longitude'} and ${Math.floor(b.val)} degrees. Keep going with the minutes.`});
      return;
    }
    const mixed = a.fmt !== b.fmt;
    cost += mixed ? MIXED : FORMATS[a.fmt].cost + Math.min(2, Math.abs(a.places - b.places)) * UNEVEN;
    const {d} = nearestLandmarks(p)[0], near = d <= FAR_NM;
    if (guess && !(near && cost <= GUESS_LIMIT)) return;
    cost += d <= REGION_NM ? Math.min(OFFSHORE, d / NM_PER_POINT) : FAR;
    fixes.push({lat: p.lat, lon: p.lon, notes: p.notes, fmt: mixed ? 'Mixed formats' : FORMATS[a.fmt].name, text: a.text + ', ' + b.text, guess, near, cost});
  };

  const second = new Map();
  for (const a of coordinates(cs, 0)) {
    if (a.end === n) { half(a); continue; }
    if (!second.has(a.end)) second.set(a.end, coordinates(cs, a.end, n));
    for (const b of second.get(a.end)) whole(a, b);
  }
  return {fixes, parts, bad: bad.msg};
}

/* ---------- choosing ---------- */

// Two numbers that shared out their digits wrongly, put right: "30 2" is 32,
// "30 239.6" is 32 39.6 ("thirty, two thirty-nine..."), "100 17" is 117, and "forty
// one seventeen" can be written 41 17 for 40 117.
// Returns null when there's nothing like that.
function refill(toks) {
  const out = [];
  let changed = false;
  for (const t of toks) {
    const last = out[out.length - 1];
    if (t.t === 'num' && last && last.t === 'num') {
      const zeros = /^[2-9]0$/.test(last.raw) && /^[1-9](\d\d)?(?!\d)/.test(t.raw) ? 1 : last.raw === '100' && /^(?!00)\d\d(?!\d)/.test(t.raw) ? 2 : 0;
      if (zeros) {
        out[out.length - 1] = num(last.raw.slice(0, -zeros) + t.raw);
        changed = true;
        continue;
      }
      if (/^[02-5]1$/.test(last.raw) && /^1[67](?!\d)/.test(t.raw)) {
        out[out.length - 1] = num(last.raw[0] === '0' ? '0' : last.raw[0] + '0');
        out.push(num('1' + t.raw));
        changed = true;
        continue;
      }
    }
    out.push(t);
  }
  return changed ? out : null;
}

const cheapest = (x, y) => x.cost - y.cost;
const same = (a, b) => Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lon - b.lon) < 1e-6;

// The best readings of some tokens: {fixes, parts, bad}, cheapest first.
function read(toks, assumeNW) {
  // "to" and "for" are 2 and 4 among single digits ("three to three for");
  // elsewhere they're read as words first, then as digits.
  const digitLike = t => t && (t.t === 'maybe' || (t.t === 'num' && /^\d(?!\d)/.test(t.raw)));
  const heard = toks.map((t, i) => (t.t === 'maybe' && (digitLike(toks[i - 1]) || digitLike(toks[i + 1])) ? num(t.raw) : t));
  const versions = [{toks: heard, cost: 0}];
  if (heard.some(t => t.t === 'maybe')) versions.push({toks: heard.map(t => (t.t === 'maybe' ? num(t.raw) : t)), cost: SLIPS.maybe});
  for (const v of [...versions]) {
    const refilled = refill(v.toks.filter(t => t.t !== 'maybe'));
    if (refilled) versions.push({toks: refilled, cost: v.cost + SLIPS.refill});
  }
  const all = versions.flatMap(v => {
    const cs = cells(v.toks), joined = spelledOut(cs);
    return [cs, ...(joined ? [joined] : [])].map(c => {
      const r = readings(c, assumeNW);
      for (const f of [...r.fixes, ...r.parts]) f.cost += v.cost;
      if (!v.cost) return r;
      return {...r, fixes: r.fixes.filter(f => f.near).map(f => ({...f, guess: true})), parts: r.parts.filter(p => p.here)};
    });
  });
  return {fixes: all.flatMap(r => r.fixes).sort(cheapest), parts: all.flatMap(r => r.parts).sort(cheapest), bad: all.map(r => r.bad).find(Boolean) || ''};
}

// The last whole fix in the text, when the text as a whole isn't one: the fix was
// said twice, dictation handed over its text twice, or the guard started again.
function lastFix(toks, assumeNW) {
  let found = null, extra = false;
  for (let i = 1; i < toks.length; i++) {
    const [[first], [last, ...rest]] = [toks.slice(0, i), toks.slice(i)].map(part => read(part, assumeNW).fixes);
    const before = first && first.near ? first : null;
    if (!last || !last.near) { extra = extra || !!before; continue; }
    const cost = last.cost + (before ? before.cost : GUESS_LIMIT);
    if (!found || cost < found.cost) found = {before, last, rest, cost};
  }
  if (!found) return {fixes: [], extra};
  const {before, last, rest} = found;
  if (!before) return {fixes: [{...last, guess: true}, ...rest]};
  const note = same(before, last) ? 'Heard twice' : 'Heard two fixes';
  return {fixes: [{...last, notes: [...last.notes, note]}, {...before, cost: last.cost}, ...rest]};
}

export function parseFix(text, assumeNW = true) {
  const toks = tokenize(text);
  const digits = toks.reduce((n, t) => n + (t.t === 'num' ? t.raw.replace(/\D/g, '').length : 0), 0);
  if (!digits) return {state: 'empty'};
  const tooMuch = {state: 'error', msg: 'Heard more than two coordinates. Clear the box and say it again.'};
  if (digits > MAX_DIGITS) return tooMuch;

  let {fixes, parts, bad} = read(toks, assumeNW);
  if (parts.length && (!fixes.length || parts[0].cost < fixes[0].cost)) return {state: 'partial', msg: parts[0].msg};
  if (!fixes.length) {
    const again = lastFix(toks, assumeNW);
    if (again.extra) return tooMuch;
    fixes = again.fixes;
  }
  if (!fixes.length) return {state: 'error', msg: bad || 'Couldn’t tell where the latitude ends. Say “north” and “west”, or “degrees”.'};

  const [r] = fixes, others = [];
  for (const f of fixes) {
    if (f.near && f.cost <= r.cost + OFFER_WITHIN && ![r, ...others].some(o => same(o, f))) others.push(f);
  }
  const strange = strangeWord(toks);
  const show = f => ({
    lat: f.lat, lon: f.lon, fmt: f.fmt, near: f.near, readAs: f.text, guess: f.guess,
    notes: [...f.notes, ...(f.guess ? ['Re-read'] : []), ...(strange ? [`Skipped “${strange}”`] : [])]
  });
  return {state: 'ok', ...show(r), others: others.map(show)};
}

// A word in the middle of a fix that Twenny doesn't know.
function strangeWord(toks) {
  const isNum = t => t.t === 'num';
  const first = toks.findIndex(isNum), last = toks.length - 1 - [...toks].reverse().findIndex(isNum);
  const t = toks.slice(first, last).find(x => x.t === 'word');
  return t ? t.v : '';
}

/* ---------- geo helpers ---------- */

const RAD = Math.PI / 180;
const middle = k => LANDMARKS.reduce((sum, l) => sum + Math.abs(l[k]), 0) / LANDMARKS.length;
const HOME = {lat: middle('lat'), lon: middle('lon')};   // no signs

// Further than this from every landmark and the fix is probably a misheard
// direction or digit, not a real call on this stretch of coast.
export const FAR_NM = 20;

export function distNm(a, b) {
  const dLat = (b.lat - a.lat) * RAD, dLon = (b.lon - a.lon) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * 3440.065 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function bearing(a, b) {
  const y = Math.sin((b.lon - a.lon) * RAD) * Math.cos(b.lat * RAD);
  const x = Math.cos(a.lat * RAD) * Math.sin(b.lat * RAD) - Math.sin(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.cos((b.lon - a.lon) * RAD);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}

const POINTS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
export const compass = deg => POINTS[Math.round(deg / 22.5) % 16];

export function fmtDist(nm) {
  if (nm < 0.5) return Math.round(nm * 2025.37 / 10) * 10 + ' yd';
  return (nm < 10 ? nm.toFixed(1) : Math.round(nm)) + ' nm';
}

export function nearestLandmarks(fix, list = LANDMARKS) {
  return list.map(l => ({...l, d: distNm(l, fix)})).sort((a, b) => a.d - b.d);
}

const pad = (v, w) => String(v).padStart(w, '0');
const hemi = (v, isLat) => (isLat ? (v < 0 ? 'S' : 'N') : (v < 0 ? 'W' : 'E'));

// Rounded in the smallest unit shown, then carried up, so 59.9999 never shows as 60.
export function toDDM(v, isLat) {
  const m = Math.round(Math.abs(v) * 60 * 1000);   // thousandths of a minute
  return `${Math.floor(m / 60000)}° ${pad((m % 60000 / 1000).toFixed(3), 6)}′ ${hemi(v, isLat)}`;
}

export function toDMS(v, isLat) {
  const s = Math.round(Math.abs(v) * 3600 * 10);   // tenths of a second
  return `${Math.floor(s / 36000)}° ${pad(Math.floor(s % 36000 / 600), 2)}′ ${pad((s % 600 / 10).toFixed(1), 4)}″ ${hemi(v, isLat)}`;
}
