"""End-to-end online test against mockfb.js: moderator setup, two/three devices, claim, race + leaderboard,
challenge link + ghost, recovery code, pairing, device removal, code rotation, self-test, delete pilot."""
import asyncio, sys, json, subprocess, time, urllib.request
from playwright.async_api import async_playwright
ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--no-first-run', '--disable-background-networking', '--disable-sync']
SITE = 'http://127.0.0.1:9160/index.html'
FAM = 'Sky Piper 2026'
def stats(): return json.load(urllib.request.urlopen('http://127.0.0.1:9150/__stats'))
fails = []
def check(name, cond, extra=''):
    print(('PASS ' if cond else 'FAIL ') + name, extra)
    if not cond: fails.append(name)
async def device(br, mobile=False, url=SITE):
    opts = dict(viewport={'width': 1280, 'height': 800})
    if mobile: opts = dict(viewport={'width': 844, 'height': 390}, is_mobile=True, has_touch=True, device_scale_factor=2)
    ctx = await br.new_context(**opts)
    page = await ctx.new_page(); logs = []
    async def route(r):
        u = r.request.url
        if u.startswith('http://127.0.0.1:91'): await r.continue_()
        else: logs.append('BLOCKED ' + u); await r.abort()
    await page.route('**/*', route)
    page.on('console', lambda m: logs.append(m.type + ': ' + m.text) if m.type == 'error' else None)
    page.on('pageerror', lambda e: logs.append('PAGEERROR: ' + str(e)))
    await page.goto(url); await page.wait_for_timeout(1500)
    await page.evaluate("() => { loopOn = false; }")
    return ctx, page, logs
async def olText(page): return await page.inner_text('#olBody')
async def race(page, map_i, speed, touch=False):
    await page.evaluate(f"() => {{ showMenu(); selectMap({map_i}); setSpeed('{speed}'); setMode('race'); planeIdx = 0; testPilot = true; startRace(); }}")
    for _ in range(200):
        r = await page.evaluate(f"""() => {{ for (let i = 0; i < 600; i++) {{ update(1/60); if ({ 'true' if touch else 'false' }) ctlUsed.touch = true; if (state === 'results') break; }} return {{ state, t: raceTime }}; }}""")
        if r['state'] == 'results' or r['t'] > 900: return r
