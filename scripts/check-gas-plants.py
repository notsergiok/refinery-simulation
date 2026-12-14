"""Build six production units with no manual connections and commission them on a mobile screen."""
from argparse import ArgumentParser
from pathlib import Path
from re import compile as pattern
import runpy

from playwright.sync_api import expect, sync_playwright
from browser_saves import read_browser_save
from profile_login import sign_in, saved

scratch = runpy.run_path(str(Path(__file__).with_name('playtest-from-scratch.py')))
serve, Operator, number = (scratch[k] for k in ('serve_standalone', 'Operator', 'number'))


def check(page, url):
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_default_timeout(60000)
    assert page.goto(url, timeout=90000).ok
    sign_in(page)
    ui = Operator(page, {'builds': []})
    click, loc = page.click, page.locator
    ui.workspace('empty')

    def current():
        saved(page)
        return read_browser_save(page, 'fraktsiya.world.empty-layout-v1')['world']

    def open_menu():
        click('#build-toggle')
        expect(loc('#build-search')).to_have_value('')

    def place():
        click('#capacity-confirm')
        expect(loc('#capacity-dialog')).to_be_hidden()
        click('#place-nearby')
        if loc('#finish-connections').is_visible():
            click('#finish-connections')

    for section, key, annual in [('primary', 'avt', '3000'), ('secondary', 'gasoline', '560'),
                                 ('blending', 'blend', '320'), ('secondary', 'diesel', '1000')]:
        open_menu()
        loc('#build-section').select_option(section)
        click(f'[data-build="{key}"]')
        click('#place-config')
        loc('#capacity-year').fill(annual)
        place()
        print('Placed', key, flush=True)

    open_menu()
    click('[data-category="offsite"]')
    scope = loc('#build-offsite-scope')
    scope.select_option(label='Водород')
    expect(loc('[data-build="card:2.09"]')).to_have_count(1)
    expect(loc('[data-build="card:2.12"]')).to_have_count(0)
    expect(loc('[data-build="header:hydrogen"]')).to_be_visible()
    click('[data-build="card:2.09"]')
    loc('#capacity-volume').fill('10 000')
    expect(loc('#capacity-year')).to_have_value('7,1904')
    loc('#capacity-year').fill('10')
    expect(loc('#capacity-feed')).to_have_value('20')
    place()

    open_menu()
    click('[data-category="offsite"]')
    scope.select_option(label='Сера')
    expect(loc('[data-build="card:2.09"]')).to_have_count(0)
    expect(loc('[data-build="dispatch:sulfur"]')).to_be_visible()
    expect(loc('[data-build="card:2.12"]')).to_have_count(1)
    loc('#build-search').fill('сера')
    expect(loc('[data-build="card:2.12"]')).to_have_count(1)
    click('[data-build="card:2.12"]')
    expect(loc('#capacity-volume')).to_be_hidden()
    loc('#capacity-value').fill('28,2')
    expect(loc('#capacity-year')).to_have_value('9,4')
    place()

    initial = current()
    assert len(initial['groups']) == 6
    assert not any(not e.get('groupId') for e in initial['edges'])
    print('Commissioning', [(g['type'], g['sizing']['capacityTph']) for g in initial['groups']], flush=True)
    click('#pr-run')
    status = loc('#pr-status')
    expect(status).to_have_attribute('data-state', pattern('^(info|error|partial|success)$'), timeout=240000)
    print(status.inner_text()[:640], flush=True)
    assert status.get_attribute('data-state') == 'success'
    expect(loc('#map-run-state')).to_have_attribute('data-state', 'ready', timeout=240000)
    report = ui.ledger('year')
    expect(loc('[data-heat-check]')).to_have_attribute('data-state', 'closed')
    print(report['clock'], report['mass-ledger'], report['products-ledger'], flush=True)
    assert number(report['mass-ledger']['Отгрузка']) > 3000000
    assert abs(number(report['mass-ledger']['Невязка баланса'])) <= .01
    assert any('сер' in k.lower() and number(q) > 8000 for k, q in report['products-ledger'].items())
    click('#scheme-tab')

    def inspect(group):
        loc('#installation-select').select_option(group)
        if not loc('[data-resize-gas]').is_visible():
            click('#inspect-toggle')
        click('[data-resize-gas]')

    commissioned = current()
    unit = next(g['id'] for g in initial['groups'] if g['type'] == 'card:2.09')
    inspect(unit)
    loc('#capacity-year').fill('12,5')
    click('#capacity-confirm')
    expect(loc('#capacity-dialog')).to_be_hidden()
    saved(page)
    expect(loc('#map-run-state')).to_have_attribute('data-state', 'ready', timeout=240000)
    page.reload()
    sign_in(page)
    inspect(unit)
    expect(loc('#capacity-year')).to_have_value('12,5')
    after = current()
    for key in ('edges', 'groups'):
        assert [x['id'] for x in after[key]] == [x['id'] for x in commissioned[key]]
    assert not errors, errors
    assert not ui.dialogs, ui.dialogs
    print('OK · product inputs, automatic hookup, balances and saved resizing', flush=True)


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('html', nargs='?', type=Path, default=Path('dist/index.html'))
    parser.add_argument('--browser', choices=['chromium', 'webkit'], default='chromium')
    parser.add_argument('--executable')
    args = parser.parse_args()
    with serve(args.html.read_bytes()) as url, sync_playwright() as pw:
        browser = getattr(pw, args.browser).launch(executable_path=args.executable)
        try:
            check(browser.new_page(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True), url)
        finally:
            browser.close()
