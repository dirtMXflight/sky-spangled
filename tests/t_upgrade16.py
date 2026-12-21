"""v16 moves Sky Spangled's online code onto the shared online_core.js. This proves nothing changed for players.

  1. Upgrade: a device that played v15 (two sibling pilots, a special board, local records, a pending
     offline time) opens v16. Same pilots, same current pilot, same boards, records kept, the queued
     time posts, and no name picker.
  2. Old challenge link: a link (with a ghost) made in v15 loads its ghost in v16.
  3. Screens: every online screen, the status line, every tip, the leaderboard, privacy notice and
     moderator page, captured in v15 and v16 with the same state. Text must match (codes and names
     normalized), and the overlay card screenshots must match closely.
v15 and v16 are served from the same address (/v15.html and /index.html), as an upgrade would see them."""
import asyncio, json, re, urllib.request, io
from playwright.async_api import async_playwright
from PIL import Image, ImageChops
from t_online import device
from t_online14 import race, board_rows

V15 = 'http://127.0.0.1:9160/v15.html'
V16 = 'http://127.0.0.1:9160/index.html'
FAM = 'Upgrade Test Board 2026'
fails = []
def check(name, cond, extra=''):
    print(('PASS ' if cond else 'FAIL ') + name, '' if cond else str(extra)[:900])
    if not cond: fails.append(name)
def dump(): return json.load(urllib.request.urlopen('http://127.0.0.1:9150/__dump'))
def bad(logs): return [l for l in logs if 'PAGEERROR' in l or 'BLOCKED' in l]

async def claim(page, a, n, num):
    await page.evaluate(f"() => {{ pick.t = ''; pick.a = '{a}'; pick.n = '{n}'; pick.num = '{num}'; renderOnline(); }}")
    await page.click('#olClaim'); await page.wait_for_timeout(900)

