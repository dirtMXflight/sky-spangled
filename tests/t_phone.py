"""Phone layout check at the real sizes the game is played at: the claude.ai viewer, Safari,
a Home Screen app and Android, both orientations (the shared list in arcade-online/kit/arcadetest.py).
In a chase-view race, a cockpit race and free flying with power-ups (adds the Item button), it fails on
overlapping HUD boxes, anything off screen, pop-ups on buttons, or the player's plane covered.
Usage: python3 t_phone.py [url]   (default: the test web copy on :9160)"""
import asyncio, json, sys
from playwright.async_api import async_playwright
from common import Checks, browser, kit_device, PHONE_SIZES, layout_js, SITE

CHECK = layout_js(['.stats.raceonly', '.stats.freeonly', '#mini', '#guide', '#menuBtn', '#view', '#mute', '#resetBtn', '.gauge', '#gchip', '.joy', '.thr', '.tb', '#pens div', '#toast', '#chHud'],
                  pad=2, vehicle='new THREE.Vector3(player.x, player.y, player.z)', vehicle_pad=(20, 14),
                  extra="free: hudFree.active ? [Math.round(hudFree.top), Math.round(hudFree.bottom)] : null, fov: Math.round(camera.fov)")
SCENES = ['chase race', 'cockpit race', 'free flying']


async def main():
    url = sys.argv[1] if len(sys.argv) > 1 else SITE
    ck = Checks()
    async with async_playwright() as p:
        br = await browser(p)
        for name, w, h in PHONE_SIZES:
            ctx, page, logs = await kit_device(br, url=url, w=w, h=h, mobile=True, wait=1200)
            for vmode, scene in enumerate(SCENES):   # chase and cockpit races, then free flying with power-ups
                md = 'free' if vmode == 2 else 'race'
                await page.evaluate(f"""() => {{ loopOn = false; showMenu(); selectMap(0); setMode('{md}'); save.kart = true; document.body.dataset.kart = '1'; testPilot = true; startRace(); viewMode = {0 if vmode == 2 else vmode};
                  for (let i = 0; i < 900; i++) update(1/60);
                  addPenalty(player, 'pylon', 1, 'Pylon hit'); addPenalty(player, 'angle', 2, 'Wings not level'); addPenalty(player, 'splash', 3, 'Splashdown');
                  toast('Gate missed', 'Fly through the next one');
                  for (let i = 0; i < 150; i++) {{ update(1/60); draw(1/60); }} }}"""); await page.wait_for_timeout(500)
                r = await page.evaluate(CHECK)
                await page.screenshot(path=f'/tmp/ph_{name}_{vmode}.png')
                ok = not r['hits'] and not r['off'] and not r['cover'] and r['free']
                ck(f'{name} {w}x{h} {scene}', ok, json.dumps(r))
            ck(f'{name} no page errors', not [l for l in logs if 'PAGEERROR' in l], logs[:3])
            await ctx.close()
        await br.close()
    ck.exit('phone')

if __name__ == '__main__':
    asyncio.run(main())
