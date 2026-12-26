// Saving the app on the phone and changing to a new version, in a real Chrome.
import assert from 'node:assert/strict';
import {stories, screen, recents, enter, FIX, PLACE} from './helpers/stories.js';
import {source} from './helpers/site.js';

// The version in the footer, once the app is saved on the phone (and isn't `old` any more).
const version = (phone, old = '') => phone.until('the version', old => {
  const v = document.getElementById('ver').textContent;
  return document.readyState === 'complete' && /^[0-9a-f]{10}$/.test(v) && v !== old && v;
}, old);
const comeBack = phone => phone.run(() => document.dispatchEvent(new Event('visibilitychange')));   // away and back
const offered = phone => phone.until('the update button', () => document.getElementById('updateBtn').checkVisibility());

stories('updates in a browser', story => {
  story('opens with no signal, and changes only on the tap', async (phone, site) => {
    const one = await version(phone);
    await enter(phone, FIX);
    site.offline = true;
    await phone.open(site.url + '?no-signal');
    await enter(phone, '32 40.2 117 10.9');
    assert.deepEqual([await version(phone), (await screen(phone)).place], [one, '0.7 nm SSW of Hotel del Coronado']);
    site.offline = false;
    site.deploy({'data/landmarks.js': (await source('data/landmarks.js')).replaceAll('Imperial Beach Pier', 'IB Pier')});
    await comeBack(phone);
    await offered(phone);
    await enter(phone, FIX);
    assert.equal((await screen(phone)).place, PLACE, 'still the old one');
    await phone.tap('#updateBtn');
    await version(phone, one);
    assert.deepEqual([(await screen(phone)).update, (await recents(phone)).length], [null, 3]);
    await enter(phone, FIX);
    assert.equal((await screen(phone)).place, '820 yd SW of IB Pier');
  });

  story('a new sw.js waits for the tap too', async (phone, site) => {
    const one = await version(phone);
    site.deploy({'sw.js': await source('sw.js') + '\n// newer\n'});
    await comeBack(phone);
    await offered(phone);
    assert.equal(await version(phone), one);
    await phone.tap('#updateBtn');
    await version(phone, one);
    assert.equal((await screen(phone)).update, null);
  });

  story('a version that doesn’t even start can be updated away', async (phone, site) => {
    const broken = await version(phone);
    assert.match(phone.problems.splice(0).join(), /SyntaxError/);
    site.deploy();
    await comeBack(phone);
    await offered(phone);
    await phone.tap('#updateBtn');
    await version(phone, broken);
    await enter(phone, FIX);
    assert.equal((await screen(phone)).place, PLACE);
  }, {'src/app.js': 'const a = 1; const a = 2;'});
});
