// app.js: wires the one Twenny screen together. What happens between the big button
// and a fix is entry.js, following the guard is locate.js, the words are fix.js;
// this passes on taps and typing and draws what they say. New versions are pwa.js,
// which the page loads on its own, so a fault in here can still be updated away.

import {LANDMARKS} from './twenny-core.js';
import {nearest, fromYou, farWarning, formats, copyText, mapLinks, usableRecents, when} from './fix.js';
import {createEntry} from './entry.js';
import {createLocator} from './locate.js';
import {createMap} from './map.js';

const $ = id => document.getElementById(id);
const el = (tag, className, textContent = '') => Object.assign(document.createElement(tag), {className, textContent});

const store = {
  get(key, fallback) {
    try { const v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v); } catch (e) { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* private mode: keep going */ }
  }
};

const smooth = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
const heard = $('heard');
const map = createMap($('map'), LANDMARKS);
const entry = createEntry({recents: usableRecents(store.get('twenny.recent', [])), assumeNW: store.get('twenny.nw', true)});

/* ---------- drawing ---------- */

// kind: '' (no dot), 'on' (green), 'pend' (green, blinking), 'off' (red).
function setDot(dot, kind) {
  dot.hidden = !kind;
  dot.className = 'status' + (kind === 'pend' ? ' due' : kind === 'off' ? ' over' : '');
}

let pinned = '';      // the fix the map is showing
let listed = null;    // the recent fixes the list is showing

function draw({recenter = false} = {}) {
  const v = entry.view();
  $('heardCard').classList.toggle('open', v.open);
  $('doneBtn').hidden = !v.open;
  $('dock').hidden = v.open;
  $('talk').textContent = v.button;
  // Never while the box is open: dictation is still writing in it.
  if (!v.open && heard.value !== v.text) heard.value = v.text;
  setDot($('parseDot'), v.status.kind);
  $('parseStatus').classList.toggle('err', v.status.kind === 'off');
  $('parseText').textContent = v.status.text;
  drawFix(v.fix, recenter);
  if (v.recents !== listed) {
    if (listed) store.set('twenny.recent', v.recents);
    drawRecents(v.recents);
  }
}

function drawFix(fix, recenter) {
  $('fixCard').hidden = !fix;
  if (!fix) { pinned = ''; map.clearFix(); return; }
  const near = nearest(fix), warn = farWarning(fix), f = formats(fix), links = mapLinks(fix);
  $('farWarn').hidden = !warn;
  if (warn) $('farWarn').replaceChildren(el('b', '', 'Far from San Diego. '), warn);
  $('whereLm').hidden = !!warn;
  $('whereLm').textContent = near.line;
  drawYou(fix);
  $('others').hidden = !fix.others.length;
  $('othersList').replaceChildren(...fix.others.map((o, i) => row(o.readAs, nearest(o).line, 'Use this', () => { entry.choose(i); draw(); })));
  const parts = s => s.split('  ').map(t => el('span', '', t));   // latitude and longitude wrap as wholes
  $('fDDM').replaceChildren(...parts(f.ddm));
  $('fDMS').replaceChildren(...parts(f.dms));
  $('fDD').textContent = f.dd;
  $('fixPills').replaceChildren(...[fix.fmt, ...fix.notes].filter(Boolean).map((t, i) => el('span', i ? 'pill-tail' : 'pill', t)));
  $('appleBtn').href = links.apple;
  $('googleBtn').href = links.google;
  const at = fix.lat + ',' + fix.lon;
  if (at !== pinned || recenter) { pinned = at; map.showFix(fix, near, !!warn); }
}

function drawYou(fix) {
  const {me} = locator.view();
  $('whereYou').hidden = !me;
  if (me) $('whereYou').textContent = fromYou(me, fix);
}

// A tappable line: what it is, where that is, and a note on the right.
function row(title, meta, note, onTap) {
  const b = Object.assign(el('button', 'row rec'), {type: 'button'}), who = el('span', 'who');
  who.append(el('span', 'fixline', title), el('span', 'meta', meta));
  b.append(who, el('span', 'amt', note));
  b.addEventListener('click', onTap);
  return b;
}

function drawRecents(recents) {
  listed = recents;
  $('recentSec').hidden = !recents.length;
  $('recentCount').textContent = recents.length;
  $('recentList').replaceChildren(...recents.map(e => row(formats(e).ddm, farWarning(e) ? 'Far from San Diego' : nearest(e).line, when(e.t), () => {
    heard.blur();
    entry.pick(e);
    draw({recenter: true});
    ($('map').hidden ? $('fixCard') : $('map')).scrollIntoView({block: 'start', behavior: smooth()});
  })));
}

/* ---------- entering a fix ---------- */

// Voice is the dictation mic on the phone's keyboard, the same on every phone: the
// big button opens the Heard box with the keyboard up, and the guard taps the
// keyboard's mic, or types. Done sits in the Heard card, because the keyboard
// covers the bottom of the screen.
$('talk').addEventListener('click', () => {
  heard.value = entry.start();
  draw();
  $('heardCard').scrollIntoView({block: 'start'});
  heard.focus({preventScroll: true});   // inside the tap, or the keyboard stays down
  heard.setSelectionRange(heard.value.length, heard.value.length);
});

