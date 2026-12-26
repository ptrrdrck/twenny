// What the browser tests share: one Chrome per file, and for every story a phone and
// a site of its own. A story fails on any error in the page's console.
import {describe, it, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {CHROME, launch} from './chrome.js';
import {serveSite} from './site.js';

if (!CHROME && process.env.CI) throw new Error('No Chrome found: CI has to run these.');

export function stories(name, tell) {
  describe(name, {skip: CHROME ? false : 'no Chrome here', concurrency: 5}, () => {
    let chrome;
    before(async () => { chrome = await launch(); });
    after(() => chrome && chrome.close());
    // files: {name: text} that the first deploy has in place of the repo's own.
    tell((title, play, files) => it(title, async () => {
      const site = await serveSite(), phone = await chrome.newPhone();
      try {
        site.deploy(files);
        await phone.open(site.url);
        await play(phone, site);
        assert.deepEqual(phone.problems, []);
      } finally {
        await phone.close();
        site.close();
      }
    }));
  });
}

// What the guard sees: the text of each line, or null when it isn't showing.
const LINES = {
  heard: 'parseText', button: 'talk', done: 'doneBtn', place: 'whereLm', far: 'farWarn', you: 'whereYou', others: 'othersList',
  recents: 'recentList', count: 'recentCount', gps: 'locPills', gpsButton: 'locBtn', toast: 'toast', update: 'updateBtn', version: 'ver'
};
export const screen = phone => phone.run(lines => {
  const shown = {box: document.getElementById('heard').value, typing: document.activeElement.id === 'heard', pin: document.querySelectorAll('.pin').length};
  for (const [name, id] of Object.entries(lines)) {
    const el = document.getElementById(id);
    shown[name] = el.checkVisibility() ? el.textContent : null;
  }
  return shown;
}, LINES);
export const recents = phone => phone.run(() => JSON.parse(localStorage.getItem('twenny.recent') || '[]').map(e => e.text));

export const FIX = '32 34.5 north 117 8.4 west', PLACE = '820 yd SW of Imperial Beach Pier';
export async function enter(phone, text) {
  await phone.tap('#talk');
  await phone.say(text);
  await phone.tap('#doneBtn');
  await phone.run(() => new Promise(r => setTimeout(r, 310)));   // the page scrolls to the answer once the keyboard is gone
}
