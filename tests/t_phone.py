"""Phone layout check at the real sizes the game is played at: the claude.ai viewer, Safari,
a Home Screen app and Android, both orientations. Checks HUD overlaps, that nothing runs off
screen, that pop-ups never land on buttons, and that the player's plane is in open sky."""
import asyncio, sys, json
from playwright.async_api import async_playwright
SITE = 'http://127.0.0.1:9160/index.html'
SIZES = [('iphone_claude_p', 395, 613), ('iphone_safari_p', 393, 660), ('iphone_home_p', 393, 852), ('iphoneSE_p', 375, 553), ('android_p', 412, 780),
         ('iphone_claude_l', 852, 260), ('iphone_safari_l', 852, 340), ('iphone_home_l', 852, 393), ('iphoneSE_l', 667, 300), ('android_l', 780, 380)]
fails = []
CHECK = """() => { document.getAnimations().forEach(a => { try { a.finish(); } catch (_) {} });
  const sels = ['.stats.raceonly', '.stats.freeonly', '#mini', '#guide', '#menuBtn', '#view', '#mute', '#resetBtn', '.gauge', '#gchip', '.joy', '.thr', '.tb', '#pens div', '#toast', '#chHud'];
  const R = [];
  for (const s of sels) document.querySelectorAll(s).forEach((e, i) => { const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
    if (r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && !e.closest('[hidden]')) R.push({ s: s + (s === '.tb' ? ':' + e.textContent : ''), l: r.left, t: r.top, r: r.right, b: r.bottom }); });
  const hits = [];
  for (let i = 0; i < R.length; i++) for (let j = i + 1; j < R.length; j++) { const a = R[i], b = R[j];
    const ox = Math.min(a.r, b.r) - Math.max(a.l, b.l), oy = Math.min(a.b, b.b) - Math.max(a.t, b.t);
    if (ox > 2 && oy > 2) hits.push(a.s + ' x ' + b.s); }
  const off = R.filter(r => r.l < -1 || r.t < -1 || r.r > innerWidth + 1 || r.b > innerHeight + 1).map(r => r.s);
  // where is the player's plane on screen, and is anything on top of it?
  const v = new THREE.Vector3(player.x, player.y, player.z).project(camera);
  const px = (v.x + 1) / 2 * innerWidth, py = (1 - v.y) / 2 * innerHeight;
  const cover = R.filter(r => px > r.l - 20 && px < r.r + 20 && py > r.t - 14 && py < r.b + 14).map(r => r.s);
  const covered = (() => { let a = 0; for (const r of R) a += (r.r - r.l) * (r.b - r.t); return a / (innerWidth * innerHeight); })();
  return { hits: [...new Set(hits)], off, plane: [Math.round(px), Math.round(py)], cover, free: hudFree.active ? [Math.round(hudFree.top), Math.round(hudFree.bottom)] : null, coveredPct: Math.round(covered * 100), fov: Math.round(camera.fov) };
}"""
async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True, args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        for name, w, h in SIZES:
            ctx = await br.new_context(viewport={'width': w, 'height': h}, is_mobile=True, has_touch=True, device_scale_factor=2)
            page = await ctx.new_page(); errs = []
            page.on('pageerror', lambda e: errs.append(str(e)))
            await page.route('**/*', lambda r: r.continue_() if r.request.url.startswith('http://127.0.0.1:91') else r.abort())
            await page.goto(SITE); await page.wait_for_timeout(1200)
            res = {}
            for vmode in [0, 1, 2]:   # chase and cockpit races, then free flying with power-ups (adds the Item button)
                md = 'free' if vmode == 2 else 'race'
                await page.evaluate(f"""() => {{ loopOn = false; showMenu(); selectMap(0); setMode('{md}'); save.kart = true; document.body.dataset.kart = '1'; testPilot = true; startRace(); viewMode = {0 if vmode == 2 else vmode};
                  for (let i = 0; i < 900; i++) update(1/60);
                  addPenalty(player, 'pylon', 1, 'Pylon hit'); addPenalty(player, 'angle', 2, 'Wings not level'); addPenalty(player, 'splash', 3, 'Splashdown');
                  toast('Gate missed', 'Fly through the next one');
                  for (let i = 0; i < 150; i++) {{ update(1/60); draw(1/60); }} }}"""); await page.wait_for_timeout(500)
                r = await page.evaluate(CHECK)
                await page.screenshot(path=f'ph_{name}_{vmode}.png')
                res[vmode] = r
            ok = all(not r['hits'] and not r['off'] and not r['cover'] and r['free'] for r in res.values())
            if not ok: print('   free-flying:', json.dumps({k: res[2][k] for k in ('hits', 'off', 'cover', 'free')}))
            if not ok: fails.append(name)
            print(('OK  ' if ok else 'BAD ') + name, w, 'x', h, json.dumps(res[0]), '| cockpit:', json.dumps({k: res[1][k] for k in ('hits', 'off', 'cover')}), errs[:2])
            await ctx.close()
        print('FAILS', fails)
        await br.close()
asyncio.run(main())
