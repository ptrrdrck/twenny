// fix.js: the words and links Twenny shows for a fix, and the list of recent ones.
// Pure functions (no page), tested in test/fix.test.js.

import {LANDMARKS, FAR_NM, distNm, bearing, compass, fmtDist, nearestLandmarks, toDDM, toDMS} from './twenny-core.js';

// "640 yd WSW of Imperial Beach Pier"
export function relTo(from, fix, name) {
  const d = fmtDist(distNm(from, fix));
  return d === '0 yd' ? 'At ' + name : `${d} ${compass(bearing(from, fix))} of ${name}`;
}

// The nearest landmark, how far it is (d, nm) and the line that says so.
export function nearest(fix, list = LANDMARKS) {
  const [l] = nearestLandmarks(fix, list);
  return l ? {...l, line: relTo(l, fix, l.name)} : null;
}

export const fromYou = (me, fix) => relTo(me, fix, 'you');

// null when the fix is plausibly local, otherwise a warning that says which
// direction to check when flipping it would bring the fix home.
export function farWarning(fix, list = LANDMARKS) {
  const closest = p => nearestLandmarks(p, list)[0].d;
  const nm = closest(fix);
  if (nm <= FAR_NM) return null;
  const flips = [
    [{lat: -fix.lat, lon: fix.lon}, 'It came out south. Did they say north?'],
    [{lat: fix.lat, lon: -fix.lon}, 'It came out east. Did they say west?'],
    [{lat: -fix.lat, lon: -fix.lon}, 'It came out south and east. Did they say north and west?']
  ];
  const flip = flips.find(([p]) => closest(p) <= FAR_NM);
  return `${Math.round(nm).toLocaleString('en-US')} nm from the nearest landmark. ${flip ? flip[1] : 'Check the numbers.'}`;
}

// The three formats; two spaces between latitude and longitude.
export function formats(fix) {
  return {
    ddm: toDDM(fix.lat, true) + '  ' + toDDM(fix.lon, false),
    dms: toDMS(fix.lat, true) + '  ' + toDMS(fix.lon, false),
    dd: fix.lat.toFixed(5) + ', ' + fix.lon.toFixed(5)
  };
}

export function copyText(fix) {
  const f = formats(fix);
  return `${f.ddm.replace('  ', ' ')} (${f.dd})`;
}

export function mapLinks(fix) {
  const ll = fix.lat.toFixed(6) + ',' + fix.lon.toFixed(6);
  return {
    apple: `https://maps.apple.com/?ll=${ll}&q=${encodeURIComponent('Twenny fix')}`,
    google: `https://www.google.com/maps/search/?api=1&query=${ll}`
  };
}

/* ---------- recent fixes: {lat, lon, fmt, notes, text, t}, newest first ---------- */

// The same fix again takes the last one's place instead of adding a row.
export function addRecent(list, entry, max = 25) {
  const key = e => e.lat.toFixed(5) + ',' + e.lon.toFixed(5);
  const again = list[0] && key(list[0]) === key(entry);
  return [entry, ...(again ? list.slice(1) : list)].slice(0, max);
}

// What was saved on the phone, less anything that isn't a fix.
export const usableRecents = list => (Array.isArray(list) ? list : [])
  .filter(e => e && Number.isFinite(e.lat) && Number.isFinite(e.lon) && Number.isFinite(e.t));

// "2:05 PM" today, "Oct 3 2:05 PM" before that.
export function when(t, now = Date.now()) {
  const d = new Date(t), time = d.toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'});
  return d.toDateString() === new Date(now).toDateString() ? time : d.toLocaleDateString([], {month: 'short', day: 'numeric'}) + ' ' + time;
}