async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True, args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        urllib.request.urlopen('http://127.0.0.1:9150/__reset')
        mctx, mod, _ = await device(br, url=V16 + '#admin')
        await mod.fill('#admEmail', 'mod@test.local'); await mod.fill('#admPass', 'modpass123'); await mod.click('#admSign'); await mod.wait_for_timeout(400)
        await mod.fill('#admFam', FAM); await mod.click('#admUse'); await mod.wait_for_timeout(300)
        await mod.fill('#admName', 'Upgrade Board'); await mod.click('#admCreate'); await mod.wait_for_timeout(400)

        # ---------- 1. a device that played v15 ----------
        ctx, page, logs = await device(br, url=V15)
        await claim(page, 'Brave', 'Moose', '21'); await page.click('#olDone'); await page.wait_for_timeout(300)
        await page.click('#olJoinB'); await page.fill('#olFam', FAM); await page.click('#olJoin'); await page.wait_for_timeout(700)
        await page.evaluate("() => showOnline('add')"); await claim(page, 'Zippy', 'Otter', '22'); await page.click('#olDone'); await page.wait_for_timeout(300)
        await page.evaluate("() => { $('online').hidden = true; }")
        await race(page, 0, 'regular')                                   # Zippy Otter 22 has a real time and records
        old_challenge_link = None
        await page.click('#chBtn'); await page.wait_for_timeout(1500)
        old_challenge_link = (await page.input_value('#shText')).split(' ')[-1]
        await page.click('#shClose'); await page.click('#change')
        await page.select_option('#riderSel', 'Brave Moose 21'); await page.wait_for_timeout(200)
        # a time set while offline, still waiting in the queue (as v15 would leave it)
        await page.evaluate("() => { ol.queue.push({ pid: 'brave-moose-21', coll: 't_harbor_fast_touch', t: 99000, pen: 0, pl: 'racer', d: today() }); olWrite(); save.riders['Brave Moose 21'].unlockMark = 'kept'; writeSave(); }")
        before = await page.evaluate("""() => ({ pilots: ol.pilots.map(p => [p.id, p.name, p.gid, p.boards.map(b => b.id).join()]), cur: save.cur, uid: ol.auth.uid,
                                              riders: Object.keys(save.riders).sort(), recs: JSON.stringify(save.riders['Zippy Otter 22']), mark: save.riders['Brave Moose 21'].unlockMark, q: ol.queue.length })""")
        check('v15 setup: 2 pilots, 1 special board, a queued time', len(before['pilots']) == 2 and before['pilots'][0][3] and before['q'] == 1, before)
        await page.goto(V16); await page.wait_for_timeout(1500)
        await page.evaluate("() => { loopOn = false; }")
        for _ in range(40):   # the start-up sign-in, pilot check and queue flush run in the background
            if await page.evaluate("() => OL.status === 'ready' && ol.queue.length === 0"): break
            await page.wait_for_timeout(250)
        after = await page.evaluate("""() => ({ pilots: ol.pilots.map(p => [p.id, p.name, p.gid, p.boards.map(b => b.id).join()]), cur: save.cur, uid: ol.auth.uid,
                                             riders: Object.keys(save.riders).sort(), recs: JSON.stringify(save.riders['Zippy Otter 22']), mark: save.riders['Brave Moose 21'].unlockMark, q: ol.queue.length,
                                             picker: !$('online').hidden, v: GAME_VERSION, opts: [...$('riderSel').options].map(o => o.value) })""")
        check('v16 opens with no name picker', not after['picker'] and after['v'] == 'v16')
        check('same pilots, ids, generations and boards', after['pilots'] == before['pilots'], (before['pilots'], after['pilots']))
        check('same current pilot and device sign-in', after['cur'] == before['cur'] and after['uid'] == before['uid'])
        check('local records kept for every pilot', after['riders'] == before['riders'] and after['recs'] == before['recs'] and after['mark'] == 'kept')
        check('pilot list in the menu unchanged', after['opts'] == ['Brave Moose 21', 'Zippy Otter 22'], after['opts'])
        check('the queued v15 time posted from v16', after['q'] == 0 and 'boards/everyone/t_harbor_fast_touch/brave-moose-21' in dump(), after['q'])
        fam_id = await page.evaluate(f"() => boardIdOf({json.dumps(FAM)})")
        check('the queued time also reached the special board', f'boards/{fam_id}/t_harbor_fast_touch/brave-moose-21' in dump())
        await race(page, 1, 'fast')
        check('v16 posts a new time for the upgraded pilot', 'Brave Moose 21' in await board_rows(page, 'everyone', 'keys', 'harbor', 'fast'))
        check('no page errors during the upgrade', not bad(logs), bad(logs)[:5])
        await ctx.close()

        # ---------- 2. an old (v15) challenge link opened in v16 ----------
        check('v15 made a challenge link with an id', bool(re.search(r'#ch=[A-Za-z0-9]{20}~canyon~regular~', old_challenge_link or '')), old_challenge_link)
        link16 = re.sub(r'^https?://[^#]*', V16, old_challenge_link)
        ctx, page, logs = await device(br, url=link16)
        await page.wait_for_timeout(2000)
        await claim(page, 'Lucky', 'Penguin', '23'); await page.click('#olDone'); await page.wait_for_timeout(300)
        await page.evaluate("() => { $('online').hidden = true; }")
        r = await page.evaluate("() => ({ ch: OL.ch && { map: OL.ch.map, sp: OL.ch.sp, name: OL.ch.name, ghost: !!OL.ch.ghost, n: OL.ch.ghost ? OL.ch.ghost.length : 0 }, banner: $('chBanner').innerText })")
        check('old link: challenge loaded with its ghost', r['ch'] and r['ch']['ghost'] and r['ch']['name'] == 'Zippy Otter 22' and r['ch']['n'] % 7 == 0, r)
        check('old link: banner shows the challenger', 'Zippy Otter 22' in r['banner'] and 'ghost' in r['banner'].lower(), r['banner'])
        await page.click('#chGo'); await page.wait_for_timeout(500)
        await page.evaluate("() => { loopOn = false; for (let i = 0; i < 400; i++) update(1/60); draw(); }")
        check('old link: the ghost flies in the race', await page.evaluate("() => !!(ghost.mesh && ghost.mesh.visible)"))
        check('no page errors with the old link', not bad(logs), bad(logs)[:5])
        await ctx.close()

        # ---------- 3. every online screen, v15 against v16 ----------
        NORM = [(r'\b[A-Z]{3,6}(-[A-Z]{3,6}){3}-\d{2}\b', 'CODE'), (r'\b[A-HJ-NP-Z2-9]{6}\b', 'PAIR'),
                (r'Sky Spangled v1[56]', 'Sky Spangled vNN'), (r'v1[56]\b', 'vNN'), (r'\b(15|16)\b(?= now see)', 'NN')]
        def norm(s):
            for a, b in NORM: s = re.sub(a, b, s)
            return re.sub(r'[ \t]+', ' ', s).strip()
        async def capture(url, who, size):
            ctx = await br.new_context(viewport=size, device_scale_factor=1)
            pg = await ctx.new_page()
            await pg.goto(url); await pg.wait_for_timeout(2000); await pg.evaluate("() => { loopOn = false; }")
            shots, texts = {}, {}
            async def grab(key):
                await pg.wait_for_timeout(250)
                texts[key] = norm(await pg.evaluate("() => ($('olTitle') ? $('olTitle').innerText + '\\n' : '') + $('olBody').innerText"))
                texts[key + ' tips'] = norm('\n'.join(await pg.evaluate("() => [...$('olBody').querySelectorAll('[data-tip]')].map(e => e.textContent.trim() + ' = ' + e.getAttribute('data-tip'))")))
                await pg.evaluate("() => document.querySelectorAll('#olBody .olcode').forEach(e => { e.textContent = 'TIGER-MAPLE-ROCKET-OCEAN-42'; })")   # codes are random: same text in both
                card = pg.locator('#online .card')
                if await card.count(): shots[key] = await card.screenshot()
            # deterministic picker so both versions show the same name
            await pg.evaluate("() => { pick.t = 'Captain'; pick.a = 'Golden'; pick.n = 'Falcon'; pick.num = ''; renderOnline(); }")
            await grab('welcome')
            await pg.click('#olHave'); await grab('have')
            await pg.click('#olPairStart'); await pg.wait_for_timeout(700); await grab('pairwait'); await pg.click('#olBack')
            await pg.evaluate("() => showOnline('welcome')"); await pg.evaluate(f"() => {{ pick.t = ''; pick.a = '{who[0]}'; pick.n = '{who[1]}'; pick.num = '{who[2]}'; renderOnline(); }}")
            await pg.click('#olClaim'); await pg.wait_for_timeout(900); await grab('code')
            await pg.click('#olDone'); await grab('pilot')
            await pg.click('#olJoinB'); await grab('joinboard')
            await pg.evaluate("() => showOnline('pilot')"); await pg.click('#olShow'); await grab('showcode')
            await pg.evaluate("() => showOnline('pilot')"); await pg.click('#olLink'); await grab('linkdev')
            await pg.evaluate("() => showOnline('pilot')"); await pg.click('#olAdd'); await pg.evaluate("() => { pick.t = 'Captain'; pick.a = 'Golden'; pick.n = 'Falcon'; pick.num = ''; renderOnline(); }"); await grab('add')
            await pg.evaluate("() => showOnline('pilot')"); await pg.click('#olDel'); await grab('del')
            await pg.evaluate("() => { closeOnline(); }")
            texts['status'] = norm(await pg.inner_text('#olStatus'))
            texts['tips'] = norm('\n'.join(sorted(set(await pg.evaluate("() => [...document.querySelectorAll('[data-tip]')].filter(e => !e.closest('#olBody')).map(e => (e.id || e.textContent.trim().slice(0, 20)) + ' = ' + e.getAttribute('data-tip'))")))))
            await pg.click('#lbBtn'); await pg.wait_for_timeout(900)
            texts['leaderboard'] = norm(await pg.inner_text('#board'))
            await pg.evaluate("() => { $('board').hidden = true; $('privacy').hidden = false; }")
            texts['privacy'] = norm(await pg.inner_text('#privacy'))
            await pg.evaluate("() => { $('privacy').hidden = true; }")
            # a second, offline-feeling screen: a fresh device with no network shows the offline welcome
            await ctx.close()
            ctx = await br.new_context(viewport=size); pg = await ctx.new_page()
            await pg.goto(url + '#admin'); await pg.wait_for_timeout(1500); await pg.evaluate("() => { loopOn = false; }")
            texts['admin'] = norm(await pg.inner_text('#admin'))
            await ctx.close()
            return texts, shots
        added_tips = set()
        for size, tag in [({'width': 1280, 'height': 800}, 'desktop'), ({'width': 390, 'height': 844}, 'phone')]:
            t15, s15 = await capture(V15, ('Rusty', 'Banjo', '31' if tag == 'desktop' else '41'), size)
            t16, s16 = await capture(V16, ('Rusty', 'Banjo', '32' if tag == 'desktop' else '42'), size)
            for k in t15:
                nm = lambda s: re.sub(r'(?i)rusty banjo \d\d', 'NAME', s)
                a, b = nm(t15[k]), nm(t16[k])
                if k.endswith('tips') and a != b:
                    # tips may only be added: every v15 tip must still be there word for word
                    sa, sb = set(filter(None, a.split('\n'))), set(filter(None, b.split('\n')))
                    check(f'{tag} v15 tips all kept: {k}', sa <= sb, sorted(sa - sb))
                    if sb - sa: added_tips.update(sb - sa)
                elif a == b: check(f'{tag} text same: {k}', True)
                else:
                    al, bl = a.split('\n'), b.split('\n')
                    diff = [('v15: ' + x, 'v16: ' + y) for x, y in zip(al, bl) if x != y][:4] + ([('lines', len(al), len(bl))] if len(al) != len(bl) else [])
                    check(f'{tag} text same: {k}', False, diff)
            for k in s15:
                if k not in s16: check(f'{tag} screenshot exists in v16: {k}', False); continue
                i15, i16 = Image.open(io.BytesIO(s15[k])).convert('RGB'), Image.open(io.BytesIO(s16[k])).convert('RGB')
                if i15.size != i16.size:
                    check(f'{tag} screenshot same size: {k}', False, (i15.size, i16.size)); i16.save(f'/tmp/up16_{tag}_{k}.png'); i15.save(f'/tmp/up15_{tag}_{k}.png'); continue
                d = ImageChops.difference(i15, i16).convert('L').point(lambda v: 255 if v > 40 else 0)
                pct = 100 * sum(1 for v in d.getdata() if v) / (i15.size[0] * i15.size[1])
                if pct >= 1.0: i15.save(f'/tmp/up15_{tag}_{k}.png'); i16.save(f'/tmp/up16_{tag}_{k}.png')
                check(f'{tag} screenshot matches: {k} ({pct:.2f}% pixels differ)', pct < 1.0)
        print('   tips added in v16 (buttons that had none):', sorted(added_tips))
        print('\nFAILS:', fails)
        await br.close()
asyncio.run(main())
