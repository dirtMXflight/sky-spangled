import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True, args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        for url in ['file:///home/claude/build/Sky%20Spangled%20v16.html', 'http://127.0.0.1:9160/index.html']:
            pg = await br.new_page(); errs = []
            pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append('console.' + m.type + ': ' + m.text) if m.type == 'error' else None)
            await pg.goto(url); await pg.wait_for_timeout(2500)
            r = await pg.evaluate("() => ({ v: GAME_VERSION, online: olEnabled(), picker: !$('online').hidden, title: document.getElementById('olTitle') && $('olTitle').textContent, riders: [...$('riderSel').options].map(o => o.value) })")
            print(url.split('/')[-1], r, errs[:5]); await pg.close()
        await br.close()
asyncio.run(main())