function done() {
  if (!entry.view().open) return;
  entry.done();
  draw();
  // Once the keyboard is out of the way, make sure the answer isn't under the button.
  setTimeout(() => {
    const answer = ['whereYou', 'whereLm', 'farWarn'].map($).find(line => !line.hidden);
    if (!$('fixCard').hidden && !entry.view().open) answer.scrollIntoView({block: 'nearest', behavior: smooth()});
  }, 300);
}

heard.addEventListener('focus', () => { entry.edit(); draw(); });
heard.addEventListener('input', () => { entry.input(heard.value); draw(); });
heard.addEventListener('blur', () => {
  // Switching to another app takes the cursor away for a moment; that isn't Done.
  if (document.activeElement !== heard) done();
});
heard.addEventListener('beforeinput', e => {
  if (e.inputType === 'insertLineBreak') { e.preventDefault(); heard.blur(); }   // Enter
});
$('doneBtn').addEventListener('click', () => { heard.blur(); done(); });
$('clearBtn').addEventListener('click', () => { entry.clear(); heard.blur(); draw(); });

// A tap on anything else would take the cursor out of the box before it landed, and
// that means Done: Clear would save the very fix it's there to throw away. So while
// the box is open taps leave the cursor alone, and one outside the Heard card closes
// the box after it has done its own job.
const typing = e => entry.view().open && e.target instanceof Element;
document.addEventListener('mousedown', e => { if (typing(e) && !e.target.closest('textarea, select')) e.preventDefault(); });
document.addEventListener('click', e => { if (typing(e) && !e.target.closest('#heardCard, #talk')) heard.blur(); });

$('nwBox').checked = store.get('twenny.nw', true);
$('nwBox').addEventListener('change', e => {
  store.set('twenny.nw', e.target.checked);
  entry.setAssume(e.target.checked);
  draw();
});

/* ---------- copy, recent fixes ---------- */

let toastTimer = 0;
function toast(msg) {
  $('toast').textContent = msg;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 2200);
}

$('copyBtn').addEventListener('click', async () => {
  const {fix} = entry.view();
  if (!fix) return;
  const text = copyText(fix);
  let copied = true;
  try {
    await navigator.clipboard.writeText(text);
  } catch (e) {
    const t = Object.assign(el('textarea'), {value: text});
    document.body.append(t);
    t.select();
    copied = document.execCommand('copy');
    t.remove();
  }
  toast(copied ? 'Copied ' + text : 'Couldn’t copy. Press and hold the numbers instead.');
});

function openRecents(open) {
  $('recentToggle').setAttribute('aria-expanded', String(open));
  $('recentBody').hidden = !open;
}
$('recentHead').addEventListener('click', () => {
  const open = $('recentBody').hidden;
  store.set('twenny.recentOpen', open);
  openRecents(open);
});
$('recentClear').addEventListener('click', () => {
  if (!confirm('Clear all recent fixes on this phone?')) return;
  entry.forget();
  draw();
});

/* ---------- my location ---------- */

const locator = createLocator({
  geo: navigator.geolocation,
  permission: async () => { try { return (await navigator.permissions.query({name: 'geolocation'})).state; } catch (e) { return 'unknown'; } },
  remember: on => store.set('twenny.loc', on),
  onChange: drawLocation
});

// The header's location pill: "GPS" with its dot, then what it's doing.
function drawLocation() {
  const v = locator.view(), {fix} = entry.view();
  $('locName').firstChild.textContent = v.kind ? 'GPS ' : 'Location off';
  setDot($('locDot'), v.kind);
  $('locText').hidden = !v.kind;
  $('locText').textContent = v.text;
  $('locBtn').textContent = v.on ? 'Stop' : 'Use my location';
  if (v.me) map.showMe(v.me); else map.hideMe();
  if (fix) drawYou(fix);
}
$('locBtn').addEventListener('click', () => locator.toggle());

/* ---------- theme ---------- */

function applyTheme(t) {
  const root = document.documentElement, forced = t === 'light' || t === 'dark';
  if (forced) root.dataset.theme = t; else delete root.dataset.theme;
  $('themeSel').value = forced ? t : 'auto';
  syncThemeColor();
}
function syncThemeColor() {
  document.querySelector('meta[name="theme-color"]').content = getComputedStyle(document.documentElement).getPropertyValue('--paper').trim();
}
$('themeSel').addEventListener('change', e => { store.set('twenny.theme', e.target.value); applyTheme(e.target.value); });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', syncThemeColor);

/* ---------- start ---------- */

applyTheme(store.get('twenny.theme', 'auto'));
openRecents(store.get('twenny.recentOpen', false) === true);
draw();
if (store.get('twenny.loc', false)) locator.resume();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  locator.wake();
  drawRecents(entry.view().recents);   // "2:05 PM" may be yesterday's by now
});
