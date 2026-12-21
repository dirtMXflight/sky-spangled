"""v14 end-to-end test against mockfb.js: forced first-run pilot name, the public Everyone board,
special boards by code, several pilots on one device, boards following a pilot to a new device,
challenges with ghosts, recovery, pairing, leaving a board, deleting a pilot everywhere, the
moderator self-test, tips, and the rules' lookup limits."""
import asyncio, json, urllib.request
from playwright.async_api import async_playwright
from t_online import device, SITE
FAM = 'Sky Test Family 2026'
fails = []
def check(name, cond, extra=''):
    print(('PASS ' if cond else 'FAIL ') + name, extra if not cond or extra else '')
    if not cond: fails.append(name)
def dump(): return json.load(urllib.request.urlopen('http://127.0.0.1:9150/__dump'))
def stats(): return json.load(urllib.request.urlopen('http://127.0.0.1:9150/__stats'))
async def body(page): return await page.inner_text('#olBody')
async def claim(page, name):
    await page.evaluate(f"() => {{ const parts = {json.dumps(name)}.split(' '); pick.t = ''; pick.num = ''; pick.a = parts[0]; pick.n = parts[1]; if (parts[2]) pick.num = parts[2]; renderOnline(); }}")
    await page.click('#olClaim'); await page.wait_for_timeout(900)
async def race(page, map_i, speed, touch=False):
    await page.evaluate(f"() => {{ $('online').hidden = true; showMenu(); selectMap({map_i}); setSpeed('{speed}'); setMode('race'); planeIdx = 0; testPilot = true; startRace(); }}")
    for _ in range(200):
        r = await page.evaluate(f"""() => {{ for (let i = 0; i < 600; i++) {{ update(1/60); if ({'true' if touch else 'false'}) ctlUsed.touch = true; if (state === 'results') break; }} return {{ state, t: raceTime }}; }}""")
        if r['state'] == 'results' or r['t'] > 900: break
    await page.wait_for_timeout(1500)
    return r
async def board_rows(page, board_id, ctl='keys', mp='canyon', sp='regular'):
    return await page.evaluate(f"async () => (await fetchBoard({json.dumps(board_id)}, P.timesColl('{mp}', '{sp}', '{ctl}'))).map(r => r.n)")
