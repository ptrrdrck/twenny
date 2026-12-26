# Twenny

Phone PWA for San Diego ocean lifeguards: say or type a GPS fix in any format,
see it on a map with the nearest landmark. Plain HTML/CSS/ES modules, no framework,
no build step, no npm dependencies. The repo root is the site.

## Read first
- **STYLE.md** is the design system (Nado Waves family). Use its fonts, tokens and
  components as written. All tokens live in `css/theme.css`; `css/app.css` only uses them.
  `--pin` is for the fix pin and the Done button only.
- **Parser tests**: `test/parser.test.js`. The `CASES` table is the known-good list from
  the prototype. Any change to `src/twenny-core.js` must keep `npm test` green; add a case
  for every new way of saying a fix.

## Layout
- `src/twenny-core.js`: the reader (text in, fix out) + geo helpers; behavior is locked by tests.
  It tries every way of cutting the digits into two coordinates and charges each reading for
  what it has to assume. To teach it something new, add or price a habit or a slip; there is
  one reader, so don't add a second pass beside it
- `src/entry.js`: every step from the big button to a saved fix, without the page; tested
- `src/locate.js`: "Use my location", without the page; tested
- `src/fix.js`: pure display logic (landmark line, far warning, formats, links, recents); tested
- `src/app.js`: passes taps and text to those and draws what they say; `src/map.js` is Leaflet
- `src/pwa.js`: the update prompt. The page loads it separately from `app.js`, so a version
  with a broken `app.js` can still be updated. (If `pwa.js` itself ever goes out broken, change
  `sw.js` in the fix too: browsers check that file on their own)
- `data/landmarks.js`: landmark positions, approximate; the user edits these by hand
- `sw.js`: service worker. Keeps each version of ASSETS in a cache of its own; detects new
  versions by re-downloading the files, then waits for the "tap to refresh" prompt
- `vendor/leaflet`, `fonts/`: self-hosted so the app works offline
- `test/helpers/`: pretend dictation, a pretend phone for `sw.js`, and a driver for real Chrome
- The first build's scripts were in `js/`. Don't bring that folder back: a phone still on that
  build could end up running half of each

## Commands
- `npm test`: all tests (node --test). `browser` and `update` run the app in Chrome, with
  nothing to install: set `CHROME` to its path if it isn't found. Without one they're skipped,
  except in CI, where they have to run
- To try it locally, serve the repo root over http (e.g. `python3 -m http.server`)

## Rules
- A new file the page loads must be added to `ASSETS` in `sw.js`;
  `test/offline.test.js` fails if it's missing.
- Never `skipWaiting()` on install: new versions wait for the "tap to refresh" prompt.
- `sw.js` deletes only caches named `twenny-...`: every ptrrdrck.github.io site shares them.
- GitHub's servers keep each file for 10 minutes, so just after a deploy they can hand out old
  and new files together, and `?x=1` doesn't get around it. All files of one deploy have the
  same Last-Modified date; `sw.js` uses it to refuse a mix, or a deploy older than its own.
- Voice is the phone keyboard's dictation mic, the same on every phone: the big button opens
  the Heard box with the keyboard up, and Twenny reads whatever text arrives. Don't bring back
  the browser's Web Speech API (it went deaf on iPhones, Oct 2026), and don't tailor behavior
  to particular devices or browsers: the app works the same everywhere.
- Never change the Heard box's text while it's open: dictation is still writing in it, and
  can write everything twice if the text changes underneath.
- The keyboard covers the bottom of the screen, and nothing reports its height reliably. What's
  needed while typing (the status line, Done) stays in the Heard card.
- A reading Twenny had to work out only counts near San Diego, and always says "Check it". A fix
  that reads plainly is shown where it was said, however far off that is.
- No saving of map tiles for offline: OpenStreetMap's tile policy forbids it.
- Deploys: classic GitHub Pages, "Deploy from a branch", `master` / root. Whatever is on
  master is live at https://ptrrdrck.github.io/twenny/. No build or deploy workflow
  (`.github/workflows/test.yml` only runs tests). The user works on master with regular
  PRs and merges; keep it that way.
- Pull requests: never add Claude/AI credit lines (no "Generated with Claude Code",
  no session links) to PR titles or descriptions.
