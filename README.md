# Twenny

"Check Twenny." Say a GPS fix (any format, digits or words) and see it on the map,
with distance and bearing from the nearest landmark and from you.

## Using it
- Open the GitHub Pages link on your phone, then Share → **Add to Home Screen**.
- Tap **Say or type a fix**. The keyboard opens: tap its mic and read the fix out
  ("32 34.5 north, 117 8.4 west", "thirty two thirty seven point two, one seventeen oh nine
  point one", "32 39 613 117 08 168"), or type it. Then tap **Done**.
- Twenny reads the numbers however the phone writes them down, run together or split up. If it
  had to work something out, it says how ("Read as 32 39.613, 117 08.168. Check it."). If there's
  another sensible way to read it, that's under **Could also be**, one tap away.
- Stopped after the latitude? Tap **Say or type the rest** and it's added on.
- Got a number wrong? Tap the box and fix it. The entry in Recent fixes changes with it.
- **Assume N & W** (on by default) treats a fix with no directions as north/west.
- Works offline except the map tiles. After a deploy you'll see
  "New version, tap to refresh".

## Fixing landmark positions
Edit `data/landmarks.js` (decimal degrees, west is negative) and push.
`npm test` checks every landmark is near San Diego.

## Development
The repo is the site: no build step. `npm test` runs the tests; to try it locally,
serve the repo root (`python3 -m http.server`) and open http://localhost:8000.
GitHub Pages serves `master` (Settings → Pages → Deploy from a branch → `master`, `/ (root)`),
so merging to master is deploying. Phones notice the change and offer the update.
If you add a file the page loads, list it in `ASSETS` in `sw.js` (the tests check).
