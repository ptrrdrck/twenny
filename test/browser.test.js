// The app in a real Chrome, tapped and typed at the way a guard would. Everything
// here has gone wrong once, or would have with every other test passing.
import assert from 'node:assert/strict';
import {stories, screen, recents, enter, FIX, PLACE} from './helpers/stories.js';

stories('the app in a browser', story => {
  story('say a fix, tap Done', async phone => {
    let s = await screen(phone);
    assert.deepEqual([s.heard, s.button, s.done, s.place, s.pin], ['Waiting for a fix', 'Say or type a fix', null, null, 0]);
    await phone.tap('#talk');
    s = await screen(phone);
    assert.deepEqual([s.typing, s.button, s.done], [true, null, 'Done'], 'the box opens, with Done next to it');
    await phone.say(FIX);
    s = await screen(phone);
    assert.deepEqual([s.heard, s.place, s.pin], [PLACE, PLACE, 1], 'the answer is there before Done');
    assert.deepEqual(await recents(phone), []);
    await phone.tap('#doneBtn');
    s = await screen(phone);
    assert.deepEqual([s.typing, s.button, s.done, s.place, s.box, s.count], [false, 'Say or type a fix', null, PLACE, FIX, '1']);
    assert.deepEqual(await recents(phone), [FIX]);
    await enter(phone, '32 40.2 117 10.9');
    assert.deepEqual(await recents(phone), ['32 40.2 117 10.9', FIX]);
  });

  // The keyboard covers the bottom of the screen, about 300 px of a small iPhone's 667.
  story('on a small phone, Done is above the keyboard and the answer above the button', async phone => {
    await phone.cdp('Emulation.setDeviceMetricsOverride', {width: 375, height: 667, deviceScaleFactor: 1, mobile: true});
    const edges = id => phone.run(id => { const r = document.getElementById(id).getBoundingClientRect(); return [r.top, r.bottom]; }, id);
    await phone.tap('#talk');
    assert.ok((await edges('heard'))[0] > 0);
    assert.ok((await edges('doneBtn'))[1] < 340);
    await phone.tap('#clearBtn');
    await phone.run(() => scrollTo(0, 0));
    await phone.tap('#heard');   // straight into the box, with the page where it was
    await phone.say('32 40.0 north 117 20.0 west');
    await phone.tap('#doneBtn');
    await phone.until('the answer', () => document.getElementById('whereLm').getBoundingClientRect().bottom <= document.getElementById('dock').getBoundingClientRect().top);
    await phone.tap('#recentHead');
    await phone.tap('#recentList button');
    assert.ok((await edges('map'))[0] >= 0);
    assert.ok((await edges('whereLm'))[1] <= (await edges('dock'))[0], 'a recent fix: map and answer both in view');
  });

  story('Enter is Done too', async phone => {
    await phone.tap('#talk');
    await phone.say(FIX);
    await phone.enter();
    const s = await screen(phone);
    assert.deepEqual([s.typing, s.box, s.place], [false, FIX, PLACE]);
  });

  story('switching to another app and back leaves the box open', async phone => {
    await phone.tap('#talk');
    await phone.say('32 34.5');
    await phone.run(() => document.getElementById('heard').dispatchEvent(new FocusEvent('blur')));   // still the active element
    await phone.say(' 117 8.4');
    const s = await screen(phone);
    assert.deepEqual([s.done, s.box, s.place], ['Done', '32 34.5 117 8.4', PLACE]);
  });

  story('half a fix, then the rest', async phone => {
    await enter(phone, '32 40.5');
    let s = await screen(phone);
    assert.deepEqual([s.button, s.place, s.far, s.pin], ['Say or type the rest', null, null, 0]);
    assert.deepEqual(await recents(phone), []);
    await enter(phone, '117 8.4');
    s = await screen(phone);
    assert.deepEqual([s.box, s.place], ['32 40.5 117 8.4', '2.0 nm E of Hotel del Coronado']);
    assert.deepEqual(await recents(phone), ['32 40.5 117 8.4']);
  });

  story('Clear throws the text out, whether or not the box is open', async phone => {
    await phone.tap('#talk');
    await phone.say('32 34.5 118 8.4');
    await phone.tap('#clearBtn');
    let s = await screen(phone);
    assert.deepEqual([s.typing, s.box, s.heard, s.button, s.pin], [false, '', 'Waiting for a fix', 'Say or type a fix', 0]);
    assert.deepEqual(await recents(phone), []);
    await enter(phone, FIX);
    await phone.tap('#clearBtn');
    s = await screen(phone);
    assert.deepEqual([s.box, s.place, s.pin], ['', null, 0]);
    assert.deepEqual(await recents(phone), [FIX], 'but what was done stays in Recent fixes');
  });

  story('a tap elsewhere is Done, and still does its own job', async phone => {
    await enter(phone, FIX);
    await phone.tap('#recentHead');
    await phone.tap('#talk');
    await phone.say('32 40.2 117 10.9');
    await phone.tap('h1');
    let s = await screen(phone);
    assert.deepEqual([s.typing, s.done, s.count], [false, null, '2']);
    await phone.tap('#talk');
    await phone.say('32.7, -117.26');
    await phone.tap('#recentList button:last-child');
    s = await screen(phone);
    assert.deepEqual([s.typing, s.box, s.place, s.count], [false, FIX, PLACE, '3']);
    await phone.tap('#talk');
    await phone.tap('#nwBox');
    s = await screen(phone);
    assert.deepEqual([s.typing, s.done], [true, 'Done'], 'the checkbox in the card leaves the box open');
    await phone.say('32 34.5 117 8.4');
    await phone.tap('#doneBtn');
    s = await screen(phone);
    assert.match(s.far, /^Far from San Diego\. .*Did they say west\?$/);
  });

  story('a correction in the box updates the fix', async phone => {
    await enter(phone, '32 34.5 118 8.4');
    await phone.tap('#heard');
    await phone.run(() => document.getElementById('heard').setSelectionRange(8, 11));
    await phone.say('117');
    await phone.tap('#doneBtn');
    assert.equal((await screen(phone)).place, PLACE);
    assert.deepEqual(await recents(phone), ['32 34.5 117 8.4']);
  });

  story('“Could also be” swaps the reading', async phone => {
    await enter(phone, '32 40 52 117 10 44');
    let s = await screen(phone);
    assert.match(s.heard, /more than one way/);
    assert.match(s.others, /^32 40\.52, 117 10\.44/);
    const first = s.place;
    await phone.tap('#othersList button');
    s = await screen(phone);
    assert.equal(s.heard, 'Read as 32 40.52, 117 10.44');
    assert.notEqual(s.place, first);
    assert.match(s.others, /^32 40 52, 117 10 44/);
    assert.equal(s.count, '1');
  });

  story('recent fixes survive a refresh, and Clear clears them', async (phone, site) => {
    await enter(phone, FIX);
    await enter(phone, '32 40.2 117 10.9');
    await phone.open(site.url + '?again');
    await phone.tap('#recentHead');
    let s = await screen(phone);
    assert.deepEqual([s.count, s.box, s.place], ['2', '', null]);
    assert.match(s.recents, /820 yd SW of Imperial Beach Pier/);
    await phone.tap('#recentClear');
    s = await screen(phone);
    assert.equal(phone.asked, 'Clear all recent fixes on this phone?');
    assert.deepEqual([s.count, await recents(phone)], [null, []]);
  });

  story('copy, and links to other maps', async phone => {
    await phone.grant(['clipboardReadWrite', 'clipboardSanitizedWrite']);
    await enter(phone, FIX);
    await phone.tap('#copyBtn');
    const text = '32° 34.500′ N 117° 08.400′ W (32.57500, -117.14000)';
    assert.equal(await phone.until('the copy', () => !document.getElementById('toast').hidden && document.getElementById('toast').textContent), 'Copied ' + text);
    assert.equal(await phone.run(() => navigator.clipboard.readText()), text);
    await phone.run(() => { navigator.clipboard.writeText = async () => { throw new Error('no'); }; document.execCommand = () => false; });
    await phone.tap('#copyBtn');
    assert.match(await phone.until('the bad news', () => /^Couldn/.test(document.getElementById('toast').textContent) && document.getElementById('toast').textContent), /Press and hold/);
    assert.match(await phone.run(() => document.getElementById('appleBtn').href), /ll=32\.575000,-117\.140000/);
    assert.match(await phone.run(() => document.getElementById('googleBtn').href), /query=32\.575000,-117\.140000/);
  });

  story('my location: on with a tap, still on after a refresh, off with a tap', async (phone, site) => {
    await phone.grant(['geolocation']);
    await phone.cdp('Emulation.setGeolocationOverride', {latitude: 32.5794, longitude: -117.1339, accuracy: 9});
    await phone.tap('#locBtn');
    await phone.until('a position', () => document.getElementById('locText').textContent === '±10 yd');
    await enter(phone, FIX);
    let s = await screen(phone);
    assert.deepEqual([s.gps, s.gpsButton, s.you], ['GPS ±10 yd', 'Stop', '820 yd SW of you']);
    await phone.open(site.url + '?again');
    await phone.until('the position again', () => document.getElementById('locText').textContent === '±10 yd');
    await phone.tap('#locBtn');
    s = await screen(phone);
    assert.deepEqual([s.gps, s.gpsButton], ['Location off', 'Use my location']);
    await phone.open(site.url + '?later');
    assert.equal((await screen(phone)).gps, 'Location off');
  });

  story('the chosen theme is there from the first moment', async (phone, site) => {
    await phone.run(() => { const s = document.getElementById('themeSel'); s.value = 'dark'; s.dispatchEvent(new Event('change')); });
    const look = () => phone.run(() => [document.documentElement.dataset.theme, document.querySelector('meta[name=theme-color]').content, getComputedStyle(document.body).backgroundColor]);
    assert.deepEqual(await look(), ['dark', '#0E1A20', 'rgb(14, 26, 32)']);
    await phone.open(site.url + '?again');
    assert.deepEqual(await look(), ['dark', '#0E1A20', 'rgb(14, 26, 32)']);
  });

  story('without the map library, everything but the map works', async phone => {
    await enter(phone, FIX);
    const s = await screen(phone);
    assert.deepEqual([s.place, s.pin, await phone.run(() => document.getElementById('map').checkVisibility())], [PLACE, 0, false]);
  }, {'vendor/leaflet/leaflet.js': ''});
});
