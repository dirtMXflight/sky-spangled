"""v15: Sky Spangled and Dust Devil MX on the same web address.

Both games are served from one origin (http://127.0.0.1:9160/ for Sky, /dd/ for Dust Devil), so they
share localStorage exactly as they do under dirtmxflight.github.io. Checks:
  1. a rider claimed in Dust Devil (with a dd_ time and a chd challenge) shows up in Sky with no picker,
     posts a Sky time, and deleting it from Sky leaves nothing in either game;
  2. Dust Devil's saved state is never written by Sky (byte-identical before and after);
  3. Dust Devil still imports a pilot claimed in Sky v15 on that same origin;
  4. a different device sign-in imports nothing;
  5. malformed or hostile Dust Devil JSON is ignored with no errors;
  6. every delete path stays within the rules' lookup limits (op <= 10, batch <= 20)."""
import asyncio, json, sys, urllib.request
from playwright.async_api import async_playwright
from common import device, race, board_rows, browser, SITE, DD_SITE, MOCK

SKY = SITE
DD = DD_SITE
DD_KEY = 'dustdevilmx.online.v1'
fails = []
def check(name, cond, extra=''):
    print(('PASS ' if cond else 'FAIL ') + name, '' if cond else str(extra)[:600])
    if not cond: fails.append(name)
def dump(): return json.load(urllib.request.urlopen(MOCK + '/__dump'))
def stats(): return json.load(urllib.request.urlopen(MOCK + '/__stats'))
def bad(logs): return [l for l in logs if 'PAGEERROR' in l or 'BLOCKED' in l]
async def dd_raw(page): return await page.evaluate(f"() => localStorage.getItem('{DD_KEY}')")

