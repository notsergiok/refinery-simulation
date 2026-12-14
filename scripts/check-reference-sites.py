"""Check shared reference availability and private edits in a clean browser."""
import argparse
from pathlib import Path
import runpy

from playwright.sync_api import expect, sync_playwright
from profile_login import sign_in, saved

serve = runpy.run_path(str(Path(__file__).with_name('playtest-refinery-projects.py')))['serve_standalone']


def verify_year_panel(page, mode):
    # New sites use a six-month diesel campaign. The two terminal streams
    # and the estimated combustion component have different accounting roles.
    statement = page.locator('.ledger-statement')
    air, gas, sale, estimate = (('55 348 022', '58 507 381', '500 386', '8,7') if mode == 'island'
                                else ('33 909 983', '35 799 425', '526 218', '5'))
    for name, expected in [('Атмосферный воздух', air), ('Дымовые газы', gas)]:
        row = statement.locator('dl > div').filter(has_text=name)
        expect(row.locator('dd')).to_have_text(expected)
    expect(statement.locator('.ledger-gases strong')).to_have_text(sale + ' т')
    expect(statement.locator('.ledger-gases summary b')).to_have_text('≈ ' + estimate + ' млн т')
    statement.locator('.ledger-gases summary').click()
    expect(statement.locator('.ledger-gases tbody tr')).to_have_count(3)
    statement.locator('.ledger-gases summary').click()
    panel = page.locator('.site-overview')
    expect(panel.locator('summary strong').first).to_have_text('99 %')
    if not panel.evaluate('d => d.open'):
        panel.locator('summary').click()
    expect(panel).to_contain_text('без холодного пуска')
    expect(panel.locator('.site-issues')).to_be_hidden()
    graded = panel.locator('[data-ledger-site-sales] tbody [data-product-grade]:not([data-product-grade=""])')
    expect(graded).to_have_count(10)
    marks = graded.evaluate_all('rows=>Object.fromEntries(rows.map(r=>[r.dataset.productGrade,r.cells[2].textContent]))')
    assert set(marks) == {'ai92', 'ai95', 'ai100', 'summer', 'winter', 'arctic', 'vlsfo', 'ulsfo', 'ts1', 'jetA1'}, marks
    assert ''.join(marks['ts1'].split()) == '1500000' and ''.join(marks['jetA1'].split()) == '500000', marks
    lines = panel.locator('[data-ledger-site-feed] tbody tr')
    expect(lines).to_have_count(2)
    for index, name in enumerate(('Линия I · Urals', 'Линия II · Eagle Ford')):
        expect(lines.nth(index)).to_contain_text(name)
        cells = lines.nth(index).locator('td').all_text_contents()
        assert [''.join(t.split()) for t in cells[-2:]] == ['15000', '15000000'], cells
    metrics = panel.locator('summary strong').all_text_contents()
    active, total = map(int, metrics[1].split('/'))
    assert active == total and total > 40, metrics
    assert (metrics[2] == '0 МВт·ч') == (mode == 'island') and metrics[3] == '0 т', metrics


