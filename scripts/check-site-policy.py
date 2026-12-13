"""Exercise the packed example, recalculation and per-site energy / product settings."""
import argparse
from pathlib import Path
import runpy

from playwright.sync_api import expect, sync_playwright
from profile_login import sign_in, saved

serve = runpy.run_path(str(Path(__file__).with_name('playtest-refinery-projects.py')))['serve_standalone']


def check(page, url):
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(url)
    sign_in(page)
    loc, click = page.locator, page.click
    dialog = loc('#site-policy-dialog')

    def report(mode):
        expect(loc('#map-run-state')).to_have_attribute('data-state', 'ready', timeout=180000)
        expect(loc('[data-ledger-horizon="year"]')).to_have_attribute('aria-pressed', 'true')
        expect(loc('[data-ledger-check]')).to_have_attribute('data-state', 'closed')
        fuel = loc('details.fuel-balance')
        if fuel.get_attribute('open') is None:
            fuel.locator(':scope > summary').click()
        expect(fuel.locator('[data-fuel-mode]')).to_have_attribute('data-fuel-mode', mode)
        return loc('#total-sales').text_content()

    def summary(energy, products):
        expect(loc('#site-policy-energy')).to_contain_text(energy)
        expect(loc('#site-policy-products')).to_contain_text(products)

    click('[data-horizon="year"]')
    click('#balance-tab')
    summary('Газ', 'Смешение')
    default = report('gas')
    expect(loc('details.product-pools')).to_be_visible()
    click('#open-site-policy')
    for width, height in [(320, 568), (390, 820), (740, 820), (780, 820), (1360, 768)]:
        page.set_viewport_size({'width': width, 'height': height})
        for item in [dialog, loc('#open-site-policy')]:
            assert item.evaluate('el=>el.scrollWidth<=el.clientWidth+1'), width
        assert dialog.locator('[value=apply]').evaluate('el=>el.getBoundingClientRect().bottom<=innerHeight'), height
    expect(dialog.locator('[value=apply]')).to_be_disabled()
    dialog.locator('[value=legacy]').check()
    dialog.locator('[value=cancel]').click()
    summary('Газ', 'Смешение')

    click('#open-site-policy')
    expect(dialog.locator('[value=gas]')).to_be_checked()
    dialog.locator('[value=own]').check()
    dialog.locator('[value=apply]').click()
    summary('Своё топливо для печей', 'Смешение')
    own = report('own')
    click('[data-ledger-mode=archive]')
    click('#open-site-policy')
    expect(dialog.locator('[value=own]')).to_be_checked()
    dialog.locator('[value=chp]').check()
    dialog.locator('[name=pools]').uncheck()
    dialog.locator('[value=apply]').click()
    summary('ТЭЦ', 'Без')
    saved(page)
    chp = report('chp')
    assert default != chp, (default, chp)
    expect(loc('details.product-pools')).to_be_hidden()
    page.reload()
    sign_in(page)
    click('#balance-tab')
    summary('ТЭЦ', 'Без')
    click('#scheme-tab')
    click('#workspace-menu')
    click('#site-create')
    page.fill('#site-name', 'Отдельная площадка')
    click('#site-create-confirm')
    expect(loc('#workspace-menu')).to_contain_text('Отдельная площадка')
    click('#balance-tab')
    summary('Газ', 'Смешение')
    click('#scheme-tab')
    click('#workspace-menu')
    click('#open-demo')
    expect(loc('#workspace-menu')).to_contain_text('Площадки')
    click('#balance-tab')
    summary('ТЭЦ', 'Без')
    assert not errors, errors
    print('Годовая отгрузка ·', default, '→', own, '→', chp)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('html', type=Path, nargs='?', default=Path('dist/index.html'))
    parser.add_argument('--browser', choices=['chromium', 'webkit'], default='chromium')
    parser.add_argument('--executable')
    args = parser.parse_args()
    with sync_playwright() as pw, serve(args.html.read_bytes()) as url:
        browser = getattr(pw, args.browser).launch(executable_path=args.executable)
        check(browser.new_page(), url)
        browser.close()
