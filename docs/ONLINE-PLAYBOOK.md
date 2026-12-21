# Online playbook: what Sky Spangled learned (v1 to v14)

This is for anyone building another game on the same online setup, starting with Dust Devil MX. It covers how the online parts work, the rules every game on the shared backend must follow, and the phone, testing and deployment lessons that took many rounds to get right.

Source of truth for the code: `src/` in this repo. `src/g5_online.js` is the whole online client. `src/firestore.rules.in` holds the database rules, and `build.py` fills in the pilot-name pattern.

## 1. Shared backend (one Firebase project for every game)

All games use the same Firebase project and the same pilots. That's what will let one username carry between games later, with no migration.

| Piece | Value |
|---|---|
| Firebase project | `sky-spangled` (Spark, free plan). Firestore in nam5, production mode |
| Sign-in | Anonymous auth for players. Email/password for the one moderator account |
| Moderator UID | `4Zvko56H8QMTTdlVeNpyAaUkkE52` (also in the published rules) |
| Web API key | in `online-config.js`. It's restricted to `https://dirtmxflight.github.io/*`, so any game hosted under that domain works with no key change |
| Hosting | GitHub Pages: one repo per game under `dirtMXflight`, main branch, root, with `.nojekyll` |
| Client | REST only, no Firebase SDK: Identity Toolkit `accounts:signUp`, securetoken refresh, and Firestore `get`, `commit`, `runQuery` and `list` |

### Data layout (shared by every game)

```
pilots/{pilotId}                 name, gid, n (device count), lu, created, seen
pilots/{p}/links/{deviceUid}     one per linked device (max 4), g must equal the pilot's gid
pilots/{p}/priv/key              current recovery-key hash
pilots/{p}/priv/boards           special boards this pilot joined {b:[ids], nm:[names]}
keys/{sha256}                    recovery key -> pilot (fetched by hash, never listed)
pairs/{code}                     device pairing codes, expire after 10 minutes
config/{doc}                     per-game settings, e.g. config/app {minVer}; moderator writes
boards/everyone                  public board: no document, always readable
boards/{sha256(code)[0:32]}      special boards, created by the moderator, found only by code
boards/{b}/members/{p}           a pilot must join a board before posting times to it
boards/{b}/t_<map>_<speed>_<keys|touch>/{p}    Sky Spangled best times
ch/{id}                          Sky Spangled challenges with ghost replays
```

### Rules for any new game on this backend

1. **Additive only.** A new game adds its own time collections (prefix them, e.g. `dd_<track>_<class>_<keys|touch>`), its own challenge collection (e.g. `chd/{id}`) and its own config doc (e.g. `config/ddmx`). Leave Sky Spangled's matches, regexes and minimum times unchanged.
2. **Share pilots, keys, pairs, links, priv, members and boards exactly as they are.** A pilot claimed in one game is the same pilot in every game. Joining the family board in one game joins it in all of them.
3. **Pilot names come from the shared word lists** (`NAME_TITLES`, `NAME_ADJ`, `NAME_NOUN` in `g5_online.js`). The rules only accept names built from them. Copy the lists exactly. Changing them means changing every game and the rules together.
4. **One rules file covers every game.** Before publishing, run both games' test suites against the combined rules. After publishing, run each game's live self-test.
5. **Deleting a pilot must wipe that pilot's entries in every game's collections.** Sky Spangled v14 only wipes `t_` collections. When a second game adds collections, Sky Spangled needs a follow-up release that wipes those too, or the delete code moves into a shared module.
6. **Lookup limits:** Firestore allows 10 document lookups per write and 20 per batch. Write rule helpers that take documents as arguments, so each document is fetched once. Split big batches: delete times 4 per batch, approve pairing in 2 commits, remove other devices one at a time. The test mock counts lookups. Keep op ≤ 10 and batch ≤ 20.
7. **Minimum believable times** go in the rules per track and class (Sky Spangled: regular 45 s, fast 32 s, mega 24 s). Measure them with the AI or autopilot, then set the floor clearly below the best real lap.

## 2. Player-facing online design (keep the same across games)

- **First launch forces a pilot name.** Players pick from word dropdowns or tap Shuffle. The overlay can't be closed, and Start/Enter is blocked until a name is claimed. "Play offline for now" shows only when the network is down.
- After the claim, show the **recovery code** (4 words plus a number). Store only its SHA-256 hash.
- **Several pilots per device** (siblings): My pilot > Add another pilot on this device. The menu's Pilot dropdown switches between them. Local records are per pilot. Renaming is hidden when online, because names are permanent.
- **Moving a pilot to a new device:** enter the recovery code, or pair the devices (the new device shows a 6-character code, and a linked device approves it). Special boards follow the pilot.
- **Boards:** Everyone is joined automatically. To join a special board, type its code. The leaderboard has a board picker. Leaving a board deletes the pilot's times there.
- **Keyboard and touch records stay separate.** Detect touch with `(pointer:coarse)`, not `any-pointer:fine`: iPads with keyboards misreport that one.
- **Challenge a friend:** after a race, share a link with a ghost replay. Read the link on load and on `hashchange` (the game may already be open). Treat every field in the link as hostile, and never put it into innerHTML.
- **Share game** button in the menu. **Privacy notice** ("What we store") in plain words.
- **Offline queue:** times set offline are posted later.
- **Minimum version:** players below `minVer` see an update banner. Set it from the moderator page after each release.
- **Moderator page at `#admin`:** sign in, choose a board (Everyone or a special-board code), create a board, list pilots and times, delete a pilot, reset a code, clean up, and run the live security self-test (~26 checks).
- **Tips:** every button has a `data-tip`. Desktop shows it after hovering 450 ms or on focus. Touch shows it after pressing and holding 550 ms on non-flight controls, and the click that follows a held tip is suppressed. Flight and drive controls get no tips.

