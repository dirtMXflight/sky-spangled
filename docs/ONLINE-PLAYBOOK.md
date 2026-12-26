# Online playbook: what Sky Spangled learned (v1 to v14), and what Dust Devil MX added (v9)

> **Releasing a game?** Read [arcade-online/RELEASE.md](https://github.com/dirtMXflight/arcade-online/blob/main/RELEASE.md) first. It's one command plus a short checklist. This playbook is background: open the section you need, not the whole file.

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
config/app                       Sky Spangled minVer
boards/{b}/dd_<track>_<speed>_<keys|touch>/{p} Dust Devil MX best times {n, g, t, pl (vehicle), d, v}
chd/{id}                         Dust Devil MX challenges {by, n, trk, sp, pl, ctl, t, g (ghost), d, v}
config/ddmx                      Dust Devil MX minVer
boards/{b}/bn_m<1-12>_<spy|soldier|special>_<keys|touch>/{p} Operation Bot Nap best times {n, g, t, d, v}
config/botnap                    Operation Bot Nap minVer
```

### Rules for any new game on this backend

1. **Additive only.** A new game adds its own time collections (prefix them, e.g. `dd_<track>_<class>_<keys|touch>`), its own challenge collection (e.g. `chd/{id}`) and its own config doc (e.g. `config/ddmx`). Leave Sky Spangled's matches, regexes and minimum times unchanged.
2. **Share pilots, keys, pairs, links, priv, members and boards exactly as they are.** A pilot claimed in one game is the same pilot in every game. Joining the family board in one game joins it in all of them.
3. **Pilot names come from the shared word lists** (`NAME_TITLES`, `NAME_ADJ`, `NAME_NOUN` in `g5_online.js`). The rules only accept names built from them. Copy the lists exactly. Changing them means changing every game and the rules together.
4. **One rules file covers every game.** Before publishing, run both games' test suites against the combined rules. After publishing, run each game's live self-test.
5. **Deleting a pilot must wipe that pilot's entries in every game's collections.** Dust Devil MX v9 wipes both `dd_` and `t_` (and its moderator page does too). Sky Spangled v14 still wipes only `t_`: see the follow-ups in section 8.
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
- **Online test against the Firebase mock** (now `arcade-online/kit/mockfb.js`, the only copy): a local Firebase stand-in that mirrors the rules in JavaScript and counts lookups without caching. The Firebase emulator download is blocked in the Claude workspace, so this is the substitute. Keep the mock in step with the rules whenever either changes. It reads the name pattern from the built rules file. Paths in the tests are hardcoded to `/home/claude/build` and `/home/claude/tests`, so adjust them.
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

## 8. Dust Devil MX v9 on the shared backend

Repo: https://github.com/dirtMXflight/dust-devil-mx · Live: https://dirtmxflight.github.io/dust-devil-mx/

### What it added

| Piece | Value |
|---|---|
| Times | `boards/{b}/dd_<track>_<speed>_<keys|touch>/{p}`. Tracks: pine, gulch, arena, country, town. Speeds: regular, fast, mega. 30 collections per board |
| Time fields | `n, g, t, pl, d, v`. `pl` is the vehicle id (bike, quad, buggy, truck, ufo, car). No penalty field, so a Sky-shaped document is refused |
| Challenges | `chd/{id}`, same design as `ch/`, fields `by, n, trk, sp, pl, ctl, t, g, d, v`. Ghost format `2:` (6 int16 values at 10 Hz: x/2, y/2, height x4, heading, lean, pitch x10000) |
| Settings | `config/ddmx` `{minVer}`. The existing `config/{doc}` rule already covers it, so no rule change was needed |
| Rules | 63 lines added, none changed: `ddMinMs`, `isDdTimes`, `ddVehicle`, `ddTimeOk`, `ddChallengeOk`, `match /chd/{id}` and a second `match /{ddColl}/{ddP}` inside `boards/{b}` |
| Lookups | Worst case op 6, batch 12 (same as Sky) |

"Class" in the time collections is the speed setting, as in Sky Spangled. The vehicle is stored with each time, like the plane.

### Minimum believable times (ms)

Measured with the autopilot on every track x speed x all 6 vehicles. Each floor is 55% of the fastest time by the player or any computer rider, rounded down to a whole second.

| Track | Regular | Fast | Mega |
|---|---|---|---|
| Pine Ridge | 45000 | 33000 | 25000 |
| Dry Gulch | 35000 | 25000 | 19000 |
| Night Stadium | 33000 | 23000 | 17000 |
| Big Country | 132000 | 91000 | 67000 |
| Bay City | 45000 | 30000 | 23000 |

### Code layout (for sharing later)

- `src/online_core.js` is the game-agnostic layer: SHA-256, the word lists (copied exactly), REST calls, pilots, boards, pairing, recovery, the offline queue, sharing, the leaderboard overlay, the moderator page, tips and the shared self-test checks. It never names a game.
- `src/dd_online.js` fills in a `GAME` descriptor and calls `olInit(GAME)`. The descriptor covers collections, minimum times, wording ("rider"), the time document, ghosts, challenge links, hooks into the game and the game's own self-test checks.
- The game calls fixed hooks (`start`, `update`, `draw`, `finish`, `menu`, `results`). The offline copy runs the same code with online off.
- A third game only needs its own adapter. Sky Spangled could move to `online_core.js` the same way.

### New lessons

- **Same web address, same sign-in.** Every game under `dirtmxflight.github.io` shares `localStorage`. Dust Devil reads Sky Spangled's `skyspangled.online.v1` (read only, never written) and imports its device sign-in and pilots, so a Sky pilot is ready in Dust Devil with no code. Game-specific state (queue, challenges) stays in each game's own key, because one game's queue must never be flushed by the other. Offline copies and the claude.ai artifact are different addresses and don't share.
- **Add rules in a separate match.** A second `match /{ddColl}/{ddP}` with its own variable names leaves Sky's `/{coll}/{p}` block byte-identical. Overlapping matches are OR'd, and each guards itself with its own collection regex.
- **Check live rules against git before pasting.** The published text is the rules file with comment lines and blank lines removed, plus one header comment line. Rebuild that exactly and compare SHA-256 with the console editor before changing anything, then again after Publish and a reload.
- **Console deep links redirect.** `.../firestore/rules` lands on the project overview. Click Firestore, then the Rules tab (`.../firestore/databases/-default-/security/rules`).
- **Ghost numbers must fit 16 bits.** Big Country is about 35,000 units across, so x4 scaling overflows. Dust Devil stores x/2.
- **A chase-camera game puts the vehicle in the lower half of the open area.** Tips go at the top of the open area in portrait, not the bottom. The player's own name tag is hidden on phones. A floating chip (Dust Devil's power chip) must not be measured into the open area, or the layout feeds back on itself.
- **Very short landscape phones (about 260 to 340 px tall) need the main button pinned.** `position:sticky; bottom:0` on Claim keeps it on screen with no scrolling.
- **Prove keyboard play is unchanged.** Drive the old and new builds with the same scripted keys and a seeded `Math.random`, and compare position and camera every 40 frames. The old build has no `loopOn`, so reset the camera's eased values first.
- **Test servers:** `pkill -f "http.server 9160"` also kills the shell running it, because its own command line matches. Kill by PID from `pgrep` instead.
- **GitHub from the Claude workspace:** the session can't create repos through the API. `github.com/new` in the built-in browser works when the owner is signed in. Then attach the repo to the session with push access.
- **Bots stuck on a blocked line:** respawning onto the nearest track point can trap a computer rider forever if the track line itself is blocked there. After a second stuck respawn, move it a few track points ahead.

### Follow-ups Sky Spangled needed (done in Sky Spangled v15)

1. **Done (v15).** Pilot delete wipes Dust Devil's data too: all 24 `t_` and all 30 `dd_` collections on every board (`EVERY_TIME_COLL`, 4 per batch, 12 lookups), plus each id in Dust Devil's `myCh` at `chd/{id}`. A refused delete is fine. Leaving a board also wipes both games' times there. The moderator delete covers all 54 at 12 per batch. Cleanup covers all 54 plus `ch/` and `chd/` (60 days, or the pilot is gone). The Times picker stays Sky-only.
2. **Done (v15).** Sky imports Dust Devil pilots on the same address (`importDustDevil`, the mirror of `olImportShared`). It reads `dustdevilmx.online.v1` and never writes it. It adopts Dust Devil's sign-in when Sky has none. With the same uid it adds missing pilots with fresh records; with a different uid it imports nothing. Dust Devil's queue and `myCh` are never copied over.
3. **Done (v15).** Wording: the first-launch picker, "I already have a pilot", both pairing screens and Delete all mention Dust Devil MX.
4. **Still optional.** Move Sky Spangled to `online_core.js` with a small adapter (plan below).
5. **Done (v15).** Sky's self-test checks that the same test pilot can post `dd_pine_regular_keys`, and the moderator delete cleans it up.

**Live after v15 (Dec 21, 2026):** Sky's self-test passed 27/27, including the Dust Devil time check. Dust Devil's passed 37/37, including the Sky time check. `config/app` minVer is 15 and `config/ddmx` minVer is 9. Each game's moderator page keeps its own sign-in, so sign in on both.

### v15 lessons

- **Clean another game's save as hostile input.** The loader caps array sizes before filtering (up to 50 pilots, 200 challenge ids), requires `v >= 2` and string uid/refresh of sane length, re-checks each name against the word lists and its id against the name, and keeps only 32-hex board ids. A test seeds 12 malformed saves (bad JSON, wrong types, 100,000-entry arrays, `__proto__` keys, HTML names) and checks they're all ignored with no errors.
- **Serve both games from one test address** (`/` and `/dd/` on the same port), so the tests share localStorage the same way GitHub Pages does. That's how `t_shared15.py` proves an import in both directions, a delete across both games, and a byte-identical Dust Devil save.
- **Moderator cleanup asks for confirmation.** Headless Chrome dismisses the dialog by default, so cleanup silently does nothing. Accept it in the test (`page.once('dialog', ...)`).
- **The moderator can't create challenges.** The `ch/` and `chd/` rules have no moderator bypass for create. Seed test challenges as a linked pilot.
- **A test module that runs its own `main()` at import** reruns the whole suite when another test borrows a helper from it. Guard with `if __name__ == "__main__"`.

## 9. One shared online layer (Sky Spangled v16, Dec 21, 2026)

**Where things live now**

| Piece | Home |
|---|---|
| `online_core.js`, the shared online layer (core 1.1) | [dirtMXflight/arcade-online](https://github.com/dirtMXflight/arcade-online), the only copy to edit |
| Sky Spangled's adapter | `src/sky_online.js` in this repo (about 300 lines: maps, `t_` collections, minimum times, plane ghosts, `ch/` challenges, race hooks, Sky's wording and self-test checks) |
| Dust Devil's adapter | `src/dd_online.js` in dust-devil-mx |
| Database rules, Firebase mock, this playbook | Still here in sky-spangled, because Dust Devil's `run_build.sh` reads the rules from this path. Moving them to arcade-online is a later, coordinated step. |

Sky's `build.py` concatenates g1 to g4, then `online_core.js`, then `sky_online.js`. It finds the core at `../../arcade-online/online_core.js` (relative to `src/`), or at `--core PATH`, or at `ARCADE_ONLINE_CORE`, and stamps the core version and a short SHA-256 into the HTML.

**What changed in the core for v16 (1.1):** the hardened cross-game import from v15 (`olReadOther`); imported pilots get local records the way an added pilot does; per-game screen text (`GAME.text`); no global `finite` helper; and the cleanup summary says "in every game". Dust Devil's suites pass against 1.1 unchanged (76 online, 99 red team).

**Dust Devil MX v10 (Dec 21, 2026) builds from arcade-online too.** Its local `src/online_core.js` is deleted. Its `build.py` reads the core the same way Sky's does (`../../arcade-online/online_core.js`, `--core PATH` or `ARCADE_ONLINE_CORE`) and stamps `online_core.js 1.1 (sha256 9486441aa4d4)` into the HTML. Dust Devil sets no `GAME.text`, so it shows exactly the 1.0 wording. `tests/t_upgrade10.py` in dust-devil-mx proves it:
- A v9 device upgrades with the same riders, boards and records, and its queued time posts.
- A v9 challenge link still loads its ghost.
- Every online screen has identical text, and the screenshots match v9 at 0.00% on desktop and phone.

Its full suite also passed: online 76, red team 99, offline 9, races 16, phones 50, phone name picker 10, tablets 24. Now both games build from the one core. **Live after Dust Devil v10 (Dec 21, 2026):** the page reports `online_core.js 1.1`, Dust Devil's live self-test passed 37/37, `config/ddmx` minVer is 10, and `config/app` stays at 16.

**Live after v16 (Dec 21, 2026):** Sky's self-test passed 28/28, including the Dust Devil time check. `config/app` minVer is 16 and `config/ddmx` minVer is 9. The live page reports `online_core.js 1.1`.

### v16 lessons

- **Compare screens, not just behavior.** `tests/t_upgrade16.py` captures every online screen, the status line, every tip, the leaderboard, the privacy notice and the moderator page in the old and new builds, with the same state, on desktop and phone. It compares the text (codes and names normalized) and the overlay screenshots (under 1% of pixels may differ; recovery codes are masked). That's how the generic core wording ("play as you", "I already have a name", and "My pilot in Sky Spangled" on Sky's own pairing screen) was caught before release.
- **Test the upgrade itself.** Serve the old build at `/v15.html` and the new one at `/index.html` on the same address, set up real state in the old one (sibling pilots, a special board, records, a time waiting in the queue, a challenge link), then open the new one. Wait for `OL.status === 'ready'` and an empty queue before checking: the start-up sign-in, pilot check and queue flush all run in the background.
- **Check for clashing names before the first run.** Concatenated scripts share one global scope, and a duplicate `const` stops the whole file. A small script that lists every top-level name declared in more than one part found it right away.
- **Tips may be added, never changed.** The screen test allows new tips on buttons, but every old tip must still be there word for word.
- **Mask what's meant to differ before comparing screenshots** (from Dust Devil v10). Each build has to claim its own name, because names are unique, and a hover tip can land in the picture if the mouse rests on a button after a click. Replace the name's digits and the recovery code in the page, hide tips and move the mouse away. Then the comparison is 0.00%, and any real difference stands out.
- **After a deploy, check the live page with a cache-busting address** (`?v=10`). The browser can keep serving the previous build's cached page for a few minutes, even after a plain fetch of `index.html` already returns the new one.

## 10. Launch Pad, the game picker (Dec 21, 2026)

Repo: [dirtMXflight/dirtmxflight.github.io](https://github.com/dirtMXflight/dirtmxflight.github.io) · Live: https://dirtmxflight.github.io/

One page that lists the games from `games.json` (adding a game is one entry plus one picture, see its `ADDING-A-GAME.md`). It greets a returning pilot, shows each game's top 3 on the Everyone board, and has a Text a friend button. No rules change and no core change.

### How it uses the online layer (read only)

- It reads `skyspangled.online.v1` and `dustdevilmx.online.v1` with the same hostile-input checks as `olReadOther` (sizes capped, `v >= 2`, names re-checked against the word lists, ids against names, gid 16 alphanumeric, board ids 32 hex). It reads `skyspangled.v1` / `dustdevilmx.v1` `cur` to know who played last.
- If a save has a device sign-in, it trades the refresh token for an access token, keeps that only in memory, and runs `runQuery` on `boards/everyone/<coll>` (ordered by `t`, limit 3) for each map's keys and touch collections. It writes nothing to localStorage or Firestore.
- With no saved sign-in, it never calls `signUp`. The strips say "play one race online" instead, so a visit costs no accounts.
- A refused refresh token shows "play a race"; a network error shows "couldn't load". It never marks pilots lost, because that's the games' job.

### Lessons

- **A user site (`<owner>.github.io`) turns on Pages by itself** from its default branch on the first push. The Pages API isn't reachable through the Claude workspace proxy, and it isn't needed.
- **The Claude workspace can't reach `dirtmxflight.github.io`** unless the host is allowed. Run the live checks in the built-in browser instead. Its screenshots are saved under `/tmp/claude-tool-results/`, so they can be copied into project files.
- **`aria-label` must contain the visible text** (axe `label-content-name-mismatch`). Use "Play now: Sky Spangled", not "Play Sky Spangled now".
- **Top-level `const` isn't on `window`.** Tests should wait with `typeof LP !== "undefined" && LP.ready`, not `window.LP`.
- **`Animation.finish()` throws on infinite animations.** Wrap it in try/catch when finishing animations before screenshots.
- **Pillow reads `.woff2` fonts directly**, so the preview image can use the games' Anton without a TTF copy.
- **"Failed to load resource" console errors are expected** when a test deliberately refuses a request. Track those as HTTP statuses, not page errors.

### Follow-ups for the games' next releases

1. **Done (Sky v17, Dust Devil v11).** `?map=<id>` opens that map or track on load. An unknown id is ignored, and the saved favorite map is not changed. A Dust Devil challenge link (`#ch=`) still wins, because it picks its own track after start-up.
2. **Done (Sky v17, Dust Devil v11).** A "More games" link in each menu goes to Launch Pad. On the live web copy it opens in the same tab; in the offline file and the artifact it opens a new tab.
3. Optional: a Launch Pad sign-in the games could import, so leaders show before a first race. That needs an `online_core.js` change and both games' suites passing.

Test for both: `arcade-online/kit/t_launchlink.py` (run by `kit/release.py`) (maps, hostile values, favorite unchanged, link, no network offline, 14 screen sizes).

**Live after Sky v17 / Dust Devil v11 (Dec 21, 2026):** Sky's self-test passed 28/28 and Dust Devil's 37/37. `config/app` minVer is 17 and `config/ddmx` minVer is 11.

### Lessons from Sky v17 / Dust Devil v11

- **Bump Launch Pad's `?v=` on `launchpad.js` and `online-config.js` with every change.** GitHub Pages cached the old script for minutes after the v2 push.
- **Keyboard-equivalence tests must stop the live loop before the page starts.** Add the init script `window.requestAnimationFrame = () => 0` and step `update(1/60)` yourself. If you only set `loopOn = false` after load, the menu's bots run a different number of frames each time, and races drift even v10 against v10. Check a build against itself first.
- **Give each hand-stepped run its own browser.** After about 800 stepped frames in software GL, the next page load in the same browser can hang on `load`.
- **Artifact publishing can't read symlinked paths** such as `/home/claude/build`. Copy the offline file to a real path first.
- **Live checks for these links:** open `/<game>/?map=<id>&cb=<n>` in the built-in browser, read `GAME_VERSION`, the current map, `OL.status` and `#moreGames`, then click More games and confirm Launch Pad's Beat the leader links.

## 11. Play now on the rider page (online_core 1.2, Sky v18 / Dust Devil v12, Dec 21, 2026)

A new player claims a name, sees the recovery code, taps "I wrote it down" and lands on My pilot / My rider. That page had nine buttons and the only way back to the game was Back at the very bottom. Kids didn't find it. Now **Play now** is a solid accent button right under the name. It closes the page and clicks the menu's `#start`, so it starts a race with whatever the menu shows, and the online layer's own Start guard still applies. Back and Escape still go to the menu without starting a race. `GAME.text.playBtn` / `playTip` can change the wording; neither game does. No rule change.

Test: `tests/t_playnow.py WEB_URL OFFLINE_FILE` (in both games): 6 sizes, from desktop down to the 852×260 Claude app view. It checks that Play now is the first `.go` button, is on screen with no scrolling, has a tip, and starts a race. It also checks that Back is still last, that Escape and Back don't start a race, and that the offline copy has no Play now.

### Lessons

- **Design for where a new player lands, not for the menu.** Every first-time player sees the screen right after the name picker. Its first button should be the thing they came to do.
- *(Out of date since section 12: the old v12 tests are deleted, and Sky's current suites are now named `t_online.py`, `t_redteam.py` and `t_shared.py`.)*
- *(Out of date since section 12: `t_offline.py` no longer needs v8. The keyboard check compares with the previous release instead.)*
- **To build the previous release for keyboard checks**, use `git worktree add /tmp/old origin/main`, then `git show origin/main:online_core.js` from arcade-online, and build with `--core` pointing at that file.
- **The built-in browser may have no pilot**, so live checks there read the version, the core stamp, the Everyone board and a refused pilot list without claiming a name. The full check is still the moderator self-test.

**Live after Sky v18 / Dust Devil v12 (Dec 21, 2026):** Sky's self-test passed 28/28 and Dust Devil's 37/37. `config/app` minVer is 18 and `config/ddmx` minVer is 12.

## 12. One-command releases and the shared test kit (Dec 21, 2026)

Releases now follow [arcade-online/RELEASE.md](https://github.com/dirtMXflight/arcade-online/blob/main/RELEASE.md). `python3 ../arcade-online/kit/release.py --bump "..."` bumps the version, builds both copies, runs every test the game lists in its `release.json` and prints the pass/fail table. GitHub Actions runs the same check on every pull request and push to `main` in both games, and the arcade-online **both games** workflow runs both games' checks against any core or kit change. No gameplay, core or rule change.

**Where things live now**

| Piece | Home |
|---|---|
| Release runner, Python helpers, phone and tablet sizes, layout and keyboard checks | `arcade-online/kit/` (`release.py`, `arcadetest.py`) |
| Firebase mock | `arcade-online/kit/mockfb.js`, the only copy |
| Shared tests: Play now, Launch Pad links, shared red team | `arcade-online/kit/t_*.py` |
| Each game's own tests (race, keyboard, phone, tablet, online, own red team) | the game's `tests/`, listed in its `release.json` |
| Database rules | still `src/firestore.rules.in` here |

Sky's suites are now `t_online.py` (84), `t_redteam.py` (45) and `t_shared.py` (45). The old v12 tests, one-off version tests and committed screenshots are gone (still in git history, e.g. `git show aa40566:tests/t_upgrade16.py` for the screen-comparison method).

### Lessons

- **The keyboard check compares with the live release**, not a hand-picked old version: `git show origin/main:index.html` against the new `index.html`, both opened from disk with `online-config.js` refused so they run offline. A 0.1% change to the physics step fails all 8 Sky runs, so it's sensitive enough.
- **A test that only prints can't gate a release.** Sky's tablet, phone and race tests printed results with no exit code. Every test now exits 1 on any failure, and the runner reads the exit code, not the text.
- **Count check lines exactly.** `FAILS: []` at the end of a test starts with "FAIL". Count `PASS ` and `FAIL ` with the space.
- **Some shared reads are allowed on purpose.** Listing a board's members and reading a recovery key by hash both need the secret code, because the ids are its hash. The shared red team marks those as legit. It also records that a pilot's own devices may store any board ids in their private board list (`ownPrivAnyIds`): harmless to others, but the rules don't check the format.
- **Pre-cloned repos can have stale remote refs.** Run `git fetch origin` before comparing with `origin/main`.
- **Keep ports to one runner at a time.** Both games use 9150 and 9160. The runner refuses to start if they're busy and stops its own servers by PID.

## 13. Operation Bot Nap, the third game (v1, with Sky v19 and Dust Devil v13, Dec 22, 2026)

Repo: https://github.com/dirtMXflight/operation-bot-nap · Live: https://dirtmxflight.github.io/operation-bot-nap/

`online_core.js` 1.2 took a game that isn't a race with no change: the core's "map" slot is the mission and its "speed" slot is the difficulty. Mouse play counts as `keys`, so it lands on the Laptop tab.

### Lessons

- **Reserve room in the rules.** The rules allow missions 1 to 12 from day one, so a new mission needs no database change. Never reuse a mission number: its times are stored under it.
- **Every game has to know every other game's time collections**, or deleting a pilot leaves times behind. A fourth game means a small release of all three (`otherTimeColls` in each adapter).
- **Publish rules before merging the games.** The additions are ignored by the old versions, so the order is safe. Compare the console text with git first, insert only the new lines, and publish only if the fingerprint matches the file built from git.
- **Watch class names on `body`.** The core skips press-and-hold tips inside anything with class `touch`. A game that puts `touch` on `body` loses every tip. Bot Nap uses `thumbs`.
- **GitHub Pages can't be switched on through the API from the Claude workspace.** Use Settings > Pages in the built-in browser: Deploy from a branch, `main`, `/ (root)`, Save.
- **Two games can be tested at once** if each has its own network (`unshare -n`, then bring up `lo`), so ports 9150 and 9160 don't clash.
- **Artifact publishing refuses files under `/tmp`.** Send them from the game's `build/` folder.
- **The moderator sign-in lasts only for that open page.** The owner signs in once per game, in separate tabs, and the tabs must stay open until minVer is set.

**Live after Bot Nap v1 / Sky v19 / Dust Devil v13 (Dec 22, 2026):** self-tests passed 34/34, 29/29 and 38/38. minVer is 1 (`config/botnap`), 19 (`config/app`) and 13 (`config/ddmx`).

## 14. Bot Nap v2, the first added mission (Dec 22, 2026)

Mission 3, Save the Bike Shop, shipped as a game-only release: no change to the database rules, the shared layer or Launch Pad.

- **A new mission really is one repo.** Its leaderboard (`bn_m3_...`) worked as soon as the page was live, because the rules already allow missions 1 to 12.
- **Split the release check to finish in about 4 minutes.** Copy the repos into separate folders, give each its own network (`unshare -n`), and run different `--only` ids in each. Rerun any timing check that fails by itself before believing it: "the store is built in under half a second" failed at 739 ms beside three other jobs and passed at 147 ms alone.
- **Watch where the simulated player loses, not only how often.** Early losses at 10 to 15 seconds meant too many bots could see the front door. Moving one patrol and adding a shelf fixed Spy without making the bots weaker.
- **Check the artifact before replacing it.** Compare the SHA-256 from its file list with the last release file. A match means nobody changed it in between.

**Live after Bot Nap v2 (Dec 22, 2026):** self-test passed 35/35. `config/botnap` minVer is 2.

## 15. Bot Nap v3 with Sky v20, Dust Devil v14, Launch Pad v4 and core 1.3 (Dec 22, 2026)

- **"Repetitive" means the goal, not the scenery.** Missions 1 to 3 all ran key, locked door, machine, exit. Mission 4 changed what you do (wake pups in any order, guard an engine), how you move (poles between floors) and what you hold (a hose). Check a new mission against that list before drawing its map.
- **Floors don't need real height.** Each floor is its own area on the same flat map, and a pole swaps your spot halfway down. Walls, sight lines and bot paths kept working. Draw only the floor the player is on, or the draw calls add up.
- **A stand-in player that gets stuck is a clue.** One stood still for 400 seconds because the view stayed tilted after a close-up bot, which a real thumb would hit too. The fix went in the game (the hose levels itself), not in the test.
- **A link that has to be found belongs next to the main button.** More games moved from small print to beside Start, and under Play now in the shared layer. The core copies the game's own link, so no adapter changed.
- **A "top 3" for one map looks broken when people play the others.** Launch Pad can now list one leader per map (`leaders.boards` in `games.json`). It costs one small read per board list, 24 for four missions.

**Live after Bot Nap v3 / Sky v20 / Dust Devil v14 / Launch Pad v4 (Dec 22, 2026):** self-tests passed 35/35, 30/30 and 39/39. minVer is 3 (`config/botnap`), 20 (`config/app`) and 14 (`config/ddmx`).

## 16. Bot Nap v4, running, faster lasers and fun modes (Dec 22, 2026)

A game-only release: no change to the database rules, the shared layer or Launch Pad.

- **A faster gadget is an easier game.** Firing 1.5 times faster made Special Forces close to a sure win for the stand-in player. One extra hit per bot brought it back near v3. Rerun the win counts after any change to speed or fire rate, and change the setting that got too easy, not all of them.
- **Give the stand-in player the new move.** Set `window.RUNNER = true` and it runs whenever nobody is around. That shows whether the new move breaks the difficulty.
- **Check new speed against the minimum time.** Times under 15 seconds are refused online. The fastest stand-in run was 26 seconds, so the rule stayed as it was.
- **Pick keys that don't fight the computer.** Five taps of Shift opens Sticky Keys on Windows, so X runs too.
- **Modes that change the challenge stay off the boards.** Fun rounds skip both the saved best and the online post, and the results say so.
- **Look at a picture, not only the test.** The paint count was right while every splat was black: three.js sizes an instanced mesh's color list by its count when the first color is set, so set a color before setting the count to 0.
- **The claude.ai copy can't read motion.** Tilt to aim works on the website only, and the setting says so when no readings arrive.

**Live after Bot Nap v4 (Dec 22, 2026):** self-test passed, all 34 checks (earlier counts of 35 included the summary line). `config/botnap` minVer is 4.

## 17. Bot Nap v5, Save the Library, with Launch Pad v6 (Dec 26, 2026)

A new mission plus three lines in Launch Pad's `games.json`. No change to the database rules or the shared layer.

- **Prove the puzzle can be solved, and can't be skipped.** The test turns every mirror through all four positions from nine spots around its floor ring: exactly one position must light the lamp. It also checks that no lamp can be hit straight from anywhere you can walk.
- **Shared code changed? Replay the old missions against the last release.** The laser now follows bounces in every level. The same seeded stand-in players ran the four older missions on v4 and v5, and all 96 results had to match exactly. That is stronger than "still winnable".
- **Two buttons in one spot need care.** The stand-in tapped the mirror button on every frame and never stopped turning it. Kids will tap fast too, so a mirror that has lit its lamp stays put.
- **A new HUD bar needs the smallest phone.** The Noise bar made five rows, which ran into the Sneak button at 667x375. Short job names matter as well: they share the top line with the bars on an upright phone.
- **Launch Pad reads grow by six per mission.** Each mission adds three difficulties times two lists. It is 34 small reads per visit now, and Launch Pad's test counts them, so update that number with each mission.
