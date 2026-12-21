"""Play now on the My rider / My pilot screen (online_core 1.2).
A brand-new player claims a name, taps "I wrote it down", and lands on the rider page. Play now must be
the first button there, on screen without scrolling at every size, and it must start a race.
Usage: python3 tests/t_playnow.py WEB_URL OFFLINE_FILE   (mockfb on :9150, web copy served on :91xx)"""
import asyncio, sys
from playwright.async_api import async_playwright
ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-first-run', '--disable-background-networking', '--disable-sync']
SITE, OFFLINE = sys.argv[1], sys.argv[2]
SIZES = [('desktop', 1280, 800, False), ('iPhone 14 portrait', 390, 844, True), ('iPhone 14 landscape', 844, 390, True),
         ('iPhone in the Claude app', 852, 260, True), ('small Android portrait', 360, 640, True), ('iPad mini', 768, 1024, True)]
fails = []
def check(name, cond, extra=''):
    print(('PASS ' if cond else 'FAIL ') + name, extra)
    if not cond: fails.append(name)

async def open_page(br, w, h, mobile, url):
    opts = dict(viewport={'width': w, 'height': h})
    if mobile: opts.update(is_mobile=True, has_touch=True, device_scale_factor=2)
    ctx = await br.new_context(**opts); page = await ctx.new_page(); logs = []
    async def route(r):
        u = r.request.url
        if u.startswith('http://127.0.0.1:91') or u.startswith('file://'): await r.continue_()
        else: logs.append('BLOCKED ' + u); await r.abort()
    await page.route('**/*', route)
    page.on('pageerror', lambda e: logs.append('PAGEERROR: ' + str(e)))
    await page.goto(url); await page.wait_for_timeout(1500)
    return ctx, page, logs

async def tap(page, sel, mobile):
    if mobile: await page.tap(sel)
    else: await page.click(sel)

async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True, args=ARGS)
        for label, w, h, mobile in SIZES:
            ctx, page, logs = await open_page(br, w, h, mobile, SITE)
            await page.wait_for_function("() => !$('online').hidden && $('olClaim')", timeout=8000)
            await page.evaluate("() => { loopOn = false; }")
            await tap(page, '#olClaim', mobile); await page.wait_for_selector('#olDone', timeout=8000)
            await tap(page, '#olDone', mobile); await page.wait_for_selector('#olPlay', timeout=5000)
            order = await page.evaluate("() => [...$('olBody').querySelectorAll('button.go')].map(b => b.id)")
            check(label + ': Play now is the first big button', order[:1] == ['olPlay'], str(order[:3]))
            check(label + ': Back is still there at the bottom', order[-1:] == ['olClose'])
            box = await page.evaluate("""() => { const r = $('olPlay').getBoundingClientRect(), s = getComputedStyle($('olPlay'));
              return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, vh: innerHeight, vw: innerWidth, text: $('olPlay').textContent, solid: s.backgroundColor }; }""")
            check(label + ': Play now is on screen without scrolling', box['top'] >= 0 and box['bottom'] <= box['vh'] and box['left'] >= 0 and box['right'] <= box['vw'], str(box))
            check(label + ': it says Play now and is a solid button', box['text'] == 'Play now' and box['solid'] not in ('rgba(0, 0, 0, 0)', 'transparent'), str(box))
            tipped = await page.get_attribute('#olPlay', 'data-tip')
            check(label + ': it has a tip that mentions the Everyone leaderboard', bool(tipped) and 'Everyone leaderboard' in tipped, str(tipped))
            if label == 'desktop':
                await page.screenshot(path='/tmp/playnow_desktop.png')
            if label == 'iPhone 14 portrait':
                await page.screenshot(path='/tmp/playnow_phone.png')
            await tap(page, '#olPlay', mobile); await page.wait_for_timeout(500)
            st = await page.evaluate("() => ({ hidden: $('online').hidden, state, mode })")
            check(label + ': Play now closes the screen and starts a race', st['hidden'] and st['state'] in ('countdown', 'race'), str(st))
            check(label + ': no page errors or outside requests', not logs, str(logs))
            await ctx.close()
        # Escape still closes the rider page, and reopening My rider shows Play now again
        ctx, page, logs = await open_page(br, 1280, 800, False, SITE)
        await page.wait_for_function("() => $('olClaim')", timeout=8000)
        await page.click('#olClaim'); await page.wait_for_selector('#olDone'); await page.click('#olDone'); await page.wait_for_selector('#olPlay')
        await page.keyboard.press('Escape'); await page.wait_for_timeout(200)
        check('Escape still closes the rider page', await page.evaluate("() => $('online').hidden && state === 'menu'"))
        await page.click('#olBtn'); await page.wait_for_timeout(300)
        check('My rider opened from the menu shows Play now first', await page.evaluate("() => $('olBody').querySelector('button.go').id") == 'olPlay')
        await page.click('#olClose'); await page.wait_for_timeout(200)
        check('Back still goes to the menu without starting a race', await page.evaluate("() => $('online').hidden && state === 'menu'"))
        await ctx.close()
        # offline file: the online screen says offline only, and there is no Play now
        ctx, page, logs = await open_page(br, 1280, 800, False, 'file://' + OFFLINE)
        await page.evaluate("() => showOnline()"); await page.wait_for_timeout(300)
        check('offline copy: no Play now on the offline-only screen', await page.query_selector('#olPlay') is None)
        check('offline copy: no network requests', not logs, str(logs))
        await ctx.close(); await br.close()
    print('\nplay now: %d failed' % len(fails) if fails else '\nplay now: all passed')
    sys.exit(1 if fails else 0)
asyncio.run(main())
