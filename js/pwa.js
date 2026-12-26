// pwa.js: keeps the app on the phone (sw.js) and offers new versions. The page loads
// this on its own, not through app.js, so a version with a fault in it can still be
// replaced. Nothing changes under the guard's feet: a new version waits until they
// tap "New version, tap to refresh".

const sw = navigator.serviceWorker;
const button = document.getElementById('updateBtn');
const CHECK_EVERY = 30 * 60 * 1000;   // a home-screen app can stay open for days
const GIVE_UP = 8000;

const tell = msg => { if (sw.controller) sw.controller.postMessage(msg); };
const offer = () => { button.hidden = false; };
let reloading = false;
const reload = () => { if (!reloading) { reloading = true; location.reload(); } };

async function start() {
  sw.addEventListener('message', e => {
    if (e.data === 'update-ready') offer();
    else if (e.data === 'applied') reload();
    else if (e.data && e.data.version) document.getElementById('ver').textContent = e.data.version;
  });
  // On the first visit the worker takes over once it has saved the app.
  sw.addEventListener('controllerchange', () => tell('version'));
  tell('version');

  const reg = await sw.register('sw.js');
  button.addEventListener('click', () => {
    button.textContent = 'Refreshing…';
    setTimeout(reload, GIVE_UP);   // a tap always does something
    if (reg.waiting) {
      // A new sw.js: let it take over, then reload into it.
      sw.addEventListener('controllerchange', reload);
      reg.waiting.postMessage('skipWaiting');
    } else tell('apply');          // answered with 'applied'
  });

  // A waiting worker is only news if there was a working version before it.
  const waiting = () => { if (reg.waiting && reg.active) offer(); };
  waiting();
  reg.addEventListener('updatefound', () => {
    const worker = reg.installing;
    if (worker) worker.addEventListener('statechange', () => { if (worker.state === 'installed') waiting(); });
  });

  const check = () => { reg.update().catch(() => {}); tell('check'); };
  check();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  setInterval(check, CHECK_EVERY);
}

if (sw) start().catch(err => console.warn('Twenny won’t work offline here:', err));