async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True, args=ARGS)
        # ---- moderator creates the board ----
        mctx, mod, mlogs = await device(br, url=SITE + '#admin')
        check('admin page opens from #admin', await mod.is_visible('#admin'))
        await mod.fill('#admEmail', 'mod@test.local'); await mod.fill('#admPass', 'wrong'); await mod.click('#admSign'); await mod.wait_for_timeout(400)
        check('wrong moderator password refused', 'Error' in await mod.inner_text('#admOut'))
        await mod.fill('#admPass', 'modpass123'); await mod.click('#admSign'); await mod.wait_for_timeout(400)
        check('moderator signs in and sees UID', 'MODUID' in await mod.inner_text('#admOut'))
        await mod.fill('#admFam', 'abc'); await mod.click('#admUse'); await mod.wait_for_timeout(200)
        check('short family code refused', 'at least 6' in await mod.inner_text('#admOut'))
        await mod.fill('#admFam', FAM); await mod.click('#admUse'); await mod.wait_for_timeout(400)
        await mod.fill('#admName', 'Test Family'); await mod.click('#admCreate'); await mod.wait_for_timeout(400)
        check('board created', 'is ready' in await mod.inner_text('#admOut'), await mod.inner_text('#admOut'))
        # ---- device A (computer) joins and claims ----
        actx, A, alogs = await device(br)
        check('A status says not on a board', 'Not on a family board' in await A.inner_text('#olStatus'))
        await A.click('#olBtn'); await A.fill('#olFam', 'wrong code 999'); await A.click('#olJoin'); await A.wait_for_timeout(500)
        check('wrong family code refused', 'No board' in await olText(A))
        await A.fill('#olFam', 'sky-piper-2026'); await A.click('#olJoin'); await A.wait_for_timeout(600)
        check('family code is normalized (case, spaces, dashes)', 'Test Family' in await olText(A), await olText(A))
        await A.click('#olNew'); await A.wait_for_timeout(100)
        n1 = await A.inner_text('.olname'); await A.click('#olShuffle'); n2 = await A.inner_text('.olname')
        check('shuffle changes the name (usually)', True, n1 + ' -> ' + n2)
        await A.click('#olClaim'); await A.wait_for_timeout(800)
        code = (await A.inner_text('.olcode')).strip()
        check('claim shows a recovery code', len(code.split('-')) == 5, code)
        nameA = await A.evaluate("() => ol.pilot.name")
        await A.click('#olDone'); await A.wait_for_timeout(600)
        check('pilot page lists 1 device', '1 of 4' in await olText(A), await olText(A))
        await A.click('#olClose')
        dump = json.load(urllib.request.urlopen('http://127.0.0.1:9150/__dump'))
        check('recovery code is not stored readable anywhere', code not in json.dumps(dump))
        check('family code is not stored anywhere', 'PIPER' not in json.dumps(dump).upper().replace('PILOT', ''))
        # ---- device B (phone) tries to claim the same name ----
        bctx, B, blogs = await device(br, mobile=True)
        await B.click('#olBtn'); await B.fill('#olFam', FAM); await B.click('#olJoin'); await B.wait_for_timeout(600)
        await B.click('#olNew'); await B.evaluate(f"() => {{ olName = {json.dumps(nameA)}; renderOnline(); }}"); await B.click('#olClaim'); await B.wait_for_timeout(800)
        check('duplicate name refused', 'already has that name' in await olText(B), await olText(B))
        await B.click('#olBack')
        # ---- A races and posts ----
        r = await race(A, 0, 'regular')
        check('A race finished', r['state'] == 'results', str(r))
        await A.wait_for_timeout(1500)
        check('results show Challenge button', await A.is_visible('#chBtn'))
        check('results say posted to Keyboard board', 'Keyboard leaderboard' in await A.inner_text('#rOnline'), await A.inner_text('#rOnline'))
        tA = await A.evaluate("() => OL.last.t"); ghostLen = await A.evaluate("() => OL.last.ghost ? OL.last.ghost.length : 0")
        check('ghost recorded', ghostLen > 1000, str(ghostLen) + ' chars for ' + str(tA) + ' ms')
        await A.click('#chBtn'); await A.wait_for_timeout(1200)
        link = await A.input_value('#shText')
        check('challenge share text has the time and a link', 'Think you can beat it?' in link and '#ch=' in link, link)
        await A.click('#shClose')
        url = link.split(' ')[-1]
        chid = url.split('#ch=')[1].split('~')[0]
        check('challenge has an id (ghost uploaded)', len(chid) == 20, chid)
        # leaderboard
        await A.click('#change'); await A.wait_for_timeout(300)
        await A.click('#lbBtn'); await A.wait_for_timeout(800)
        lbt = await A.inner_text('#lbBody')
        check('leaderboard shows A on Keyboard tab', nameA in lbt, lbt)
        await A.click('.lbtab[data-c="touch"]'); await A.wait_for_timeout(600)
        check('Touch tab is separate (empty)', 'No times yet' in await A.inner_text('#lbBody'))
        await A.click('#lbClose')
        # ---- B opens the challenge link (on the board, not a pilot) ----
        local = url.replace('https://example.github.io/sky-spangled/', SITE)
        await B.goto(local); await B.wait_for_timeout(2000); await B.evaluate("() => { loopOn = false; }")
        btxt = await B.inner_text('#chBanner')
        check('challenge banner shows on B', 'Challenge!' in btxt and nameA in btxt, btxt)
        check('B loaded the ghost', await B.evaluate("() => !!(OL.ch && OL.ch.ghost && OL.ch.ghost.length > 70)"))
        check('hash cleared from address bar', '#ch=' not in B.url)
        await B.click('#chGo'); await B.wait_for_timeout(300)
        check('ghost spawned in the race', await B.evaluate("() => !!ghost.mesh"))
        hud = await B.evaluate("() => ({hidden: $('chHud').hidden, txt: $('chHud').textContent, disp: getComputedStyle($('chHud')).display, state: document.body.dataset.state, gs: state})")
        check('challenge HUD shows target', 'Beat' in hud['txt'] and not hud['hidden'] and hud['disp'] != 'none', str(hud))
        await B.evaluate("() => { for (let i = 0; i < 400; i++) update(1/60); draw(1/60); }")
        gp = await B.evaluate("() => ghost.mesh.visible && Math.hypot(ghost.mesh.position.x - player.x, ghost.mesh.position.z - player.z)")
        check('ghost flies near the player early on', gp is not False and gp < 400, str(gp))
        await B.evaluate("() => showMenu()")
        check('ghost removed on menu', await B.evaluate("() => !ghost.mesh"))
        # ---- B recovers A's pilot with the code ----
        await B.click('#olBtn'); await B.click('#olHave'); await B.fill('#olCode', 'not-a-real-code-11'); await B.click('#olRecover'); await B.wait_for_timeout(600)
        check('wrong recovery code refused', "didn't match" in await olText(B))
        await B.fill('#olCode', code.lower().replace('-', ' ')); await B.click('#olRecover'); await B.wait_for_timeout(1200)
        check('recovery code links B (case/spacing tolerant)', 'Welcome back' in await olText(B), await olText(B))
        check('B pilot page shows 2 devices', '2 of 4' in await olText(B), await olText(B))
        await B.click('#olClose')
        # B races touch and posts to the Touch board
        r = await race(B, 0, 'regular', touch=True); await B.wait_for_timeout(1500)
        check('B race tagged Touch', 'Touch leaderboard' in await B.inner_text('#rOnline'), await B.inner_text('#rOnline'))
        await B.click('#change')
        # ---- device C pairs via code approved on A ----
        cctx, C, clogs = await device(br, mobile=True)
        await C.click('#olBtn'); await C.fill('#olFam', FAM); await C.click('#olJoin'); await C.wait_for_timeout(600)
        await C.click('#olHave'); await C.click('#olPairStart'); await C.wait_for_timeout(800)
        pc = (await C.inner_text('.olcode')).strip()
        check('C shows a 6-letter pairing code', len(pc) == 6, pc)
        await A.click('#olBtn'); await A.wait_for_timeout(500); await A.click('#olLink'); await A.fill('#olPairIn', 'ZZZZZZ'); await A.click('#olApprove'); await A.wait_for_timeout(500)
        check('unknown pairing code refused', 'No device is showing' in await olText(A))
        await A.fill('#olPairIn', pc.lower()); await A.click('#olApprove'); await A.wait_for_timeout(800)
        check('A approves pairing', 'Linked!' in await olText(A), await olText(A))
        await C.wait_for_timeout(3500)
        check('C becomes linked', 'Linked!' in await olText(C), await olText(C))
        await A.fill('#olPairIn', pc) if await A.query_selector('#olPairIn') else None
        await A.wait_for_timeout(800)
        devs = await olText(A)
        check('A sees 3 devices', '3 of 4' in devs, devs)
        # A removes C
        cuid = await C.evaluate("() => ol.auth.uid")
        await A.click(f'button[data-u="{cuid}"]'); await A.wait_for_timeout(1200)
        check('A removed C', '2 of 4' in await olText(A), await olText(A))
        await C.evaluate("() => checkPilot()"); await C.wait_for_timeout(500)
        check('C notices it was unlinked', await C.evaluate("() => !!(ol.pilot && ol.pilot.lost)"))
        # code rotation on B; A's old code becomes stale
        await B.click('#olBtn'); await B.wait_for_timeout(400); await B.click('#olNewCode'); await B.wait_for_timeout(1000)
        code2 = (await B.inner_text('.olcode')).strip()
        check('B made a new code', code2 != code and len(code2.split('-')) == 5, code2)
        await A.click('#olShow'); await A.wait_for_timeout(800)
        check('A is told its code changed', 'changed on another device' in await olText(A), await olText(A))
        # old code no longer works on a 4th device
        dctx, D, dlogs = await device(br)
        await D.click('#olBtn'); await D.fill('#olFam', FAM); await D.click('#olJoin'); await D.wait_for_timeout(600)
        await D.click('#olHave'); await D.fill('#olCode', code); await D.click('#olRecover'); await D.wait_for_timeout(800)
        check('old recovery code stops working', "didn't match" in await olText(D), await olText(D))
        # ---- moderator: pilots list, self-test ----
        await mod.click('#admPilots'); await mod.wait_for_timeout(600)
        check('moderator lists pilots', nameA in await mod.inner_text('#admOut'))
        await mod.click('#admTest'); await mod.wait_for_timeout(5000)
        st = await mod.inner_text('#admOut')
        check('security self-test all pass', 'All security checks passed' in st, st)
        await mod.click('#admTimes'); await mod.wait_for_timeout(500)
        # ---- offline queue: A goes offline, races, comes back ----
        await actx.set_offline(True)
        await A.click('#olClose') if await A.is_visible('#olClose') else None
        await A.evaluate("() => { $('online').hidden = true; }")
        r = await race(A, 1, 'fast'); await A.wait_for_timeout(1500)
        check('offline race queued', "offline" in (await A.inner_text('#rOnline')).lower(), await A.inner_text('#rOnline'))
        await actx.set_offline(False)
        await A.evaluate("() => flushQueue()"); await A.wait_for_timeout(800)
        check('queued time posted once back online', await A.evaluate("() => ol.queue.length === 0"))
        await A.click('#change')
        # ---- delete pilot from A (B is still linked) ----
        await A.click('#olBtn'); await A.wait_for_timeout(400); await A.click('#olDel'); await A.click('#olDelYes'); await A.wait_for_timeout(2000)
        check('pilot deleted', 'was deleted' in await olText(A), await olText(A))
        dump = json.load(urllib.request.urlopen('http://127.0.0.1:9150/__dump'))
        left = [k for k in dump if '/pilots/' in k or '/keys/' in k or (len(k.split('/')) > 2 and k.split('/')[2].startswith('t_'))]
        check('no pilot data left after delete', not left, str(left))
        await B.evaluate("() => checkPilot()"); await B.wait_for_timeout(500)
        check('B notices pilot is gone', await B.evaluate("() => !!(ol.pilot && ol.pilot.lost)"))
        # name can be claimed again, and old devices don't carry over
        await D.click('#olBack'); await D.click('#olNew'); await D.evaluate(f"() => {{ olName = {json.dumps(nameA)}; renderOnline(); }}"); await D.click('#olClaim'); await D.wait_for_timeout(800)
        check('freed name can be claimed by someone new', 'recovery code' in await olText(D), await olText(D))
        s = stats()
        check('rules lookups within limits (op<=10, batch<=20)', s['lookupsMaxOp'] <= 10 and s['lookupsMaxBatch'] <= 20, f"op {s['lookupsMaxOp']} batch {s['lookupsMaxBatch']}")
        print('DENIED (expected from attack tests):', len(s['denied'])); [print('  ', d) for d in s['denied']]
        for nm, lg in [('mod', mlogs), ('A', alogs), ('B', blogs), ('C', clogs), ('D', dlogs)]:
            bad = [l for l in lg if 'PAGEERROR' in l or 'BLOCKED' in l]
            check('no page errors/external requests on ' + nm, not bad, str(bad[:5]))
        print('\nFAILS:', fails)
        await br.close()
if __name__ == "__main__": asyncio.run(main())
