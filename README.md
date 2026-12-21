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
| `tests/` | Sky Spangled's own headless Chrome tests (the shared kit and Firebase mock are in [arcade-online/kit](https://github.com/dirtMXflight/arcade-online/tree/main/kit)) |
| `release.json` | How to build and test this game, read by `arcade-online/kit/release.py` |
| `docs/ONLINE-PLAYBOOK.md` | Background on the shared online setup. For releases, read [arcade-online/RELEASE.md](https://github.com/dirtMXflight/arcade-online/blob/main/RELEASE.md) |

## Testing

One command builds both copies and runs every test (needs `arcade-online` and `dust-devil-mx` cloned next to this repo, and `pip install playwright pillow`):

```
python3 ../arcade-online/kit/release.py                  # build, run everything, print the pass/fail table
python3 ../arcade-online/kit/release.py --only phone     # just some tests (ids in release.json)
```

GitHub Actions runs the same check on every pull request and push to main.

## Privacy

Pilot names are generated from word lists. The board stores the made-up name, best times, plane, map, keyboard or touch, and dates. No real names, email, phone numbers, locations or chat. See the Privacy button in the game menu.
