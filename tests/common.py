"""Sky Spangled test setup. The shared helpers (Chrome, Checks, device(), the mock, phone and tablet sizes,
layout and keyboard checks) live in arcade-online/kit/arcadetest.py; this file finds them and adds the
Sky Spangled paths and the helpers several Sky tests share (device with Sky's phone size, race, board_rows).

Builds live in ../build (made by arcade-online/kit/release.py). Online tests use the web copy at
ARCADE_SITE (default http://127.0.0.1:9160/index.html) and kit/mockfb.js at ARCADE_MOCK (:9150).
Dust Devil's web copy is served from the same address at /dd/ for the cross-game test (t_shared.py)."""
import glob, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
KIT = os.environ.get('ARCADE_KIT') or os.path.normpath(os.path.join(HERE, '..', '..', 'arcade-online', 'kit'))
if not os.path.isfile(os.path.join(KIT, 'arcadetest.py')):
    sys.exit('Missing the arcade test kit: clone https://github.com/dirtMXflight/arcade-online next to this repo (looked in ' + KIT + ')')
sys.path.insert(0, KIT)
import arcadetest   # noqa: E402
from arcadetest import *   # noqa: E402,F401,F403

BUILD = os.path.normpath(os.path.join(HERE, '..', 'build'))
DD_SITE = SITE.rsplit('/', 1)[0] + '/dd/index.html'


def offline_file():
    """The offline build under test: ARCADE_OFFLINE, or the highest version in ../build."""
    if os.environ.get('ARCADE_OFFLINE'): return os.environ['ARCADE_OFFLINE']
    files = glob.glob(os.path.join(BUILD, 'Sky Spangled v*.html'))
    if not files: sys.exit('No offline build in ' + BUILD + ': run python3 ../arcade-online/kit/release.py first')
    return max(files, key=lambda f: int(re.search(r'v(\d+)\.html$', f).group(1)))


kit_device = arcadetest.device   # the kit's device(br, url, w, h, mobile, ua): any size


async def device(br, mobile=False, url=SITE):
    """Sky's tests open desktop at 1280x800 and 'mobile' as a sideways phone (844x390)."""
    if mobile: return await arcadetest.device(br, url=url, w=844, h=390, mobile=True)
    return await arcadetest.device(br, url=url)


async def race(page, map_i, speed, touch=False):
    """Fly a whole race on autopilot (testPilot) and wait for the results and the online post."""
    await page.evaluate(f"() => {{ $('online').hidden = true; showMenu(); selectMap({map_i}); setSpeed('{speed}'); setMode('race'); planeIdx = 0; testPilot = true; startRace(); }}")
    for _ in range(200):
        r = await page.evaluate(f"""() => {{ for (let i = 0; i < 600; i++) {{ update(1/60); if ({'true' if touch else 'false'}) ctlUsed.touch = true; if (state === 'results') break; }} return {{ state, t: raceTime }}; }}""")
        if r['state'] == 'results' or r['t'] > 900: break
    await page.wait_for_timeout(1500)
    return r


async def board_rows(page, board_id, ctl='keys', mp='canyon', sp='regular'):
    return await page.evaluate(f"async () => (await fetchBoard({json.dumps(board_id)}, P.timesColl('{mp}', '{sp}', '{ctl}'))).map(r => r.n)")
