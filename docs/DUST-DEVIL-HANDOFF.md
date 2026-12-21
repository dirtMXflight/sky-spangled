# Handoff for Dust Devil MX: build from the shared online core

**Status: done.** Dust Devil MX v10 (Dec 21, 2026) builds `online_core.js` 1.1 from arcade-online. Its local copy is deleted, and its live page reports `online_core.js 1.1 (sha256 9486441aa4d4)`, the same build as Sky Spangled v16. This file is kept for the record.

Paste this into the Dust Devil MX chat when it's time for the next Dust Devil release.

---

<context>
The shared online layer now has one home: https://github.com/dirtMXflight/arcade-online (`online_core.js`, core 1.1; read its README and CHANGELOG). Sky Spangled v16 already builds from it. Dust Devil MX v9 still ships its own copy, `src/online_core.js`, which is core 1.0.

Core 1.1 passes Dust Devil's own suites unchanged: `tests/t_online.py` 76/76 and `tests/t_redteam.py` 99/99, run against a copy of this repo with only `online_core.js` swapped. Read `docs/ONLINE-PLAYBOOK.md` section 9 in the sky-spangled repo before starting.
</context>

<task>
In Dust Devil's next release:
1. Add arcade-online to the session and clone it next to dust-devil-mx.
2. Change `src/build.py` to read `online_core.js` from `../../arcade-online/online_core.js` (with `--core PATH` and `ARCADE_ONLINE_CORE` overrides), and stamp the core version and short SHA-256 into the HTML, the way Sky's `build.py` does.
3. Delete `src/online_core.js` from dust-devil-mx.
4. Bump the version and add a CHANGELOG entry. Nothing should change for players.
5. Run Dust Devil's full test suite. Also run a screen comparison like Sky's `tests/t_upgrade16.py`: old build against new build, every online screen, text identical, screenshots within 1%. Core 1.1 shows Dust Devil exactly the 1.0 wording, because Dust Devil sets no `GAME.text`.
6. Deploy as usual, then set `config/ddmx` minVer to the new version from the moderator page.
</task>

<rules>
- Any change to `online_core.js` happens in arcade-online, never in a game repo. Both games' suites must pass first.
- Leave the database rules unchanged.
</rules>