## 3. Builds and releases

- **One HTML file**, built by `build.py` from parts. Two variants:
  - `python3 build.py "Game vNN.html"` is the offline file. It runs on a Chromebook with no internet, makes no request for `online-config.js`, and online features stay off.
  - `python3 build.py index.html --online` is the web copy. It loads `online-config.js`.
  - Config values that still start with `PASTE_` count as offline, so an unfilled template never breaks the game.
- **Every change** bumps `GAME_VERSION` and adds a CHANGELOG entry written for kids.
- **Artifacts:** each game republishes its offline build to its own existing claude.ai artifact link, so the family never needs a new link.
- **Web:** commit `index.html`, `online-config.js`, `src/` and `tests/`, then push. Pages updates in about a minute. Check the live page title shows the new version.

## 4. Phone and tablet layout lessons (v11 to v12)

- Measure the free area between the top HUD and the bottom controls, in a `layoutHud()` called on resize, on race start and on menu. Publish it as CSS vars (`--free-top`, `--free-mid`, `--free-bottom`, `--free-gap`, `--top-gap`, `--top-mid`).
- Center the vehicle in that free area with `camera.setViewOffset`. Clear the offset while in the menu.
- Cap the FOV on phones (about ×0.9 of the wide-angle value) and bring the chase camera about 15% closer, so the vehicle doesn't look tiny.
- Toasts: in portrait, at the bottom of the free area; in landscape, top center inside the measured gap. Keep them off full width.
- Gauge, item button and chips: pad from the measured controls, not fixed pixels. Test free mode too, since it has different buttons.
- `body.phone` when the short screen side is under 600 px. Show the "turn your phone sideways" tip only then (never on tablets), once per visit.
- Short landscape phones (height ≤ 500 px): compact any overlay so its main button fits without scrolling.
- Safe areas: use `env(safe-area-inset-*)` on overlays and HUD.
- Release all held keys on `blur`, or controls lock up after switching apps.

## 5. Testing that caught real bugs

- Headless Chrome via Playwright with `--use-angle=swiftshader --enable-unsafe-swiftshader`. Stop the draw loop (`loopOn = false`) and step `update(1/60)` by hand. Before screenshots, render about 150 draw frames (camera lag), and finish CSS animations with `document.getAnimations().forEach(a => a.finish())`.
- **Race test:** every track × every class with an autopilot. All racers must finish, NaN count 0, and penalties near 0.
- **Phone test:** about 10 real phone sizes in portrait and landscape (including iPhone inside the Claude app, about 852×260), in race, free and cockpit modes. Fail on overlapping HUD boxes, anything off screen, or the vehicle covered.
- **Tablet test:** iPad mini/Pro and Galaxy/Fire tablets. Touch detected, no sideways tip, no horizontal scroll.
- **Online test against `tests/mockfb.js`:** a local Firebase stand-in that mirrors the rules in JavaScript and counts lookups without caching. The Firebase emulator download is blocked in the Claude workspace, so this is the substitute. Keep the mock in step with the rules whenever either changes. It reads the name pattern from the built rules file. Paths in the tests are hardcoded to `/home/claude/build` and `/home/claude/tests`, so adjust them.
- **Red team:** a hacked client writing directly to the database (rude or real names, HTML names, times without membership, fake names on times, too-fast times, odd collection names, joining other pilots, guessed boards, listing pilots, keys or boards, private records, device-count tricks, renames, `minVer` writes, deleting other people's data, huge ghosts, no auth), plus booby-trapped challenge links and tips on touch. Every hacked write must be refused; only the legit claim, join and post are allowed.
- **Live check after deploy:** anonymous sign-up works, Everyone board readable, a rude name refused, the pilot list refused, and the moderator self-test all PASS.

## 6. Deployment steps that worked

- **Rules:** Firebase console > Firestore > Rules, in the built-in browser, which is already signed in to the owner's Google account. Paste with CodeMirror 6:
  `document.querySelector('.cm-content').cmView.view.dispatch({changes:{from:0,to:view.state.doc.length,insert:NEW}})`
  Then click Publish, reload, and compare the SHA-256 of the editor text with the local file. Strip comment lines first to keep the paste small.
- **GitHub:** connect the repo to the Claude session with push access, clone, commit, then `git -c push.negotiate=true push`.
- **Moderator sign-in:** the owner signs in on the `#admin` page himself. The browser sign-in card can't fill that form. If the password is forgotten: Firebase console > Authentication > Users > ⋮ > Reset password.
- **Never** type passwords or codes for the owner, never put special-board codes in the repo, and get the owner's yes before accepting terms or creating accounts.

## 7. Known trade-offs

- The Everyone board is public: strangers see made-up pilot names and times, nothing else.
- All games share one free daily quota (about a few hundred active players a day). Blaze costs pennies at this size if it's ever needed.
- On a shared device, siblings can pick each other's pilot. There's no per-pilot PIN, on purpose.
- An old cached copy can't post under new rules until the player reloads. Bump `minVer` after each release.
