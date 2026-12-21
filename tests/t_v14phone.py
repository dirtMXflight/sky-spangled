import asyncio
from playwright.async_api import async_playwright
SITE = 'http://127.0.0.1:9160/index.html'
async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True, args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        for nm, w, h in [('se_p', 375, 667), ('iph_l', 844, 340)]:
            ctx = await br.new_context(viewport={'width': w, 'height': h}, is_mobile=True, has_touch=True, device_scale_factor=2)
            pg = await ctx.new_page(); await pg.goto(SITE); await pg.wait_for_timeout(1500); await pg.evaluate("() => { loopOn = false; }")
            r = await pg.evaluate("() => { const b = $('olClaim').getBoundingClientRect(), c = document.querySelector('#online .card') || $('online'); return { claim: [b.top|0, b.bottom|0], scrollH: c.scrollHeight, h: innerHeight, hs: document.documentElement.scrollWidth > innerWidth } }")
            print(nm, r); await pg.screenshot(path=f'v14_{nm}.png'); await ctx.close()
        await br.close()
asyncio.run(main())