async def main():
    async with async_playwright() as p:
        br = await browser(p)
        urllib.request.urlopen(MOCK + '/__reset')

        # ---------- 1. a Dust Devil rider, claimed through Dust Devil itself on this device ----------
        ctx, page, logs = await device(br, url=DD)
        check('Dust Devil asks for a name first', await page.is_visible('#online'))
        await page.evaluate("() => { pick.t = ''; pick.a = 'Frosty'; pick.n = 'Walrus'; pick.num = '12'; renderOnline(); }")
        await page.click('#olClaim'); await page.wait_for_timeout(1000)
        seeded = await page.evaluate("""async () => {
          const s = await anonSession(), me = curPilot(), d = today(), cid = randId(20);
          // one Dust Devil best time and one Dust Devil challenge, as the game itself would write them
          await fsCommit(s, [wCreate(P.time('everyone', 'dd_pine_regular_keys', me.id), { n: me.name, g: me.gid, t: 120000, pl: 'bike', d, v: 9 })]);
          await fsCommit(s, [wCreate('chd/' + cid, { by: me.id, n: me.name, trk: 'pine', sp: 'regular', pl: 'bike', ctl: 'keys', t: 120000, g: '2:', d, v: 9 })]);
          ol.myCh.push(cid); olWrite();
          return { pid: me.id, name: me.name, cid, uid: s.uid }; }""")
        d = dump()
        check('seed: Dust Devil time and challenge exist', f"boards/everyone/dd_pine_regular_keys/{seeded['pid']}" in d and f"chd/{seeded['cid']}" in d)
        check('seed: no Sky save on this device yet', await page.evaluate("() => localStorage.getItem('skyspangled.online.v1')") is None)
        before = await dd_raw(page)

        await page.goto(SKY); await page.wait_for_timeout(2000); await page.evaluate("() => { loopOn = false; }")
        check('Sky shows no name picker for the Dust Devil rider', not await page.is_visible('#online'))
        check('the Dust Devil rider is the current Sky pilot', await page.evaluate("() => hasPilot() && curPilot().name") == seeded['name'])
        check('Sky adopted the same device sign-in', await page.evaluate("() => ol.auth && ol.auth.uid") == seeded['uid'])
        check('imported pilot gets its own local records', await page.evaluate(f"() => !!save.riders[{json.dumps(seeded['name'])}] && save.cur === {json.dumps(seeded['name'])}"))
        check('Dust Devil queue and challenges are not copied as Sky\'s own', await page.evaluate("() => ol.myCh.length === 0 && ol.queue.length === 0"))
        await race(page, 0, 'regular')
        check('the imported pilot posts a Sky time', seeded['name'] in await board_rows(page, 'everyone'), await page.inner_text('#rOnline'))
        check('Sky posted no Dust Devil times', [k for k in dump() if '/dd_' in k] == [f"boards/everyone/dd_pine_regular_keys/{seeded['pid']}"])
        check('Dust Devil save byte-identical after Sky import and race', await dd_raw(page) == before)

        # ---------- 3. Dust Devil still imports a pilot claimed in Sky v15 on this origin ----------
        await page.click('#change') if await page.is_visible('#change') else None
        await page.evaluate("() => showOnline('add')"); await page.wait_for_timeout(300)
        await page.evaluate("() => { pick.t = ''; pick.a = 'Neon'; pick.n = 'Otter'; pick.num = '33'; renderOnline(); }")
        await page.click('#olClaim'); await page.wait_for_timeout(1000)
        await page.click('#olDone'); await page.wait_for_timeout(200)
        check('Sky: second pilot claimed on the shared sign-in', await page.evaluate("() => ol.pilots.map(p => p.name).join()") == seeded['name'] + ',Neon Otter 33')
        before = await dd_raw(page)
        await page.goto(DD); await page.wait_for_timeout(2000); await page.evaluate("() => { loopOn = false; }")
        check('Dust Devil imports the pilot claimed in Sky v15', 'Neon Otter 33' in await page.evaluate("() => ol.pilots.map(p => p.name).join()"))
        await page.goto(SKY); await page.wait_for_timeout(2000); await page.evaluate("() => { loopOn = false; }")
        dd_now = await dd_raw(page)   # Dust Devil wrote its own save just now (that's its business); Sky must not change it from here on

        # ---------- delete the Dust Devil rider from Sky: nothing left in either game ----------
        await page.evaluate(f"() => {{ save.cur = {json.dumps(seeded['name'])}; writeSave(); showOnline('pilot'); }}"); await page.wait_for_timeout(500)
        await page.click('#olDel'); await page.wait_for_timeout(200)
        check('delete screen says it removes times in every game', 'every game' in await page.inner_text('#olBody'), await page.inner_text('#olBody'))
        await page.click('#olDelYes'); await page.wait_for_timeout(6000)
        d = dump()
        pid = seeded['pid']
        left = [k for k in d if pid in k or k == 'chd/' + seeded['cid'] or (k.startswith('keys/') and d[k].get('p') == pid)]
        check('deleted from Sky: nothing left in t_, dd_, ch/, chd/, members, keys, links or priv', not left, left)
        check('the Sky-claimed pilot is untouched', 'pilots/neon-otter-33' in d and 'boards/everyone/members/neon-otter-33' in d)
        check('Dust Devil save byte-identical after the delete', await dd_raw(page) == dd_now)
        check('no page errors in the shared-origin run', not bad(logs), bad(logs)[:5])
        await ctx.close()

        # ---------- 4. a different device sign-in imports nothing ----------
        ctx, page, logs = await device(br, url=SKY)
        await page.evaluate("() => { pick.t = ''; pick.a = 'Lucky'; pick.n = 'Badger'; pick.num = '5'; renderOnline(); }")
        await page.click('#olClaim'); await page.wait_for_timeout(1000)
        other = await page.evaluate(f"""async () => {{
          // play Dust Devil with its OWN anonymous sign-in and a rider claimed there
          const S = await signUpAnon(), nm = 'Spicy Gator 77', pid = pilotId(nm), code = genCode(), h = keyHashOf(code), gid = randId(16), d = today();
          await fsCommit(S, [wCreate(P.pilot(pid), {{ name: nm, gid, n: 1, lu: S.uid, created: d, seen: d }}), wCreate(P.link(pid, S.uid), {{ k: h, g: gid, d, dv: 'computer' }}),
            wCreate(P.key(h), {{ p: pid, g: gid }}), wSet(P.priv(pid), {{ h }})]);
          localStorage.setItem('{DD_KEY}', JSON.stringify({{ v: 2, auth: {{ uid: S.uid, refresh: S.refresh }}, pilots: [{{ id: pid, name: nm, gid, code, h, boards: [] }}], queue: [], myCh: [] }}));
          return {{ uid: S.uid, mine: ol.auth.uid }}; }}""")
        await page.reload(); await page.wait_for_timeout(2000); await page.evaluate("() => { loopOn = false; }")
        check('uids differ: nothing imported', await page.evaluate("() => ol.pilots.map(p => p.name).join()") == 'Lucky Badger 5')
        check('uids differ: Sky keeps its own sign-in', await page.evaluate("() => ol.auth.uid") == other['mine'] and other['mine'] != other['uid'])
        await ctx.close()

        # ---------- 5. malformed or hostile Dust Devil saves are ignored ----------
        hostile = [
            '{not json', 'null', '42', '"text"', '[]', json.dumps({'v': 'two'}),
            json.dumps({'v': 2, 'auth': {'uid': 5, 'refresh': []}, 'pilots': [{'id': 'x', 'name': 'y'}]}),
            json.dumps({'v': 1, 'auth': {'uid': 'u', 'refresh': 'r'}, 'pilots': []}),
            json.dumps({'v': 2, 'auth': 'nope', 'pilots': 'nope', 'myCh': 'nope', 'queue': {}}),
            json.dumps({'v': 2, 'pilots': [{'id': 'a'}] * 100000, 'myCh': ['x' * 20] * 100000}),
            json.dumps({'v': 2, 'auth': {'uid': 'u' * 129, 'refresh': 'r'}}),
            json.dumps({'__proto__': {'polluted': True}, 'v': 2, 'auth': {'uid': 'u', 'refresh': 'r'}, 'pilots': [{'__proto__': {'x': 1}}]}),
        ]
        ctx, page, logs = await device(br, url=SKY)
        for i, raw in enumerate(hostile):
            await page.evaluate(f"() => {{ localStorage.clear(); localStorage.setItem('{DD_KEY}', {json.dumps(raw)}); }}")
            await page.reload(); await page.wait_for_timeout(1200)
            r = await page.evaluate("() => ({ n: (ol.pilots || []).length, picker: !$('online').hidden, pol: ({}).polluted === true, x: ({}).x === 1 })")
            check(f'hostile save #{i} ignored (no pilots, picker shown)', r['n'] == 0 and r['picker'] and not r['pol'] and not r['x'], r)
        # valid sign-in but hostile pilots: HTML names, wrong types, bad ids, odd boards, bad challenge ids
        sid = await page.evaluate("async () => { const S = await signUpAnon(); return { uid: S.uid, refresh: S.refresh }; }")
        evil = {'v': 2, 'auth': sid, 'myCh': ['../pilots/x', '<img src=x onerror=alert(1)>', 'A' * 25, 'short', 'GOODchallengeId12345'], 'pilots': [
            {'id': 'golden-falcon', 'name': '<img src=x onerror=alert(1)>', 'gid': 'A' * 16},
            {'id': 'golden-falcon', 'name': 'Golden Falcon', 'gid': 5},
            {'id': 'not-it', 'name': 'Golden Falcon', 'gid': 'B' * 16},
            {'id': 'golden-falcon', 'name': 'Golden Falcon', 'gid': 'C' * 16, 'code': {'x': 1}, 'h': '<b>', 'lost': 'yes',
             'boards': [{'id': '../../x', 'name': 'evil'}, {'id': 'f' * 32, 'name': '<script>x</script>' * 9}, 'str', None] + [{'id': 'e' * 32}] * 5000},
        ]}
        await page.evaluate(f"() => {{ localStorage.clear(); localStorage.setItem('{DD_KEY}', {json.dumps(json.dumps(evil))}); }}")
        await page.reload(); await page.wait_for_timeout(1500)
        r = await page.evaluate("() => ({ ps: ol.pilots, ch: (typeof ddSaved === 'function' ? ddSaved() : olReadOther('dustdevilmx.online.v1')).myCh, opts: [...$('riderSel').options].map(o => o.textContent) })")
        ok_p = r['ps'] and len(r['ps']) == 1 and r['ps'][0]['name'] == 'Golden Falcon' and r['ps'][0]['gid'] == 'C' * 16
        check('only the one well-formed pilot is imported', ok_p, r['ps'])
        if ok_p:
            q = r['ps'][0]
            # lost must come back a real boolean, not the save's 'yes'. It may already be true: the start-up pilot
            # check marks this made-up pilot lost once the server says it doesn't exist (sooner on a fast machine)
            check('its bad fields are cleaned (code, h, lost, boards)', q['code'] is None and q['h'] is None and isinstance(q['lost'], bool)
                  and len(q['boards']) <= 8 and all(len(b['id']) == 32 for b in q['boards']) and all(len(b['name']) <= 40 for b in q['boards']), q)
        check('only well-formed challenge ids are kept', r['ch'] == ['GOODchallengeId12345'], r['ch'])
        check('no HTML reached the page', '<img' not in await page.evaluate("() => document.body.innerHTML.replace(/data-tip=\"[^\"]*\"/g, '')"))
        check('no page errors with hostile saves', not bad(logs), bad(logs)[:5])
        await ctx.close()

        # ---------- 6. moderator delete and cleanup cover both games ----------
        mctx, mod, mlogs = await device(br, url=SKY + '#admin')
        await mod.fill('#admEmail', 'mod@test.local'); await mod.fill('#admPass', 'modpass123'); await mod.click('#admSign'); await mod.wait_for_timeout(500)
        mk = '''async (nm) => {
          const S = await signUpAnon(), pid = pilotId(nm), code = genCode(), h = keyHashOf(code), gid = randId(16), d = today(), cid = randId(20);
          await fsCommit(S, [wCreate(P.pilot(pid), { name: nm, gid, n: 1, lu: S.uid, created: d, seen: d }), wCreate(P.link(pid, S.uid), { k: h, g: gid, d, dv: 'computer' }),
            wCreate(P.key(h), { p: pid, g: gid }), wSet(P.priv(pid), { h })]);
          await fsCommit(S, [wCreate(P.member('everyone', pid), { n: nm, g: gid, d })]);
          await fsCommit(S, [wCreate(P.time('everyone', 't_lake_mega_touch', pid), { n: nm, g: gid, t: 60000, pen: 0, pl: 'racer', d, v: 15 })]);
          await fsCommit(S, [wCreate(P.time('everyone', 'dd_town_mega_touch', pid), { n: nm, g: gid, t: 60000, pl: 'quad', d, v: 9 })]);
          await fsCommit(S, [wCreate('chd/' + cid, { by: pid, n: nm, trk: 'town', sp: 'mega', pl: 'quad', ctl: 'touch', t: 60000, g: '2:', d, v: 9 })]);
          // plus a Sky challenge dated long ago (older than the 60-day cut)
          const oldId = randId(20);
          await fsCommit(S, [wCreate('ch/' + oldId, { by: pid, n: nm, map: 'canyon', sp: 'regular', pl: 'racer', ctl: 'keys', t: 100000, pen: 0, g: '1:', d: '2020-01-01', v: 1 })]);
          return { pid, cid, oldId }; }'''
        a = await mod.evaluate(mk, 'Mighty Moose 8')
        await mod.evaluate(f"async () => admDeletePilot(await modSession(), {json.dumps(a['pid'])})")
        d = dump()
        check('moderator delete removes t_ and dd_ times and membership', not [k for k in d if k.startswith('boards/') and a['pid'] in k])
        # orphans: a pilot whose pilot document vanished leaves t_/dd_ times and a chd challenge behind; an old ch/ challenge too
        b = await mod.evaluate(mk, 'Tiny Yeti 9')
        await mod.evaluate(f"""async () => {{ const m = await modSession();
          await fsCommit(m, [wDel(P.pilot({json.dumps(b['pid'])}))]); }}""")
        c = await mod.evaluate(mk, 'Happy Panda 3')   # stays alive: only its old challenge should go
        mod.once('dialog', lambda dlg: asyncio.ensure_future(dlg.accept()))   # the "Delete pilots not seen..." confirm
        await mod.click('#admClean')
        await mod.wait_for_timeout(4000)
        d = dump()
        check('cleanup removes orphaned t_ and dd_ times', not [k for k in d if k.startswith('boards/') and b['pid'] in k], [k for k in d if b['pid'] in k])
        check('cleanup removes orphaned chd/ challenges', 'chd/' + b['cid'] not in d)
        check('cleanup removes old ch/ challenges', 'ch/' + c['oldId'] not in d)
        check('cleanup keeps a live pilot\'s recent chd/ challenge and times', 'chd/' + c['cid'] in d and f"boards/everyone/dd_town_mega_touch/{c['pid']}" in d)
        out_txt = await mod.inner_text('#admOut')
        check('cleanup reports both games', any(w in out_txt for w in ('both games', 'every game')), out_txt)
        check('no page errors on the moderator page', not bad(mlogs), bad(mlogs)[:5])
        await mctx.close()

        s = stats()
        check('lookups within limits on every delete path (op<=10, batch<=20)', s['lookupsMaxOp'] <= 10 and s['lookupsMaxBatch'] <= 20, s)
        print('   lookups: op', s['lookupsMaxOp'], 'batch', s['lookupsMaxBatch'])
        print('\nFAILS:', fails)
        await br.close()
if __name__ == '__main__':
    asyncio.run(main())
    sys.exit(1 if fails else 0)
