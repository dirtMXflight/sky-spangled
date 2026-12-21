"""v14 red team: a hacked client talking to the database directly (public and special boards),
plus booby-trapped challenge links and tips on touch screens."""
import asyncio, json, urllib.request
from playwright.async_api import async_playwright
from t_online import device, SITE
FAM = 'Sky Test Family 2026'
fails = []
def check(name, cond, extra=''):
    print(('PASS ' if cond else 'FAIL ') + name, extra if not cond else '')
    if not cond: fails.append(name)
async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True, args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        urllib.request.urlopen('http://127.0.0.1:9150/__reset')
        mctx, mod, _ = await device(br, url=SITE + '#admin')
        await mod.fill('#admEmail', 'mod@test.local'); await mod.fill('#admPass', 'modpass123'); await mod.click('#admSign'); await mod.wait_for_timeout(400)
        await mod.fill('#admFam', FAM); await mod.click('#admUse'); await mod.wait_for_timeout(300); await mod.fill('#admName', 'Test Family'); await mod.click('#admCreate'); await mod.wait_for_timeout(400)
        ctx, A, logs = await device(br)
        r = await A.evaluate(f"""async () => {{
          const out = {{}}; const fam = boardIdOf({json.dumps(FAM)}), E = 'everyone';
          const S = await signUpAnon(), T = await signUpAnon(), d = today();
          const tryC = async (s, w) => {{ try {{ await fsCommit(s, w); return 'ALLOWED'; }} catch (e) {{ return 'denied ' + e.status; }} }};
          const claimW = (s, nm, gid, h) => {{ const pid = pilotId(nm); return [wCreate(P.pilot(pid), {{ name: nm, gid, n: 1, lu: s.uid, created: d, seen: d }}), wCreate(P.link(pid, s.uid), {{ k: h, g: gid, d, dv: 'computer' }}), wCreate(P.key(h), {{ p: pid, g: gid }}), wSet(P.priv(pid), {{ h }})]; }};
          const nm = 'Rusty Pickle ' + (10 + randInt(80)), pid = pilotId(nm), gid = randId(16), h = await keyHashOf(genCode());
          out.claim = await tryC(S, claimW(S, nm, gid, h));
          const time = (who, gg, extra) => Object.assign({{ n: who, g: gg, t: 100000, pen: 0, pl: 'racer', d, v: 14 }}, extra || {{}});
          // names a hacked client might try on the public board
          for (const [k, bad] of [['rudeName', 'Poop Head'], ['realName', 'Zach Pieper'], ['htmlName', 'Golden <b>Falcon</b>'], ['longNum', 'Golden Falcon 100']]) {{
            out[k] = await tryC(T, claimW(T, bad, randId(16), await keyHashOf(genCode())));
          }}
          // public board: a time without joining it first
          out.timeNotMember = await tryC(S, [wCreate(P.time(E, 't_canyon_regular_keys', pid), time(nm, gid))]);
          out.join = await tryC(S, [wSet(P.member(E, pid), {{ n: nm, g: gid, d }})]);
          out.timeAfterJoin = await tryC(S, [wCreate(P.time(E, 't_canyon_regular_keys', pid), time(nm, gid))]);
          out.extraField = await tryC(S, [wSet(P.time(E, 't_canyon_regular_keys', pid), time(nm, gid, {{ t: 90000, admin: true }}))]);
          out.wrongName = await tryC(S, [wSet(P.time(E, 't_canyon_regular_keys', pid), time('Captain Cool', gid, {{ t: 90000 }}))]);
          out.tooFast = await tryC(S, [wSet(P.time(E, 't_canyon_regular_keys', pid), time(nm, gid, {{ t: 1000 }}))]);
          out.oddColl = await tryC(S, [wCreate('boards/everyone/t_canyon_turbo_keys/' + pid, time(nm, gid, {{ t: 1 }}))]);
          // join someone else onto a board, or a member doc with a fake name
          out.joinOther = await tryC(T, [wSet(P.member(E, pid), {{ n: nm, g: gid, d }})]);
          out.memberFakeName = await tryC(S, [wSet(P.member(E, pid), {{ n: 'Mega Boss', g: gid, d }})]);
          // made-up board ids: a guessed board, a non-hex id, an 'everyone' look-alike, the board doc itself
          out.guessBoard = (await fsGet(T, P.board(boardIdOf('password1')))) === null ? 'denied' : 'ALLOWED';
          out.joinGuessed = await tryC(S, [wSet(P.member(boardIdOf('password1'), pid), {{ n: nm, g: gid, d }})]);
          out.joinOddId = await tryC(S, [wSet(P.member('Everyone', pid), {{ n: nm, g: gid, d }})]);
          out.writeEveryoneDoc = await tryC(S, [wSet(P.board(E), {{ name: 'Hacked' }})]);
          out.createBoard = await tryC(S, [wCreate(P.board('0123456789abcdef0123456789abcdef'), {{ name: 'Mine' }})]);
          try {{ await fsList(T, '', 'boards'); out.listBoards = 'ALLOWED'; }} catch (e) {{ out.listBoards = 'denied ' + e.status; }}
          try {{ await fsList(T, '', 'pilots'); out.listPilots = 'ALLOWED'; }} catch (e) {{ out.listPilots = 'denied ' + e.status; }}
          try {{ await fsList(T, '', 'keys'); out.listKeys = 'ALLOWED'; }} catch (e) {{ out.listKeys = 'denied ' + e.status; }}
          // special board times from a non-member
          out.famTimeNoJoin = await tryC(S, [wCreate(P.time(fam, 't_canyon_regular_keys', pid), time(nm, gid))]);
          // private records: a stranger reads, or writes a board list for someone else
          try {{ await fsGet(T, P.privBoards(pid)); out.readPriv = (await fsGet(T, P.priv(pid))) === null ? 'denied' : 'ALLOWED'; }} catch (e) {{ out.readPriv = 'denied ' + e.status; }}
          out.writePrivOther = await tryC(T, [wSet(P.privBoards(pid), {{ b: [fam], nm: ['x'] }})]);
          out.privTooMany = await tryC(S, [wSet(P.privBoards(pid), {{ b: Array(9).fill(fam), nm: Array(9).fill('x') }})]);
          // device count, rename, version setting
          out.countToZero = await tryC(S, [wPatch(P.pilot(pid), {{ n: 0, lu: S.uid, seen: d }})]);
          out.rename = await tryC(S, [wPatch(P.pilot(pid), {{ name: 'Mega Boss' }})]);
          out.setMinVer = await tryC(S, [wSet(P.config(), {{ minVer: 99 }})]);
          // deleting other people's stuff
          out.delOtherTime = await tryC(T, [wDel(P.time(E, 't_canyon_regular_keys', pid))]);
          out.delOtherMember = await tryC(T, [wDel(P.member(E, pid))]);
          out.delOtherPilot = await tryC(T, [wDel(P.pilot(pid))]);
          // huge ghost
          out.hugeGhost = await tryC(S, [wCreate(P.ch(randId(20)), {{ by: pid, n: nm, map: 'canyon', sp: 'regular', pl: 'racer', ctl: 'keys', t: 100000, pen: 0, g: '1:' + 'A'.repeat(700000), d, v: 14 }})]);
          try {{ await httpJson(fsRoot() + '/' + P.board(E) + '/t_canyon_regular_keys', {{}}); out.noAuth = 'ALLOWED'; }} catch (e) {{ out.noAuth = 'denied ' + e.status; }}
          return out; }}""")
        for k, v in r.items():
            exp = k in ('claim', 'join', 'timeAfterJoin')
            check('hacked client: ' + k, (v == 'ALLOWED') == exp, v)
        # picker can't be bypassed by editing the dropdowns to a made-up word
        ctx3, Q, ql = await device(br)
        await Q.evaluate("() => { const o = document.createElement('option'); o.value = o.textContent = 'Poop'; $('pkN').appendChild(o); $('pkN').value = 'Poop'; $('pkN').onchange(); }")
        await Q.click('#olClaim'); await Q.wait_for_timeout(600)
        check('picker refuses an edited word', 'recovery code' not in await Q.inner_text('#olBody'))
        await ctx3.close()
        # booby-trapped challenge links
        bad = ['#ch=-~canyon~regular~racer~160000~%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E', '#ch=-~mars~regular~racer~160000~x', '#ch=-~canyon~regular~__proto__~5~x',
               '#ch=%E0%A4%A~canyon', '#ch=' + 'A' * 5000, '#ch=-~canyon~regular~racer~99999999999~x']
        for h in bad:
            ctx2, P2, lg = await device(br, url=SITE + h)
            html = await P2.evaluate("() => $('chBanner').innerHTML")
            check('bad link handled: ' + h[:40], '<img' not in html and not [l for l in lg if 'PAGEERROR' in l])
            await ctx2.close()
        # tips on a touch screen: a tap still works, a hold shows the tip and doesn't click
        tctx, Tt, tl = await device(br, mobile=True)
        await Tt.evaluate("() => { $('online').hidden = true; }")
        await Tt.tap('#lbBtn'); await Tt.wait_for_timeout(500)
        check('tap on a button still opens it (no tip in the way)', await Tt.is_visible('#board'))
        await Tt.evaluate("() => { $('board').hidden = true; }")
        box = await Tt.locator('#shareBtn').bounding_box()
        cdp = await tctx.new_cdp_session(Tt)
        pt = [{'x': box['x'] + box['width'] / 2, 'y': box['y'] + box['height'] / 2}]
        await cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': pt}); await Tt.wait_for_timeout(800)
        tip = await Tt.evaluate("() => { const t = document.querySelector('.tipbox'); return t && !t.hidden ? t.textContent : '' }")
        await cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); await Tt.wait_for_timeout(400)
        check('press and hold shows the tip', len(tip) > 10, tip)
        check('releasing a held tip does not press the button', not await Tt.is_visible('#share'))
        check('no page errors on touch', not [l for l in tl if 'PAGEERROR' in l], str(tl[:3]))
        print('\nFAILS:', fails)
        await br.close()
asyncio.run(main())
