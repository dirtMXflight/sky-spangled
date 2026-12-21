"""Red team: a hacked client talking to the database directly, and booby-trapped challenge links."""
import asyncio, json, urllib.request
from playwright.async_api import async_playwright
from t_online import device, SITE, check, fails
FAM = 'Sky Piper 2026'
async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True, args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        ctx, A, logs = await device(br)
        # board exists from the earlier run? make sure
        r = await A.evaluate(f"""async () => {{
          const out = {{}}; const b = boardIdOf({json.dumps(FAM)}); ol.board = {{ id: b, name: 'x' }};
          const S = await signUpAnon(), T = await signUpAnon(), d = today();
          const tryC = async (s, w) => {{ try {{ await fsCommit(s, w); return 'ALLOWED'; }} catch (e) {{ return 'denied ' + e.status; }} }};
          // legit claim for attacker S so it has a pilot
          const nm = 'Rusty Pickle ' + (10 + randInt(80)), pid = pilotId(nm), code = genCode(), h = keyHashOf(b, code), gid = randId(16);
          out.claim = await tryC(S, [wCreate(P.pilot(b, pid), {{ name: nm, gid, n: 1, lu: S.uid, created: d, seen: d }}), wCreate(P.link(b, pid, S.uid), {{ k: h, g: gid, d, dv: 'computer' }}), wCreate(P.key(b, h), {{ p: pid, g: gid }}), wSet(P.priv(b, pid), {{ h }})]);
          // 1. HTML in a pilot name
          const evil = '<img src=x onerror=alert(1)>', g2 = randId(16), h2 = keyHashOf(b, genCode());
          out.htmlName = await tryC(T, [wCreate(P.pilot(b, 'img'), {{ name: evil, gid: g2, n: 1, lu: T.uid, created: d, seen: d }}), wCreate(P.link(b, 'img', T.uid), {{ k: h2, g: g2, d, dv: 'computer' }}), wCreate(P.key(b, h2), {{ p: 'img', g: g2 }})]);
          // 2. path tricks in the link's key field
          out.slashKey = await tryC(T, [wCreate(P.link(b, pid, T.uid), {{ k: '../keys/' + h, g: gid, d, dv: 'computer' }}), wPatch(P.pilot(b, pid), {{ n: 2, lu: T.uid, seen: d }})]);
          // 3. extra fields smuggled into a time
          out.extraField = await tryC(S, [wCreate(P.time(b, 't_canyon_regular_keys', pid), {{ n: nm, g: gid, t: 100000, pen: 0, pl: 'racer', d, v: 10, admin: true }})]);
          // 4. a time posted under someone else's name
          out.wrongName = await tryC(S, [wCreate(P.time(b, 't_canyon_regular_keys', pid), {{ n: 'Captain Cool', g: gid, t: 100000, pen: 0, pl: 'racer', d, v: 10 }})]);
          // 5. a made-up collection name to dodge the time rules
          out.oddColl = await tryC(S, [wCreate('boards/' + b + '/t_canyon_turbo_keys/' + pid, {{ n: nm, g: gid, t: 1, pen: 0, pl: 'racer', d, v: 10 }})]);
          out.rootWrite = await tryC(S, [wCreate('junk/' + randId(8), {{ a: 1 }})]);
          // 6. a 5th device through the device-count field
          out.countToZero = await tryC(S, [wPatch(P.pilot(b, pid), {{ n: 0, lu: S.uid, seen: d }})]);
          // 7. pilot rename by a linked device
          out.rename = await tryC(S, [wPatch(P.pilot(b, pid), {{ name: 'Mega Boss' }})]);
          // 8. huge ghost
          out.hugeGhost = await tryC(S, [wCreate(P.ch(b, randId(20)), {{ by: pid, n: nm, map: 'canyon', sp: 'regular', pl: 'racer', ctl: 'keys', t: 100000, pen: 0, g: '1:' + 'A'.repeat(700000), d, v: 10 }})]);
          // 9. reading a board with a guessed code, listing pilots of an unknown board
          out.guessBoard = (await fsGet(T, P.board(boardIdOf('password1')))) === null ? 'denied' : 'ALLOWED';
          try {{ await fsList(T, P.board(boardIdOf('password1')), 'pilots'); out.listUnknown = 'ALLOWED'; }} catch (e) {{ out.listUnknown = 'denied ' + e.status; }}
          // 10. no sign-in at all
          try {{ await httpJson(fsRoot() + '/' + P.board(b), {{}}); out.noAuth = 'ALLOWED'; }} catch (e) {{ out.noAuth = 'denied ' + e.status; }}
          // 11. delete another pilot's time
          out.delOther = await tryC(T, [wDel(P.time(b, 't_canyon_regular_keys', pid))]);
          // 12. pilot delete while other devices remain linked is blocked by n == 1 (S is the only device, so allowed for S only)
          out.delByStranger = await tryC(T, [wDel(P.pilot(b, pid))]);
          return out; }}""")
        for k, v in r.items():
            exp_allowed = k in ('claim',)
            check('hacked client: ' + k, (v == 'ALLOWED') == exp_allowed, v)
        # booby-trapped challenge links
        bad = ['#ch=-~canyon~regular~racer~160000~%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E', '#ch=-~mars~regular~racer~160000~x', '#ch=-~canyon~regular~__proto__~5~x',
               '#ch=%E0%A4%A~canyon', '#ch=' + 'A' * 5000, '#ch=-~canyon~regular~racer~99999999999~x']
        for h in bad:
            ctx2, P2, lg = await device(br, url=SITE + h)
            vis = await P2.is_visible('#chBanner'); txt = await P2.inner_text('#chBanner') if vis else ''
            html = await P2.evaluate("() => $('chBanner').innerHTML")
            ok = '<img' not in html and not [l for l in lg if 'PAGEERROR' in l]
            check('bad link handled: ' + h[:40], ok, ('banner: ' + txt[:80]) if vis else 'no banner')
            await ctx2.close()
        print('\nFAILS:', fails)
        await br.close()
asyncio.run(main())
