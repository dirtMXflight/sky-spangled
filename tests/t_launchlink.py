"""Launch Pad links (Sky Spangled v17, Dust Devil MX v11):
  - ?map=<id> (sent by Launch Pad's "Beat the leader" button) opens the game on that map or track,
    without changing the saved favorite; an unknown or hostile value is ignored with no errors;
  - the "More games" link in the menu goes to https://dirtmxflight.github.io/, opens in a new tab
    everywhere except the live web copy, fits on every phone and tablet size, and the offline file
    still makes no network requests.
Usage: python3 t_launchlink.py sky|dd  OFFLINE_FILE  WEB_URL"""
import asyncio, json, sys
from playwright.async_api import async_playwright

GAME, OFFLINE, WEB = sys.argv[1], sys.argv[2], sys.argv[3]
IDS = ['canyon', 'harbor', 'farm', 'lake'] if GAME == 'sky' else ['pine', 'gulch', 'arena', 'country', 'town']
CUR = "MAP.id" if GAME == 'sky' else "TRACKS[trackIdx].id"
SAVE_KEY = 'skyspangled.v1' if GAME == 'sky' else 'dustdevilmx.v1'
ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
SIZES = [('iphone_claude_p', 395, 613), ('iphone_safari_p', 393, 660), ('iphoneSE_p', 375, 553), ('android_p', 412, 780), ('fold_p', 344, 882),
         ('iphone_claude_l', 852, 260), ('iphone_safari_l', 852, 340), ('iphoneSE_l', 667, 300), ('android_l', 780, 380), ('fold_l', 882, 344),
         ('ipad_mini_p', 744, 1133), ('ipad_pro_l', 1366, 1024), ('galaxy_tab_p', 800, 1280), ('fire_hd_l', 1280, 800)]
fails = []
def check(name, ok, extra=''):
    print(('PASS ' if ok else 'FAIL ') + name, '' if ok else str(extra)[:500])
    if not ok: fails.append(name)

async def open_(br, url, opts=None, offline=False):
    ctx = await br.new_context(**(opts or {'viewport': {'width': 1280, 'height': 800}}))
    page = await ctx.new_page(); errs, reqs = [], []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.on('request', lambda r: reqs.append(r.url))
    if offline:
        async def route(r):
            if r.request.url.startswith('file://'): await r.continue_()
            else: await r.abort()
        await page.route('**/*', route)
    await page.goto(url); await page.wait_for_timeout(1500)
    await page.evaluate("loopOn = false")
    return ctx, page, errs, reqs

