"""Race every map at every speed with the physics autopilot flying the player.
Checks: all 6 pilots finish, no script errors, no NaN, and how many penalties a
'perfect pilot' following the course picks up (should be close to zero)."""
import asyncio, sys, json
sys.path.insert(0, '/home/claude/tests')
from harness import *
MAPS = sys.argv[2].split(',') if len(sys.argv) > 2 else ['0', '1', '2', '3']
SPEEDS = sys.argv[3].split(',') if len(sys.argv) > 3 else ['regular', 'fast', 'mega']
PLANE = int(sys.argv[4]) if len(sys.argv) > 4 else 0
async def main():
    async with async_playwright() as p:
        b, ctx, page, logs, blocked = await open_page(p)
        await page.evaluate("() => { loopOn = false; }")
        for mi in MAPS:
            for sp in SPEEDS:
                await page.evaluate(f"() => {{ showMenu(); selectMap({mi}); setSpeed('{sp}'); setMode('race'); R().bank = Math.max(R().bank, 200); planeIdx = {PLANE}; testPilot = true; startRace(); }}")
                res = None
                for chunk in range(200):
                    r = await page.evaluate("""() => { for (let i = 0; i < 600; i++) { update(1/60); if (pilots.every(p => p.fin)) break; }
                      return { t: raceTime, state, allFin: pilots.every(p => p.fin), fins: pilots.filter(p=>p.fin).length, next: player.next, nan: nanCount }; }""")
                    if r['allFin'] or r['t'] > 900: res = r; break
                info = await page.evaluate("""() => { const pl = player; const k = {}; for (const x of pl.penList) k[x.kind] = (k[x.kind]||0)+1;
                  return { map: MAP.id, speed: save.speed, t: Math.round(raceTime), state, playerFt: Math.round(pl.ft*10)/10, pen: pl.pen, kinds: k,
                    ai: pilots.filter(p=>p.auto && p!==pl).map(p => [p.name.split(' ')[0], Math.round(p.ft*10)/10, p.pen]),
                    allFin: pilots.every(p=>p.fin), nan: nanCount, laps: pl.lap, list: pl.penList.slice(0,8).map(x=>x.kind+'@'+x.where+'L'+x.lap) }; }""")
                print(json.dumps(info))
        errs = [l for l in logs if 'GPU stall' not in l and 'GL Driver' not in l]
        print('ERRORS:', errs[:20]); print('blocked', blocked)
        await b.close()
asyncio.run(main())