def verify(page, url):
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.set_default_timeout(60000)
    page.goto(url)
    click, loc = page.click, page.locator
    menu, plants = loc('#workspace-menu'), loc('#installation-select option')
    labels = {'island': '30 млн т · Автономный НПЗ', 'grid': '30 млн т · Внешние ресурсы'}
    counts = {}

    # A directory saved before this release must gain the same two launchers.
    page.evaluate("""() => localStorage.setItem('fraktsiya.user.test1.fraktsiya.workspace.directory',
      JSON.stringify([{id:'site-older',scenario:'site-older',template:'demo',label:'Старый проект'}]))""")

    for user in ('test1', 'tes2', 'test3', 'test4', 'test5'):
        sign_in(page, user)
        click('#workspace-menu')
        expect(loc('#reference-list .site-choice strong')).to_have_text(list(labels.values()))
        expect(loc('#reference-list .site-remove')).to_have_count(0)
        if user == 'test1':
            expect(loc('#site-list')).to_contain_text('Старый проект')
            for width in [320, 390, 1366]:
                page.set_viewport_size({'width': width, 'height': 800})
                assert loc('#workspace-dialog').evaluate('d=>d.scrollWidth<=d.clientWidth+1'), width
                assert loc('.workspace-lists').evaluate('d=>d.scrollWidth<=d.clientWidth+1'), width
        else:
            expect(loc('#site-list')).not_to_contain_text('Старый проект')
            expect(loc('#site-list')).not_to_contain_text('Личный вариант')
        for mode, title in labels.items():
            click('#open-site-reference-' + mode)
            expect(menu).to_contain_text(title, timeout=60000)
            saved(page)
            assert plants.count() > 40
            names = loc('#installation-select').text_content()
            assert 'Eagle Ford' in names and 'Urals' in names, names[:150]
            assert plants.count() == counts.setdefault(mode, plants.count())
            # Each newly opened full design has its own encrypted IndexedDB
            # payload. The remaining localStorage quota is shared by users.
            key = f'fraktsiya.user.{user}.fraktsiya.world.site-reference-{mode}-v2'
            page.wait_for_function("k=>localStorage.getItem(k)==='@fraktsiya.site.v1'", arg=key)
            if user == 'test1':
                expect(loc('#map-run-state')).to_have_attribute('data-state', 'ready', timeout=180000)
                click('#balance-tab')
                click('[data-ledger-horizon=year]')
                expect(loc('[data-ledger-check]')).to_have_attribute('data-state', 'closed')
                expect(loc('[data-heat-check]')).to_have_attribute('data-state', 'closed')
                verify_year_panel(page, mode)
                click('#scheme-tab')
            if mode == 'grid':
                loc('#installation-select').select_option(index=1)
                expect(loc('[data-service]')).to_have_attribute('aria-pressed', 'false')
                if user == 'test1':
                    # Stop one feed in this account only and check it after re-login.
                    click('[data-service]')
                    expect(loc('[data-service]')).to_have_attribute('aria-pressed', 'true')
                    saved(page)
            click('#workspace-menu')
        expect(loc('#reference-list .site-remove')).to_have_count(2)
        expect(loc('#site-list')).not_to_contain_text('30 млн т')
        if user == 'test1':
            click('#site-create')
            loc('#site-name').fill('Личный вариант')
            loc('#site-template').select_option('island')
            click('#site-create-confirm')
            expect(menu).to_contain_text('Личный вариант', timeout=60000)
            assert plants.count() == counts['island']
            saved(page)
            click('#workspace-menu')
            click('#reference-list button[value="delete:site-reference-island-v2"]')
            click('#site-delete-confirm')
            expect(loc('#reference-list .site-remove')).to_have_count(1)
            expect(loc('#site-list')).to_contain_text('Старый проект')
            expect(loc('#site-list')).to_contain_text('Личный вариант')
            click('#open-site-reference-island')
            expect(menu).to_contain_text(labels['island'], timeout=60000)
            saved(page)
            page.reload()
            sign_in(page, user)
            expect(menu).to_contain_text(labels['island'])
            assert plants.count() == counts['island']
        else:
            click('#workspace-dialog button[value="cancel"]')
        click('#account')
        click('#logout')
        loc('#login-user').wait_for(state='visible')
        print(user, 'both reference sites accessible', flush=True)
    sign_in(page, 'test1')
    click('#workspace-menu')
    expect(loc('#reference-list .site-remove')).to_have_count(2)
    expect(loc('#site-list')).to_contain_text('Личный вариант')
    click('#open-site-reference-grid')
    expect(menu).to_contain_text(labels['grid'], timeout=60000)
    loc('#installation-select').select_option(index=1)
    expect(loc('[data-service]')).to_have_attribute('aria-pressed', 'true')
    assert not errors, errors
    print('Template restore, editable copies and profile isolation OK', counts, flush=True)


if __name__ == '__main__':
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument('--html', type=Path, default=Path(__file__).resolve().parent.parent/'dist/index.html')
    args.add_argument('--browser', choices=['webkit', 'chromium'], default='chromium')
    args.add_argument('--executable')
    options = args.parse_args()
    with serve(options.html.read_bytes()) as address, sync_playwright() as pw:
        browser = getattr(pw, options.browser).launch(executable_path=options.executable)
        try:
            verify(browser.new_page(), address)
        finally:
            browser.close()
