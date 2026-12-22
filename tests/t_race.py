"""Race every map at every speed with the physics autopilot flying the player (offline file).
Checks: all 6 pilots finish, no NaN, no script errors, and the 'perfect pilot' following the course
picks up close to zero penalties (printed for each race).
Usage: python3 t_race.py [MAPS] [SPEEDS] [PLANE]   e.g. t_race.py 0,1 regular 0   (default: every map and speed, plane 0)"""
import asyncio, json, sys
from playwright.async_api import async_playwright
from common import Checks, browser, device, offline_file

MAPS = sys.argv[1].split(',') if len(sys.argv) > 1 else ['0', '1', '2', '3']
SPEEDS = sys.argv[2].split(',') if len(sys.argv) > 2 else ['regular', 'fast', 'mega']
PLANE = int(sys.argv[3]) if len(sys.argv) > 3 else 0
MAX_PEN = 6   # pylon penalties the autopilot may pick up in one race (harbor mega gets about 3) before it counts as a course problem


async def main():
    ck = Checks()
    async with async_playwright() as p:
        br = await browser(p)
        ctx, page, logs = await device(br, url='file://' + offline_file())
        for mi in MAPS:
            for sp in SPEEDS:
                await page.evaluate(f"() => {{ showMenu(); selectMap({mi}); setSpeed('{sp}'); setMode('race'); R().bank = Math.max(R().bank, 200); planeIdx = {PLANE}; testPilot = true; startRace(); }}")
                for chunk in range(200):
                    r = await page.evaluate("""() => { for (let i = 0; i < 600; i++) { update(1/60); if (pilots.every(p => p.fin)) break; }
                      return { t: raceTime, allFin: pilots.every(p => p.fin) }; }""")
                    if r['allFin'] or r['t'] > 900: break
                info = await page.evaluate("""() => { const pl = player; const k = {}; for (const x of pl.penList) k[x.kind] = (k[x.kind]||0)+1;
                  return { map: MAP.id, speed: save.speed, t: Math.round(raceTime), state, playerFt: Math.round(pl.ft*10)/10, pen: pl.pen, kinds: k,
                    ai: pilots.filter(p=>p.auto && p!==pl).map(p => [p.name.split(' ')[0], Math.round(p.ft*10)/10, p.pen]),
                    allFin: pilots.every(p=>p.fin), nan: nanCount, laps: pl.lap }; }""")
                print('    ', json.dumps(info), flush=True)
                ck(f"{info['map']} {sp}: all pilots finish, no NaN, autopilot penalties <= {MAX_PEN}",
                   info['allFin'] and info['nan'] == 0 and info['pen'] <= MAX_PEN, json.dumps(info))
        errs = [l for l in logs if 'PAGEERROR' in l or 'BLOCKED' in l]
        ck('no script errors and no network requests', not errs, errs[:5])
        await ctx.close(); await br.close()
    ck.exit('race')

if __name__ == '__main__':
    asyncio.run(main())
