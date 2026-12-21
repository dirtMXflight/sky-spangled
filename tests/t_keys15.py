"""Keyboard play must match v14 exactly: drive the v14 and v15 offline builds with the same scripted keys
and the same seeded Math.random, and compare the player's position and the camera every 40 frames."""
import asyncio, json
from playwright.async_api import async_playwright

import sys
OLD, NEW = (sys.argv[1:3] if len(sys.argv) > 2 else ('v14', 'v15'))
BUILDS = {OLD: f'/home/claude/build/Sky Spangled {OLD}.html', NEW: f'/home/claude/build/Sky Spangled {NEW}.html'}
SEED = """(() => { let s = 1234567; Math.random = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; }; })()"""
# frame -> [(code, down)]
SCRIPT = {10: [('KeyW', 1)], 60: [('ArrowLeft', 1)], 140: [('ArrowLeft', 0)], 200: [('ArrowUp', 1)], 260: [('ArrowUp', 0), ('Space', 1)],
          330: [('Space', 0), ('KeyD', 1)], 400: [('KeyD', 0), ('ArrowRight', 1)], 470: [('ArrowRight', 0), ('KeyB', 1)], 520: [('KeyB', 0), ('ArrowDown', 1)],
          580: [('ArrowDown', 0), ('KeyA', 1)], 650: [('KeyA', 0), ('KeyS', 1)], 700: [('KeyS', 0)]}

async def drive(br, path, mode):
    ctx = await br.new_context(viewport={'width': 1280, 'height': 800})
    page = await ctx.new_page(); errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    await page.add_init_script(SEED)
    await page.goto('file://' + path); await page.wait_for_timeout(1500)
    out = await page.evaluate(f"""() => {{
      if (typeof loopOn !== 'undefined') loopOn = false;
      showMenu(); selectMap(0); setSpeed('regular'); setMode('{mode}'); planeIdx = 0; startRace();
      const S = {json.dumps(SCRIPT)}, rows = [];
      const key = (code, down) => dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', {{ code, bubbles: true }}));
      for (let f = 0; f <= 800; f++) {{
        (S[f] || []).forEach(([c, d]) => key(c, d));
        update(1 / 60);
        if (f % 40 === 0) rows.push([f, state, +player.x.toFixed(3), +player.y.toFixed(3), +player.z.toFixed(3),
          +camera.position.x.toFixed(3), +camera.position.y.toFixed(3), +camera.position.z.toFixed(3)]);
      }}
      return rows; }}""")
    await ctx.close()
    return out, errs

async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True, args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        ok = True
        for mode in ['race', 'free']:
            a, ea = await drive(br, BUILDS[OLD], mode)
            b, eb = await drive(br, BUILDS[NEW], mode)
            same = a == b
            moved = abs(a[-1][2] - a[0][2]) + abs(a[-1][4] - a[0][4]) > 50
            print(('PASS ' if same and moved and not ea and not eb else 'FAIL ') + f'{mode}: {len(a)} samples identical={same} moved={moved} errors={ea + eb}')
            if not same:
                for x, y in zip(a, b):
                    if x != y: print('  first difference v14', x, 'v15', y); break
            ok = ok and same and moved and not ea and not eb
        print('\nKEYBOARD', 'PASS' if ok else 'FAIL')
        await br.close()
asyncio.run(main())
