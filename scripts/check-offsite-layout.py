"""Exercise the offsite optimizer with real worker, profile, undo and reload."""
import argparse
from pathlib import Path
import runpy
from playwright.sync_api import sync_playwright, expect
from profile_login import sign_in, saved
from browser_saves import read_browser_save

serve = runpy.run_path(str(Path(__file__).with_name('playtest-refinery-projects.py')))['serve_standalone']


def check(page, url, screenshot):
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(url)
    sign_in(page)
    button = page.locator('#arrange-offsites')
    undo = page.locator('#undo-layout')
    ready = page.locator('#map-run-state[data-state=ready]')
    ready.wait_for(timeout=120000)
    sales = page.inner_text('#total-sales')

    def current():
        return read_browser_save(page, 'fraktsiya.world.urals-dual-avt-5mt-v1')['world']

    def arrange():
        button.click()
        expect(button).to_have_attribute('aria-busy', 'false', timeout=120000)
        assert undo.is_visible(), page.text_content('#layout-status')
        saved(page)
        return current()

    page.click('#account')
    page.click('#save-now')
    expect(page.locator('#profile-status')).to_contain_text('Сохранено', timeout=30000)
    page.click('#profile-close')
    prior = current()
    grouped = arrange()
    assert {zone['kind'] for zone in grouped['offsiteZones']} >= {'buffer', 'product', 'shipment'}
    assert grouped['edges'] == prior['edges']
    assert page.inner_text('#total-sales') == sales
    if screenshot:
        page.screenshot(path=str(screenshot))
    undo.click()
    saved(page)
    assert prior == current()
    assert arrange() == grouped
    page.reload()
    ready.wait_for(timeout=120000)
    assert current() == grouped and page.inner_text('#total-sales') == sales
    assert not errors, errors
    print('Проверены контуры ОЗХ, линии, отгрузка, отмена, повторный расчёт и сохранение.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('html', type=Path)
    parser.add_argument('--browser', choices=['webkit', 'chromium'], default='chromium')
    parser.add_argument('--executable')
    parser.add_argument('--screenshot', type=Path)
    args = parser.parse_args()
    with serve(args.html.read_bytes()) as url, sync_playwright() as pw:
        browser = getattr(pw, args.browser).launch(executable_path=args.executable)
        try:
            check(browser.new_page(viewport={'width': 1440, 'height': 900}), url, args.screenshot)
        finally:
            browser.close()
