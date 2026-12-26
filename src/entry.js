// entry.js: everything between tapping "Say or type a fix" and a fix on the map,
// without the page. app.js passes on what happens to the Heard box and draws what
// view() says, so every step can be tested (test/entry.test.js). It keeps to these:
//
//  - The text is never changed while the box is open. Dictation is still writing in
//    it, and text changed under dictation comes back doubled.
//  - Only a whole fix goes in Recent fixes, once, when the guard is done. Half a fix
//    is kept so the rest can be added.
//  - Dictation can hand over its last words after the box has closed. They, a
//    correction, or a pick from "Could also be" update the fix that was just saved.

import {parseFix, FAR_NM} from './twenny-core.js';
import {nearest, addRecent, when} from './fix.js';

const EMPTY = {state: 'empty'};

// Is b the same fix as a with something put right, not a new one typed over it?
export function isCorrection(a, b) {
  const [x, y] = [a, b].map(s => s.trim().toLowerCase()), short = Math.min(x.length, y.length);
  let head = 0, tail = 0;
  while (head < short && x[head] === y[head]) head++;
  while (tail < short - head && x[x.length - 1 - tail] === y[y.length - 1 - tail]) tail++;
  return head + tail >= Math.max(x.length, y.length) / 2;
}

export function createEntry({recents = [], assumeNW = true, now = Date.now} = {}) {
  let open = false;       // the guard is saying or typing it
  let late = false;       // the box just closed: dictation may still hand over a few words
  let text = '';          // what's in the box
  let reading = EMPTY;    // what it says (parseFix), or the recent fix being shown
  let picked = null;      // that recent fix, when that's where the reading came from
  let saved = null;       // {t, text}: this text's own place in Recent fixes

  const read = () => {
    reading = parseFix(text, assumeNW);
    picked = null;
  };

  const save = () => {
    if (reading.state !== 'ok' || picked) return;
    const {lat, lon, fmt, notes} = reading;
    const mine = saved && recents.some(e => e.t === saved.t);
    if (mine) recents = recents.map(e => (e.t === saved.t ? {lat, lon, fmt, notes, text: text.trim(), t: e.t} : e));
    else recents = addRecent(recents, {lat, lon, fmt, notes, text: text.trim(), t: now()});
    saved = {t: mine ? saved.t : recents[0].t, text};
  };

  // What the big button does next: add to half a fix, or start a new one.
  const half = () => !open && !picked && reading.state === 'partial';

  function status() {
    const whole = reading.state === 'ok';
    if (reading.state === 'empty') return ['', 'Waiting for a fix'];
    if (open) {
      if (reading.state === 'partial') return ['pend', reading.msg];
      // Mid-sentence a fix can be anywhere on earth, so only one near San Diego counts yet.
      if (whole && reading.near) return ['on', reading.guess ? `Read as ${reading.readAs}` : nearest(reading).line];
      return ['pend', 'Keep going. Tap Done when the whole fix is in.'];
    }
    if (picked) return ['on', 'From recent fixes, ' + when(picked.t, now())];
    if (!whole) return [reading.state === 'partial' ? 'pend' : 'off', reading.msg];
    if (!reading.near) return ['off', 'Far from San Diego. Check the fix.'];
    if (reading.chosen) return ['on', `Read as ${reading.readAs}`];
    if (reading.guess) return ['on', `Read as ${reading.readAs}. Check it.`];
    if (reading.others.length) return ['on', 'Could be read more than one way. Check the fix.'];
    return ['on', 'Fix: ' + reading.fmt.toLowerCase()];
  }

  return {
    // The big button. Returns the text to put in the box before it opens.
    start() {
      if (open) return text;
      const more = half();
      text = more ? text.trimEnd() + ' ' : '';
      if (!more) saved = null;
      open = true;
      late = false;
      read();
      return text;
    },
    // The box was tapped: change what's in it.
    edit() {
      open = true;
      late = false;
    },
    // The text in the box changed. False when it isn't wanted (dictation's last
    // words, after Clear or a pick): the page puts back view().text.
    input(value) {
      if (!open && !late) return false;
      if (value === text) return true;
      text = value;
      read();
      if (!open) save();
      return true;
    },
    // Done, Enter, or a tap elsewhere.
    done() {
      if (!open) return;
      open = false;
      late = true;
      // A new fix typed over the last one gets its own place in Recent fixes.
      if (saved && reading.state === 'ok' && !isCorrection(saved.text, text)) saved = null;
      save();
    },
    clear() {
      open = late = false;
      text = '';
      saved = null;
      read();
    },
    // One of the recent fixes. It's shown as saved, whatever its text would read as now.
    pick(e) {
      open = late = false;
      text = e.text || '';
      saved = null;
      picked = e;
      reading = {state: 'ok', lat: e.lat, lon: e.lon, fmt: e.fmt || '', notes: e.notes || [], near: nearest(e).d <= FAR_NM, others: []};
    },
    // One of the "Could also be" readings. The one it replaces stays on offer.
    choose(i) {
      const {others, state, chosen, ...was} = reading;
      if (!others || !others[i]) return;
      reading = {state, ...others[i], others: others.map((o, k) => (k === i ? was : o)), chosen: true};
      if (!open) save();
    },
    setAssume(on) {
      assumeNW = on;
      if (picked) return;
      read();
      if (!open) save();
    },
    forget() {
      recents = [];
      saved = null;
    },
    view() {
      const [kind, line] = status();
      return {
        open, text, recents,
        fix: reading.state === 'ok' && (reading.near || !open) ? reading : null,
        status: {kind, text: line},
        button: half() ? 'Say or type the rest' : 'Say or type a fix'
      };
    }
  };
}
