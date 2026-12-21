"""Tablet check: iPad (which reports itself as a Mac), iPad mini, iPad Pro, Galaxy and Fire tablets, both
orientations (the shared list in arcade-online/kit/arcadetest.py). Touch mode turns on by itself, no
"turn sideways" tip, no horizontal scroll, and the race HUD and touch controls don't overlap or run off screen.
Usage: python3 t_tablet.py [url]   (default: the test web copy on :9160)"""
import asyncio, json, sys
from playwright.async_api import async_playwright
from common import Checks, browser, kit_device, TABLETS, layout_js, SITE

# .tbtns is the strip that holds the touch buttons, so it overlaps them by design
HUD = layout_js(['.stats.raceonly', '#mini', '.joy', '.thr', '#boostBtn', '.tbtns', '#gchip', '.gauge', '#guide', '.tb'],
                pad=4, off_tol=2, skip_same=True, skip_pairs_with=['.tbtns'],
                extra="phone: document.body.classList.contains('phone'), tip: sidewaysTipShown")


async def main():
    url = sys.argv[1] if len(sys.argv) > 1 else SITE
    ck = Checks()
    async with async_playwright() as p:
        br = await browser(p)
        for name, w, h, ua in TABLETS:
            ctx, page, logs = await kit_device(br, url=url, w=w, h=h, mobile=True, ua=ua)
            info = await page.evaluate("""() => { draw(1/60);
              return { ctl: save.ctl, coarse: matchMedia('(pointer:coarse)').matches, hscroll: document.documentElement.scrollWidth > innerWidth + 1 }; }""")
            ck(f'{name} touch detected, touch controls on by themselves', info['coarse'] and info['ctl'] == 'touch', info)
            ck(f'{name} menu: no sideways scroll', not info['hscroll'], info)
            await page.screenshot(path=f'/tmp/tab_{name}_menu.png')
            await page.evaluate("() => { setCtl('touch'); selectMap(0); setMode('race'); testPilot = true; startRace(); for (let i = 0; i < 500; i++) update(1/60); for (let i = 0; i < 20; i++) { update(1/60); draw(1/60); } }")
            r = await page.evaluate(HUD)
            ck(f'{name} {w}x{h} race HUD: no overlaps, nothing off screen, no phone layout or sideways tip', not r['hits'] and not r['off'] and not r['phone'] and not r['tip'] and not r['hscroll'], json.dumps(r))
            await page.screenshot(path=f'/tmp/tab_{name}_race.png')
            ck(f'{name} no page errors', not [l for l in logs if 'PAGEERROR' in l], logs[:3])
            await ctx.close()
        await br.close()
    ck.exit('tablet')

if __name__ == '__main__':
    asyncio.run(main())