async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True, args=ARGS)
        # ---- ?map= on the offline file and the web copy ----
        for label, base, off in [('offline', 'file://' + OFFLINE, True), ('web', WEB, False)]:
            bad = []
            for mid in IDS:
                ctx, page, errs, _ = await open_(br, base + '?map=' + mid, offline=off)
                got = await page.evaluate(CUR)
                if got != mid or errs: bad.append((mid, got, errs))
                await ctx.close()
            check(f'{label}: ?map= opens each of {len(IDS)} maps', not bad, bad)
            ctx, page, errs, _ = await open_(br, base, offline=off)
            default = await page.evaluate(CUR); await ctx.close()
            hostile = []
            for q in ['?map=nope', '?map=', '?map=%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E', '?map=__proto__', '?map=' + 'a' * 5000, '?map=CANYON', '?map=pine&map=canyon' if GAME == 'sky' else '?map=canyon']:
                ctx, page, errs, _ = await open_(br, base + q, offline=off)
                got = await page.evaluate(CUR)
                if errs or got != default: hostile.append((q[:40], got, errs))
                await ctx.close()
            check(f'{label}: unknown or hostile ?map= values ignored, no errors', not hostile, hostile)

        # the saved favorite map is not changed by a link (Sky remembers the last map; Dust Devil always starts on the first track)
        ctx, page, errs, _ = await open_(br, 'file://' + OFFLINE, offline=True)
        await page.evaluate(f"localStorage.setItem('{SAVE_KEY}', JSON.stringify(Object.assign(JSON.parse(localStorage.getItem('{SAVE_KEY}') || '{{}}'), {{ map: '{IDS[2]}' }})))")
        await page.goto('file://' + OFFLINE + '?map=' + IDS[1]); await page.wait_for_timeout(1500)
        got = await page.evaluate(CUR); saved = await page.evaluate(f"JSON.parse(localStorage.getItem('{SAVE_KEY}') || '{{}}').map")
        check('link opens its map but leaves the saved favorite alone', got == IDS[1] and saved == IDS[2], (got, saved))
        await page.goto('file://' + OFFLINE); await page.wait_for_timeout(1500)
        got2 = await page.evaluate(CUR)
        check('without a link the game opens as before' + (' (last map flown)' if GAME == 'sky' else ' (first track)'), got2 == (IDS[2] if GAME == 'sky' else IDS[0]), got2)
        await ctx.close()

        # ---- More games link ----
        ctx, page, errs, reqs = await open_(br, 'file://' + OFFLINE, offline=True)
        a = await page.evaluate("(() => { const a = $('moreGames'); return a && { href: a.href, target: a.target, rel: a.rel, text: a.textContent, tip: a.dataset.tip, vis: !!a.offsetParent }; })()")
        check('offline file: More games link to Launch Pad, opens in a new tab', a and a['href'] == 'https://dirtmxflight.github.io/' and a['target'] == '_blank' and 'noopener' in a['rel'] and a['text'] == 'More games' and a['tip'] and a['vis'], a)
        check('offline file: still no network requests', not [u for u in reqs if not u.startswith('file://') and not u.startswith('data:') and not u.startswith('blob:')], [u for u in reqs if not u.startswith('file://')][:5])
        check('offline file: no page errors', not errs, errs)
        await ctx.close()
        ctx, page, errs, reqs = await open_(br, WEB)
        await page.evaluate("document.getElementById('online').hidden = true")
        async def lp(r): await r.fulfill(status=200, content_type='text/html', body='<title>Launch Pad</title>launch pad')
        await page.route('https://dirtmxflight.github.io/**', lp)
        t = await page.evaluate("$('moreGames').target")
        await page.evaluate("$('moreGames').target = ''")   # same tab, to follow it here
        await page.click('#moreGames')
        await page.wait_for_load_state(); await page.wait_for_timeout(500)
        check('web copy: clicking More games opens Launch Pad', page.url == 'https://dirtmxflight.github.io/', page.url)
        check('web copy off the live address opens it in a new tab', t == '_blank', t)
        await ctx.close()

        # ---- the menu still fits with the new link, on phones and tablets ----
        bad = []
        for name, w, h in SIZES:
            touch = w < 1000 or 'ipad' in name or 'tab' in name or 'fire' in name
            ctx, page, errs, _ = await open_(br, 'file://' + OFFLINE, {'viewport': {'width': w, 'height': h}, 'is_mobile': touch, 'has_touch': touch, 'device_scale_factor': 2}, offline=True)
            r = await page.evaluate("""(() => { const a = $('moreGames'); a.scrollIntoView({ block: 'center' });
              const b = a.getBoundingClientRect(), row = a.parentElement.getBoundingClientRect(), W = document.documentElement.clientWidth;
              const sibs = [...a.parentElement.children].filter(x => x !== a).map(x => x.getBoundingClientRect());
              const overlap = sibs.some(s => !(s.right <= b.left || s.left >= b.right || s.bottom <= b.top || s.top >= b.bottom));
              return { w: Math.round(b.width), h: Math.round(b.height), inside: b.left >= 0 && b.right <= W + 0.5 && row.right <= W + 0.5, overlap,
                       sideways: document.documentElement.scrollWidth > W + 1, shown: getComputedStyle(a).visibility !== 'hidden' && b.width > 0 }; })()""")
            if not (r['inside'] and not r['overlap'] and not r['sideways'] and r['shown']) or errs: bad.append((name, r, errs))
            await ctx.close()
        check(f'More games fits on {len(SIZES)} phone and tablet sizes: on screen, no overlap, no sideways scroll', not bad, bad)
        await br.close()
    print(f"\n{'ALL PASS' if not fails else str(len(fails)) + ' FAILED'}")
    sys.exit(1 if fails else 0)

asyncio.run(main())
