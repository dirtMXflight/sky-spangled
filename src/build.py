"""Assemble Sky Spangled into one offline HTML file.
Usage: python3 build.py "out.html" [--online]   (--online: the web copy, which loads online-config.js)
Parts: fonts.css (embedded woff2), style.css, body.html, three.js (r128), g1..g4 game code."""
import sys, re
out = sys.argv[1]
online = len(sys.argv) > 2 and sys.argv[2] == '--online'   # the web copy loads online-config.js; the offline file doesn't ask for it
fonts = open('fonts.css').read()
css = open('style.css').read()
body = open('body.html').read()
three = open('three.js').read()
game = ''.join(open(f).read() + '\n' for f in ['g1_core.js', 'g2_ui.js', 'g3_scene.js', 'g4_game.js', 'g5_online.js'])
ver = re.search(r"GAME_VERSION = '(v\d+)'", game).group(1)
html = ('<!doctype html><html lang="en"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">'
        '<title>Sky Spangled ' + ver + '</title>'
        '<meta name="claude:search" content="Sky Spangled is a 3D arcade air race game in a red, white and blue low-poly style. Fly planes, a rocket ship or a flying car through tall striped pylon gates against computer pilots, or free fly to collect coins, find secrets and pull tricks. It plays like a kids flight game or pylon air racing, with keyboard or touch controls.">'
        '<meta name="description" content="Sky Spangled: a low-poly arcade air race through tall pylon gates, plus free flying. Runs offline in one file.">'
        '<style>\n' + fonts + css + '\n</style></head><body>\n' + body +
        '\n<script>\n' + three + '\n</script>\n' + ('<script src="online-config.js"></script>\n' if online else '') + '<script>\n' + game + '\n</script>\n</body></html>\n')
open(out, 'w').write(html)
# database rules: the same pilot-name pattern as the game (see NAME_PATTERN in g5_online.js)
lists = {k: re.findall(r"'([A-Za-z]+)'", re.search(r'const ' + k + r' = \[(.*?)\];', game, re.S).group(1)) for k in ('NAME_TITLES', 'NAME_ADJ', 'NAME_NOUN')}
pattern = ('^((' + '|'.join(lists['NAME_TITLES']) + ') )?(' + '|'.join(lists['NAME_ADJ']) + ') ('
           + '|'.join(lists['NAME_NOUN']) + ')( ([2-9]|[1-9][0-9]))?$')
open('firestore.rules', 'w').write(open('firestore.rules.in').read().replace('NAME_PATTERN_HERE', pattern))
print(out, len(html) // 1024, 'KB')