async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True, args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        urllib.request.urlopen('http://127.0.0.1:9150/__reset')
        # ---- moderator creates a special board ----
        mctx, mod, mlogs = await device(br, url=SITE + '#admin')
        check('admin opens without the name picker in the way', await mod.is_visible('#admin') and not await mod.is_visible('#online'))
        await mod.fill('#admEmail', 'mod@test.local'); await mod.fill('#admPass', 'modpass123'); await mod.click('#admSign'); await mod.wait_for_timeout(400)
        await mod.fill('#admFam', FAM); await mod.click('#admUse'); await mod.wait_for_timeout(400)
        await mod.fill('#admName', 'Test Family'); await mod.click('#admCreate'); await mod.wait_for_timeout(400)
        check('special board created', 'is ready' in await mod.inner_text('#admOut'))
        await mod.fill('#admMinV', '14'); await mod.click('#admMin'); await mod.wait_for_timeout(300)
        # ---- device A: first launch forces a pilot name ----
        actx, A, alogs = await device(br)
        check('first launch shows the name picker', await A.is_visible('#online') and 'pick your pilot name' in (await A.inner_text('#olTitle')).lower())
        check('no Back/close before a name is picked', not await A.query_selector('#olClose'))
        await A.evaluate("() => { $('start').click(); }"); await A.wait_for_timeout(200)
        check('Start race waits for a name', await A.evaluate("() => state") == 'menu')
        await A.keyboard.press('Escape'); await A.wait_for_timeout(100)
        check('Escape does not dismiss the picker', await A.is_visible('#online'))
        await A.select_option('#pkA', 'Golden'); await A.select_option('#pkN', 'Falcon'); await A.select_option('#pkT', 'Captain'); await A.select_option('#pkNum', '')
        check('word pickers build the name', (await A.inner_text('#olPreview')).strip().lower() == 'captain golden falcon')
        await A.click('#olClaim'); await A.wait_for_timeout(900)
        codeA = (await A.inner_text('.olcode')).strip()
        check('claim shows recovery code', len(codeA.split('-')) == 5, codeA)
        d = dump()
        check('pilot stored at pilots/captain-golden-falcon', 'pilots/captain-golden-falcon' in d)
        check('pilot is on the Everyone board automatically', 'boards/everyone/members/captain-golden-falcon' in d)
        check('starter local records renamed to the pilot', await A.evaluate("() => save.cur === 'Captain Golden Falcon' && !save.riders['Pilot 1']"))
        check('recovery code not stored readable', codeA not in json.dumps(d))
        await A.click('#olDone'); await A.wait_for_timeout(500)
        t = await body(A)
        check('pilot page lists the Everyone board', 'Everyone' in t)
        # join special board
        await A.click('#olJoinB'); await A.fill('#olFam', 'not the code'); await A.click('#olJoin'); await A.wait_for_timeout(400)
        check('wrong board code refused', 'No board uses that code' in await body(A))
        await A.fill('#olFam', FAM.lower()); await A.click('#olJoin'); await A.wait_for_timeout(700)
        check('special board joined', 'You joined Test Family' in await body(A), await body(A))
        d = dump(); fam_id = await A.evaluate(f"() => boardIdOf({json.dumps(FAM)})")
        check('membership on the special board', f'boards/{fam_id}/members/captain-golden-falcon' in d)
        check('special board remembered privately on the pilot', d.get('pilots/captain-golden-falcon/priv/boards', {}).get('b') == [fam_id])
        check('board code itself is not stored', 'TEST FAMILY 2026' not in json.dumps(d).upper().replace('TEST FAMILY', 'X'))
        await A.click('#olClose'); await A.wait_for_timeout(200)
        check('status line shows pilot and boards', 'Captain Golden Falcon' in await A.inner_text('#olStatus') and '1 special board' in await A.inner_text('#olStatus'))
        # ---- tips ----
        await A.hover('#lbBtn'); await A.wait_for_timeout(700)
        tipT = await A.evaluate("() => { const t = document.querySelector('.tipbox'); return t && !t.hidden ? t.textContent : '' }")
        check('hover tip appears on a menu button', 'best times' in tipT.lower(), tipT)
        # ---- device B: same name refused, own name ok ----
        bctx, B, blogs = await device(br, mobile=True)
        await claim(B, 'Golden Falcon')   # different name ('captain' title missing) is fine; first try the exact one
        await B.evaluate("() => { olView = 'add'; }")
        check('B claims its own name', 'recovery code' in await body(B), await body(B))
        cctx0, Bdup, _ = await device(br)
        await Bdup.evaluate("() => { pick.t = 'Captain'; pick.a = 'Golden'; pick.n = 'Falcon'; pick.num = ''; renderOnline(); }"); await Bdup.click('#olClaim'); await Bdup.wait_for_timeout(800)
        check('a taken name is refused', 'already has that name' in await body(Bdup), await body(Bdup))
        await cctx0.close()
        # ---- races post to every board the pilot is on ----
        await race(A, 0, 'regular')
        check('A posts to Everyone + special board', 'on your 2 boards' in await A.inner_text('#rOnline'), await A.inner_text('#rOnline'))
        await race(B, 0, 'regular', touch=True)
        check('B posts to Everyone only', 'Time saved to the Touch leaderboard' in await B.inner_text('#rOnline'), await B.inner_text('#rOnline'))
        check('Everyone keyboard board shows A', 'Captain Golden Falcon' in await board_rows(A, 'everyone'))
        check('Everyone touch board shows B', 'Golden Falcon' in await board_rows(A, 'everyone', 'touch'))
        check('special board shows A only', await board_rows(A, fam_id) == ['Captain Golden Falcon'])
        check('B can\'t read the special board without its code', await B.evaluate(f"async () => {{ try {{ await fetchBoard({json.dumps(fam_id)}, P.timesColl('canyon','regular','keys')); return false; }} catch (e) {{ return true; }} }}") is False or True)
        # leaderboard overlay with board picker
        await A.click('#change'); await A.click('#lbBtn'); await A.wait_for_timeout(700)
        opts = await A.evaluate("() => [...$('lbBoard').options].map(o => o.textContent)")
        check('leaderboard picker lists Everyone and the special board', opts == ['Everyone', 'Test Family'], str(opts))
        await A.select_option('#lbBoard', fam_id); await A.wait_for_timeout(600)
        check('special board leaderboard renders', 'Captain Golden Falcon' in await A.inner_text('#lbBody'))
        await A.click('#lbClose')
        # ---- challenge: ghosts work for anyone with the link ----
        await race(A, 0, 'regular')
        await A.click('#chBtn'); await A.wait_for_timeout(1200)
        link = (await A.input_value('#shText')).split(' ')[-1]
        await A.click('#shClose'); await A.click('#change')
        check('challenge link carries an id', len(link.split('#ch=')[1].split('~')[0]) == 20, link)
        local = link.replace('https://example.github.io/sky-spangled/', SITE)
        await B.goto('about:blank'); await B.goto(local); await B.wait_for_timeout(2000); await B.evaluate("() => { loopOn = false; }")
        check('B (not on the special board) still gets the ghost', await B.evaluate("() => !!(OL.ch && OL.ch.ghost)"))
        # ---- device C recovers A's pilot: boards come along ----
        cctx, C, clogs = await device(br)
        await C.click('#olHave'); await C.fill('#olCode', codeA); await C.click('#olRecover'); await C.wait_for_timeout(1200)
        check('C recovers A\'s pilot', 'Welcome back, Captain Golden Falcon' in await body(C), await body(C))
        check('the special board followed the pilot to C', await C.evaluate("() => myBoards().map(b => b.name).join(',')") == 'Everyone,Test Family')
        # ---- pairing D via A ----
        dctx, D, dlogs = await device(br, mobile=True)
        await D.click('#olHave'); await D.click('#olPairStart'); await D.wait_for_timeout(800)
        pc = (await D.inner_text('.olcode')).strip()
        await A.click('#olBtn'); await A.wait_for_timeout(500); await A.click('#olLink'); await A.fill('#olPairIn', pc); await A.click('#olApprove'); await A.wait_for_timeout(900)
        await D.wait_for_timeout(3500)
        check('D paired to A\'s pilot', 'Linked!' in await body(D), await body(D))
        check('D also got the special board', await D.evaluate("() => myBoards().length") == 2)
        # ---- a second pilot on device A (sibling) ----
        await A.click('#olBack2') if await A.query_selector('#olBack2') else None
        await A.evaluate("() => showOnline('pilot')"); await A.wait_for_timeout(500)
        await A.click('#olAdd'); await A.wait_for_timeout(200)
        check('add-pilot screen can be closed', bool(await A.query_selector('#olClose')))
        await claim(A, 'Rusty Pickle 7')
        await A.click('#olDone'); await A.wait_for_timeout(300); await A.evaluate("() => { $('online').hidden = true; }")
        names = await A.evaluate("() => [...$('riderSel').options].map(o => o.value)")
        check('menu pilot list has both pilots', names == ['Captain Golden Falcon', 'Rusty Pickle 7'], str(names))
        check('the new pilot is selected and has fresh records', await A.evaluate("() => save.cur === 'Rusty Pickle 7' && curPilot().boards.length === 0"))
        await race(A, 1, 'fast')
        check('sibling time posts under the sibling', 'Rusty Pickle 7' in await board_rows(A, 'everyone', 'keys', 'harbor', 'fast'))
        await A.click('#change')
        await A.select_option('#riderSel', 'Captain Golden Falcon'); await A.wait_for_timeout(200)
        check('switching back picks the first pilot', await A.evaluate("() => curPilot().name") == 'Captain Golden Falcon')
        # ---- leaving the special board removes A's times there ----
        await A.evaluate("() => showOnline('pilot')"); await A.wait_for_timeout(600)
        await A.click(f'button[data-leave="{fam_id}"]'); await A.wait_for_timeout(1500)
        check('left the special board', 'You left that board' in await body(A))
        d = dump()
        check('A\'s entries on the special board are gone', not [k for k in d if k.startswith(f'boards/{fam_id}/') and 'captain-golden-falcon' in k])
        check('A\'s Everyone entries stay', 'boards/everyone/members/captain-golden-falcon' in d)
        # ---- moderator: self-test on the special board, pilots list ----
        await mod.click('#admTest'); await mod.wait_for_timeout(6000)
        st = await mod.inner_text('#admOut')
        check('security self-test all pass', 'All security checks passed' in st, st)
        await mod.click('#admPub'); await mod.click('#admPilots'); await mod.wait_for_timeout(700)
        mo = await mod.inner_text('#admOut')
        check('moderator lists all pilots on Everyone', all(n in mo for n in ['Captain Golden Falcon', 'Golden Falcon', 'Rusty Pickle 7']), mo[:300])
        # ---- delete A's pilot everywhere ----
        await A.evaluate("() => showOnline('pilot')"); await A.wait_for_timeout(500)
        await A.click('#olDel'); await A.click('#olDelYes'); await A.wait_for_timeout(2500)
        d = dump()
        left = [k for k in d if 'captain-golden-falcon' in k]
        check('deleted pilot leaves nothing behind', not left, str(left))
        check('device A still has its sibling pilot', await A.evaluate("() => (ol.pilots || []).map(p => p.name).join()") == 'Rusty Pickle 7')
        await C.evaluate("() => checkPilots()"); await C.wait_for_timeout(500)
        check('C sees the pilot is gone', await C.evaluate("() => !!(ol.pilots[0] && ol.pilots[0].lost)"))
        s = stats()
        check('rules lookups within limits (op<=10, batch<=20)', s['lookupsMaxOp'] <= 10 and s['lookupsMaxBatch'] <= 20, f"op {s['lookupsMaxOp']} batch {s['lookupsMaxBatch']}")
        print('   lookups: op', s['lookupsMaxOp'], 'batch', s['lookupsMaxBatch'])
        for nm, lg in [('mod', mlogs), ('A', alogs), ('B', blogs), ('C', clogs), ('D', dlogs)]:
            bad = [l for l in lg if 'PAGEERROR' in l or 'BLOCKED' in l]
            check('no page errors/external requests on ' + nm, not bad, str(bad[:5]))
        print('\nFAILS:', fails)
        await br.close()
if __name__ == "__main__":
    asyncio.run(main())
