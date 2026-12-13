"""Check commissioning, construction advice, process and utility layouts on both reference sites."""
from argparse import ArgumentParser
from pathlib import Path
import runpy

from playwright.sync_api import expect, sync_playwright
from browser_saves import read_browser_save
from profile_login import sign_in, saved

serve = runpy.run_path(str(Path(__file__).with_name('playtest-refinery-projects.py')))['serve_standalone']


def check(page, url, screenshots):
    errors = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.set_default_timeout(90000)
    page.goto(url)
    sign_in(page)
    click, loc = page.click, page.locator

    def current():
        saved(page)
        return read_browser_save(page, 'fraktsiya.world.site-reference-' + mode + '-v2')['world']

    def layout(selector):
        click(selector)
        expect(loc(selector)).to_have_attribute('aria-busy', 'false', timeout=120000)
        expect(loc('#undo-layout')).to_be_visible()

    for mode in ('island', 'grid'):
        click('#workspace-menu')
        click('#open-site-reference-' + mode)
        expect(loc('#map-run-state')).to_have_attribute('data-state', 'ready', timeout=240000)
        before = current()
        assert before['layoutRouting'] == 'reference:' + mode + ':process'
        sales = loc('#total-sales').inner_text()
        if screenshots:
            page.screenshot(path=str(screenshots / (mode + '-process.png')))
        click('#open-hookup')
        expect(loc('.hook-main')).to_have_attribute('data-status', 'complete', timeout=30000)
        expect(loc('#hookup-apply')).to_be_disabled()
        click('#hookup-cancel')
        click('#open-advisor')
        box = loc('[data-game-advisor][open]')
        box.locator('.advisor-note').first.wait_for(state='visible', timeout=30000)
        assert 'Не удалось' not in box.inner_text(), box.inner_text()
        titles = box.locator('.advisor-row').all_inner_texts()
        assert titles and len(set(titles)) == len(titles), titles
        assert not box.locator('[data-advisor-connect]').count(), box.inner_text()
        assert not box.locator('[data-advisor-build^="import:"]').count()
        print(mode, 'advice', len(titles), 'complete', flush=True)
        layout('#arrange-offsites')
        grouped = current()
        assert grouped['edges'] == before['edges']
        assert grouped['layoutRouting'] == 'reference:' + mode + ':offsites'
        zones = [z['kind'] for z in grouped['offsiteZones']]
        assert len(set(zones)) == len(zones) and {'gas', 'energy', 'water', 'shipment'} <= set(zones)
        if screenshots:
            page.screenshot(path=str(screenshots / (mode + '-offsites.png')))
        layout('#arrange-layout')
        assert current() == before
        click('#undo-layout')
        assert current() == grouped
        assert loc('#total-sales').inner_text() == sales
        print(mode, 'edges', len(before['edges']), 'zones', len(zones), 'sales', sales, flush=True)
    assert not errors, errors


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('html', type=Path)
    parser.add_argument('--browser', choices=['chromium', 'webkit'], default='chromium')
    parser.add_argument('--executable')
    parser.add_argument('--screenshots', type=Path)
    args = parser.parse_args()
    with serve(args.html.read_bytes()) as url, sync_playwright() as pw:
        browser = getattr(pw, args.browser).launch(executable_path=args.executable)
        try:
            check(browser.new_page(viewport={'width': 1440, 'height': 900}), url, args.screenshots)
        finally:
            browser.close()
