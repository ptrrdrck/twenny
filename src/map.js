// map.js: the Leaflet map with OSM tiles, the landmarks, the fix pin and "me".
// Leaflet is a classic script (vendor/leaflet) read from window.L. If it didn't
// load there's no map, and everything else still works. Colors come from the CSS
// classes below, so the light and dark tokens apply.

const HOME = [32.64, -117.18], HOME_ZOOM = 11;
const FAR_ZOOM = 5;                       // a fix that looks wrong: enough to see how wrong
const NEAR_ZOOM = [9, 16];                // a local one: as close as still shows the nearest landmark

const PIN_SVG = '<svg width="34" height="46" viewBox="0 0 34 46" aria-hidden="true">' +
  '<path class="pin-body" d="M17 1C8.2 1 1 8 1 16.7 1 28 17 45 17 45s16-17 16-28.3C33 8 25.8 1 17 1z"/>' +
  '<circle class="pin-eye" cx="17" cy="16.5" r="5.5"/></svg>';

const NO_MAP = {showFix() {}, clearFix() {}, showMe() {}, hideMe() {}};

export function createMap(el, landmarks) {
  const L = window.L;
  if (!L) { el.hidden = true; return NO_MAP; }

  const animate = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const map = L.map(el, {zoomAnimation: animate, fadeAnimation: animate, markerZoomAnimation: animate}).setView(HOME, HOME_ZOOM);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'
  }).addTo(map);
  map.attributionControl.setPrefix(false);
  for (const l of landmarks) L.circleMarker([l.lat, l.lon], {radius: 5, className: 'lm-dot'}).bindTooltip(l.name).addTo(map);
  new ResizeObserver(() => map.invalidateSize()).observe(el);

  const pinIcon = L.divIcon({className: 'pin', html: PIN_SVG, iconSize: [34, 46], iconAnchor: [17, 45]});
  const fixed = L.layerGroup().addTo(map), mine = L.layerGroup().addTo(map);

  return {
    // near: the nearest landmark ({lat, lon}); far: the fix looks wrong.
    showFix(fix, near, far) {
      const at = [fix.lat, fix.lon];
      let zoom = FAR_ZOOM;
      fixed.clearLayers();
      if (!far) {
        L.polyline([[near.lat, near.lon], at], {className: 'lm-line', interactive: false}).addTo(fixed);
        // The landmark and its mirror image: a box that has the fix in the middle.
        const box = L.latLngBounds([near.lat, near.lon], [2 * fix.lat - near.lat, 2 * fix.lon - near.lon]);
        zoom = Math.max(NEAR_ZOOM[0], Math.min(NEAR_ZOOM[1], map.getBoundsZoom(box, false, L.point(48, 48))));
      }
      L.marker(at, {icon: pinIcon, keyboard: false, interactive: false, zIndexOffset: 1000}).addTo(fixed);
      map.setView(at, zoom, {animate});
    },
    clearFix: () => { fixed.clearLayers(); },
    showMe(me) {
      const at = [me.lat, me.lon];
      mine.clearLayers();
      L.circle(at, {radius: me.acc, className: 'me-acc', interactive: false}).addTo(mine);
      L.circleMarker(at, {radius: 8, className: 'me-dot', interactive: false}).addTo(mine);
    },
    hideMe: () => { mine.clearLayers(); }
  };
}
