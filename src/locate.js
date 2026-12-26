// locate.js: "Use my location", without the page. One tap asks the phone; its own
// "use your current location" prompt does the asking, so Twenny explains nothing
// first. Once allowed it follows the guard until they tap Stop, across refreshes
// too (app.js remembers it). Tested with a pretend GPS in test/locate.test.js.

const GEO = {enableHighAccuracy: true, maximumAge: 10000, timeout: 30000};
const DENIED = 1, UNAVAILABLE = 2;
const STALE_MS = 60000;   // back from the background with a position older than this: look again

// geo: navigator.geolocation, or undefined. permission(): 'granted' | 'prompt' |
// 'denied' | 'unknown'. remember(on): keep it on (or off) for next time.
// onChange(): view() has something new.
export function createLocator({geo, permission = async () => 'unknown', remember = () => {}, onChange = () => {}, now = Date.now}) {
  let watch = null;        // following the guard
  let asking = false;      // waiting on the first position, and maybe on the phone's prompt
  let me = null;           // {lat, lon, acc (metres), at}
  let kind = '', text = '';
  let turn = 0;            // goes up on every start and stop: answers from an earlier one are ignored

  const say = (k, t) => { kind = k; text = t; onChange(); };
  const mine = f => { const t = turn; return x => { if (t === turn) f(x); }; };

  const got = p => {
    if (!me) remember(true);
    me = {lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, at: now()};
    say('on', `±${Math.round(me.acc * 1.0936)} yd`);
  };
  const trouble = err => {
    if (err.code === DENIED) { end(); say('off', 'Blocked'); }
    else if (!me) say(...(err.code === UNAVAILABLE ? ['off', 'No position'] : ['pend', 'Still looking…']));
  };
  const follow = () => { watch = geo.watchPosition(mine(got), mine(trouble), GEO); };
  const end = () => {
    turn++;
    if (watch !== null) geo.clearWatch(watch);
    watch = me = null;
    asking = false;
    remember(false);
  };

  const start = () => {
    if (!geo) return say('off', 'Not available');
    turn++;
    asking = true;
    // A one-off request comes first: it's what makes the phone show its prompt.
    geo.getCurrentPosition(
      mine(p => { asking = false; follow(); got(p); }),
      mine(err => { asking = false; if (err.code !== DENIED) follow(); trouble(err); }),
      GEO);
    if (asking) say('pend', 'Finding you…');
    permission().then(mine(state => { if (state === 'prompt' && asking) say('pend', 'Allow location when asked'); }));
  };
  const stop = () => { end(); say('', ''); };
  const on = () => asking || watch !== null;

  return {
    toggle: () => (on() ? stop() : start()),
    // It was on last time. If the phone still remembers the Allow this is silent; if
    // not, its prompt shows. After a refusal nothing is asked.
    resume: async () => { if (await permission() !== 'denied' && !on()) start(); },
    // The app is back in front: phones stop sending positions to a hidden page, and
    // the last one may be from another beach.
    wake() {
      if (watch === null) return;
      geo.clearWatch(watch);
      follow();
      if (me && now() - me.at > STALE_MS) { me = null; say('pend', 'Finding you…'); }
    },
    view: () => ({on: on(), me, kind, text})
  };
}
