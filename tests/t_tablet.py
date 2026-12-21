import asyncio, json
from playwright.async_api import async_playwright
SITE = 'http://127.0.0.1:9160/index.html'
DEV = [('ipad10_p', 820, 1180), ('ipad10_l', 1180, 820), ('ipadmini_p', 744, 1133), ('ipadpro13_l', 1366, 1024), ('galaxytab_p', 800, 1280), ('firetab_l', 1280, 800)]
async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True, args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        for name, w, h in DEV:
            ctx = await br.new_context(viewport={'width': w, 'height': h}, is_mobile=True, has_touch=True, device_scale_factor=2,
                user_agent='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15')
            page = await ctx.new_page(); errs = []
            page.on('pageerror', lambda e: errs.append(str(e)))
            await page.route('**/*', lambda r: r.continue_() if r.request.url.startswith('http://127.0.0.1:91') else r.abort())
            await page.goto(SITE); await page.wait_for_timeout(1500)
            info = await page.evaluate("""() => { loopOn = false; draw(1/60);
              const over = []; const W = innerWidth, H = innerHeight;
              const card = document.querySelector('#menu .card').getBoundingClientRect();
              return { ctl: save.ctl, coarse: matchMedia('(pointer:coarse)').matches, fine: matchMedia('(any-pointer:fine)').matches,
                card: [Math.round(card.left), Math.round(card.width)], hscroll: document.documentElement.scrollWidth > W + 1 }; }""")
            await page.screenshot(path=f'tab_{name}_menu.png')
            # race HUD in touch mode
            await page.evaluate("() => { setCtl('touch'); selectMap(0); setMode('race'); testPilot = true; startRace(); for (let i = 0; i < 500; i++) update(1/60); for (let i = 0; i < 20; i++) { update(1/60); draw(1/60); } }")
            hud = await page.evaluate("""() => { const els = ['.stats.raceonly', '#mini', '.joy', '.thr', '#boostBtn', '.tbtns', '#gchip', '.gauge', '#guide', '.tb'];
              const rects = []; for (const s of els) document.querySelectorAll(s).forEach(e => { const r = e.getBoundingClientRect(); if (r.width && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).display !== 'none') rects.push([s, r.left, r.top, r.right, r.bottom]); });
              const hits = []; for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) { const a = rects[i], b = rects[j];
                if (a[0] === b[0]) continue; const ox = Math.min(a[3], b[3]) - Math.max(a[1], b[1]), oy = Math.min(a[4], b[4]) - Math.max(a[2], b[2]);
                if (ox > 4 && oy > 4 && !(a[0] === '.tbtns' || b[0] === '.tbtns')) hits.push(a[0] + ' x ' + b[0]); }
              const off = rects.filter(r => r[1] < -2 || r[2] < -2 || r[3] > innerWidth + 2 || r[4] > innerHeight + 2).map(r => r[0]);
              return { hits: [...new Set(hits)], off }; }""")
            await page.screenshot(path=f'tab_{name}_race.png')
            print(name, w, 'x', h, info, hud, 'errors', errs)
            await ctx.close()
        await br.close()
asyncio.run(main())
