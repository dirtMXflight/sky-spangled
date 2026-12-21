# Sky Spangled

A red, white and blue 3D air race game: pylon gates, free flying, 4 maps, 8 aircraft (plus a rocket and a flying car), family leaderboards and ghost challenges.

**Play:** https://dirtmxflight.github.io/sky-spangled/

## What's here

| Path | What it is |
|---|---|
| `index.html` | The whole game in one file (built from `src/`) |
| `online-config.js` | Firebase project settings for the leaderboard. Not secret: the database rules protect the data |
| `firestore.rules` | The live database security rules (paste into Firebase console > Firestore > Rules) |
| `src/` | Source parts. `python3 src/build.py index.html --online` rebuilds the web copy; without `--online` it builds the offline single file |
| `tests/` | Headless Chrome tests, including a local Firebase stand-in (`mockfb.js`) that mirrors the rules |

## Privacy

Pilot names are generated from word lists. The board stores the made-up name, best times, plane, map, keyboard or touch, and dates. No real names, email, phone numbers, locations or chat. See the Privacy button in the game menu.
