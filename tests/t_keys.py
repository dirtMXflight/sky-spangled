"""Keyboard play must not change between releases: drive the previous release and the new build with the
same scripted keys and the same seeded Math.random, and compare the player's position and the camera
every 40 frames, in a race and in free flying on every map.
Usage: python3 t_keys.py OLD.html NEW.html   (release.py passes the previous release's web copy and the new one)"""
import asyncio, json, sys
from playwright.async_api import async_playwright
from common import Checks, keys_run, keys_compare

# frame -> [(code, down)]: throttle, bank both ways, climb, dive, boost, brake, WASD
SCRIPT = {10: [('KeyW', 1)], 60: [('ArrowLeft', 1)], 140: [('ArrowLeft', 0)], 200: [('ArrowUp', 1)], 260: [('ArrowUp', 0), ('Space', 1)],
          330: [('Space', 0), ('KeyD', 1)], 400: [('KeyD', 0), ('ArrowRight', 1)], 470: [('ArrowRight', 0), ('KeyB', 1)], 520: [('KeyB', 0), ('ArrowDown', 1)],
          580: [('ArrowDown', 0), ('KeyA', 1)], 650: [('KeyA', 0), ('KeyS', 1)], 700: [('KeyS', 0)]}


def body(mode, mi):
    return f"""showMenu(); selectMap({mi}); setSpeed('regular'); setMode('{mode}'); planeIdx = 0; startRace();
      const S = {json.dumps(SCRIPT)}, rows = [];
      const key = (code, down) => dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', {{ code, bubbles: true }}));
      const r = v => +(+v).toFixed(3);
      for (let f = 0; f <= 800; f++) {{
        (S[f] || []).forEach(([c, d]) => key(c, d));
        update(1 / 60);
        if (f % 40 === 0) rows.push([f, state, r(player.x), r(player.y), r(player.z), r(camera.position.x), r(camera.position.y), r(camera.position.z)]);
      }}
      return rows;"""


async def main():
    old, new = sys.argv[1], sys.argv[2]
    ck = Checks()
    async with async_playwright() as p:
        for mode in ['race', 'free']:
            for mi in range(4):
                a, ea = await keys_run(p, old, body(mode, mi))
                b, eb = await keys_run(p, new, body(mode, mi))
                moved = abs(a[-1][2] - a[0][2]) + abs(a[-1][4] - a[0][4]) > 50
                keys_compare(ck, f'{mode} map {mi}', a, b, ea, eb, moved)
    ck.exit('keyboard')

if __name__ == '__main__':
    asyncio.run(main())
