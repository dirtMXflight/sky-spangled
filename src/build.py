"""Assemble Sky Spangled into one offline HTML file.
Usage: python3 build.py "out.html" [--online] [--core PATH]
  --online      the web copy, which loads online-config.js (the offline file never asks for it)
  --core PATH   the shared online layer (default: ../../arcade-online/online_core.js, i.e. a clone of
                https://github.com/dirtMXflight/arcade-online next to this repo; or set ARCADE_ONLINE_CORE)
Parts: fonts.css (embedded woff2), style.css, body.html, three.js (r128), g1..g4 game code,
online_core.js (shared, game-agnostic) and sky_online.js (Sky Spangled's adapter for it)."""
import sys, re, os, hashlib
args = sys.argv[1:]
out = args[0]
online = '--online' in args
here = os.path.dirname(os.path.abspath(__file__))
core_path = (args[args.index('--core') + 1] if '--core' in args
             else os.environ.get('ARCADE_ONLINE_CORE') or os.path.join(here, '..', '..', 'arcade-online', 'online_core.js'))
if not os.path.isfile(core_path):
    sys.exit('Missing the shared online layer: clone https://github.com/dirtMXflight/arcade-online next to this repo, '
             'or pass --core PATH (looked for ' + core_path + ')')
core = open(core_path).read()
core_ver = (re.search(r'core version ([0-9.]+)', core) or [None, '?'])[1]
core_sha = hashlib.sha256(core.encode()).hexdigest()[:12]
fonts = open(os.path.join(here, 'fonts.css')).read()
css = open(os.path.join(here, 'style.css')).read()
body = open(os.path.join(here, 'body.html')).read()
three = open(os.path.join(here, 'three.js')).read()
game = (''.join(open(os.path.join(here, f)).read() + '\n' for f in ['g1_core.js', 'g2_ui.js', 'g3_scene.js', 'g4_game.js'])
        + '/* online_core.js ' + core_ver + ' (sha256 ' + core_sha + ') from github.com/dirtMXflight/arcade-online */\n' + core + '\n'
        + open(os.path.join(here, 'sky_online.js')).read() + '\n')
ver = re.search(r"GAME_VERSION = '(v\d+)'", game).group(1)
html = ('<!doctype html><html lang="en"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">'
        '<title>Sky Spangled ' + ver + '</title>'
        '<meta name="claude:search" content="Sky Spangled is a 3D arcade air race game in a red, white and blue low-poly style. Fly planes, a rocket ship or a flying car through tall striped pylon gates against computer pilots, or free fly to collect coins, find secrets and pull tricks. It plays like a kids flight game or pylon air racing, with keyboard or touch controls.">'
        '<meta name="description" content="Sky Spangled: a low-poly arcade air race through tall pylon gates, plus free flying. Runs offline in one file.">'
        '<style>\n' + fonts + css + '\n</style></head><body>\n' + body +
        '\n<script>\n' + three + '\n</script>\n' + ('<script src="online-config.js"></script>\n' if online else '') + '<script>\n' + game + '\n</script>\n</body></html>\n')
open(out, 'w').write(html)
# database rules: the same pilot-name pattern as the game (see NAME_PATTERN in online_core.js)
lists = {k: re.findall(r"'([A-Za-z]+)'", re.search(r'const ' + k + r' = \[(.*?)\];', game, re.S).group(1)) for k in ('NAME_TITLES', 'NAME_ADJ', 'NAME_NOUN')}
pattern = ('^((' + '|'.join(lists['NAME_TITLES']) + ') )?(' + '|'.join(lists['NAME_ADJ']) + ') ('
           + '|'.join(lists['NAME_NOUN']) + ')( ([2-9]|[1-9][0-9]))?$')
open('firestore.rules', 'w').write(open(os.path.join(here, 'firestore.rules.in')).read().replace('NAME_PATTERN_HERE', pattern))
print(out, len(html) // 1024, 'KB', '| online_core', core_ver, core_sha)
