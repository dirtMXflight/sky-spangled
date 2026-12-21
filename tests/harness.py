"""Shared Playwright harness: open the game offline in headless Chrome with all network blocked."""
import sys, json, asyncio
from playwright.async_api import async_playwright
GAME = sys.argv[1] if len(sys.argv) > 1 else '/home/claude/build/Sky Spangled v3.html'
ARGS = ['--disable-background-networking', '--disable-component-update', '--no-first-run', '--disable-sync', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required']
async def open_page(p, w=1280, h=800, mobile=False, ctx_opts=None):
    browser = await p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True, args=ARGS)
    opts = dict(viewport={'width': w, 'height': h}, offline=True)
    if mobile: opts.update(is_mobile=True, has_touch=True, device_scale_factor=2)
    if ctx_opts: opts.update(ctx_opts)
    ctx = await browser.new_context(**opts)
    page = await ctx.new_page()
    logs, blocked = [], []
    async def route(r):
        if r.request.url.startswith('file://'): await r.continue_()
        else: blocked.append(r.request.url); await r.abort()
    await page.route('**/*', route)
    page.on('console', lambda m: logs.append(m.type + ': ' + m.text) if m.type in ('error', 'warning') else None)
    page.on('pageerror', lambda e: logs.append('PAGEERROR: ' + str(e)))
    await page.goto('file://' + GAME)
    await page.wait_for_timeout(1500)
    return browser, ctx, page, logs, blocked
