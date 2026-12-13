"""Run the same operating and economics checks in each clean demo profile."""
import argparse
import re
from playwright.sync_api import expect, sync_playwright
from profile_login import sign_in, saved


GRADES = ['ТС-1', 'Jet A-1', 'АИ-92-К5', 'АИ-95-К5', 'АИ-100-К5',
          'ДТ-Л-К5', 'ДТ-З-К5', 'ДТ-А-К5', 'VLSFO', 'ULSFO']


def expect_ready(loc):
    state = loc('#map-run-state')
    expect(state).to_have_attribute('data-state', re.compile('^(ready|error)$'), timeout=180000)
    assert state.get_attribute('data-state') == 'ready', state.get_attribute('title')


def reference(page, user, mode):
    click, loc = page.click, page.locator
    click('#workspace-menu')
    click('#open-site-reference-' + mode)
    expect(loc('#workspace-menu')).to_contain_text('30 млн т', timeout=60000)
    saved(page)
    expect_ready(loc)
    click('[data-horizon=year]')
    crude = ''.join(loc('#total-receipt').inner_text().split())
    assert crude == '30000000т', crude
    shipped = loc('#total-sales').inner_text()
    if mode == 'island':
        hint = loc('#total-sales').get_attribute('title')
        assert 'Экспорт пара' in hint and 'без пара' in hint
    click('#balance-tab')
    for kind in ['day', 'week', 'month', 'year']:
        click(f'[data-ledger-horizon={kind}]')
        expect(loc('[data-ledger-check]')).to_have_attribute('data-state', 'closed')
        expect(loc('[data-heat-check]')).to_have_attribute('data-state', 'closed')
    click('#sankey-tab')
    for scope in [0, 1]:
        click(f'[data-sk-all="{scope}"]')
        expect(loc('[data-sk-check]')).to_have_attribute('data-state', 'closed')
        labels = loc('.sk-unit').all_text_contents()
        assert any('Urals' in s for s in labels) and any('Eagle Ford' in s for s in labels)
        for grade in GRADES:
            # A mixer, dedicated park and terminal for each separate grade.
            assert sum(s.startswith(grade) for s in labels) == 3, (grade, labels)
        assert not loc('.sk-band[d*="NaN"],.sk-band[d*="undefined"]').count()
    flows = loc('.sk-ribbon').count()
    click('#production-tab')
    expect(loc('.pg-message')).to_have_attribute('data-stage', 'ready')
    result = loc('.pg-metrics strong').first.inner_text()
    assert [''.join(s.split()) for s in loc('.pg-jet strong').all_inner_texts()] == ['2000тыс.т', '1500тыс.т', '500тыс.т']
    expect(loc('.pg-jet')).to_contain_text('ТС-1 · 75 %')
    expect(loc('.pg-jet')).to_contain_text('Jet A-1 · 25 %')
    click('#pg-jet-contract')
    for name, qty in [('ТС-1', '1500'), ('Jet A-1', '500')]:
        fields = loc('.pg-bound[data-kind=sales]').filter(has_text=name).locator('input')
        expect(fields.first).to_have_value(qty)
        expect(fields.last).to_have_value(qty)
    if user == 'test1':
        click('#pg-run')
        expect(loc('.pg-message')).to_have_attribute('data-stage', 'verified', timeout=180000)
    click('#pg-jet-contract')
    expect(loc('#pg-jet-contract')).to_have_text('Закрепить задание')
    click('[data-pg-tab=groups]')
    unit_rows = loc('.pg-matrix tbody tr')
    loads = unit_rows.evaluate_all('(items)=>items.map(r=>r.cells[1].innerText)')
    assert len(loads) >= 40 and all(float(v.replace(",", ".")) > 0 for v in loads), loads
    click('[data-pg-tab=quality]')
    rows = loc('.pg-matrix tbody tr').all_inner_texts()
    for grade in GRADES:
        assert sum(grade in row for row in rows) == 1, (grade, len(rows))
    assert not any('Водород' in row for row in rows)
    click('#prices-tab')
    expect(loc('#price-result')).to_have_text(result)
    if user == 'test1':
        click('#production-tab')
        expect(loc('#pg-jet-contract')).to_have_text('Закрепить задание')
        click('#pg-form details:has(#pg-purchases-0-max) summary')
        loc('#pg-purchases-0-max').fill('27000')
        click('#pg-run')
        stage = loc('.pg-message')
        expect(stage).to_have_attribute('data-stage', re.compile('^(verified|error|infeasible)$'), timeout=180000)
        assert stage.get_attribute('data-stage') == 'verified', stage.inner_text()
        assert ''.join(loc('.pg-metrics strong').nth(2).inner_text().split()) == '27000000т'
        assert [''.join(s.split()) for s in loc('.pg-jet strong').all_inner_texts()] == ['1800тыс.т', '1350тыс.т', '450тыс.т']
        click('#pg-apply')
        expect(loc('.pg-message')).to_have_attribute('data-stage', 'applied', timeout=60000)
        saved(page)
        click('#pg-undo')
        expect(loc('.pg-message')).to_have_attribute('data-stage', 'ready', timeout=180000)
        expect(loc('.pg-metrics strong').first).to_have_text(result)
        saved(page)
    click('#scheme-tab')
    click('#open-blends')
    click('#bp-many')
    expect(loc('#mg-source')).to_have_value('feed')
    expect(loc('#mg-result')).to_contain_text('Распределение компонентов')
    pool = loc('#mg-result .bp-stats b').first.inner_text()
    assert float(''.join(pool.split()).replace(',', '.')) > 10_000_000, pool
    page.keyboard.press('Escape')
    print(user, mode, 'OK', shipped, result, 'flows', flows, 'trains', len(loads), 'sales', len(rows), flush=True)
    return shipped, result, flows, len(loads), len(rows)


def check(page, user, references):
    sign_in(page, user)
    click, loc = page.click, page.locator
    expect(loc('#account-name')).to_have_text(user)
    expect_ready(loc)
    click('[data-horizon=year]')
    sales = loc('#total-sales').inner_text()
    click('#balance-tab')
    level = loc('[data-ledger-level]')
    for kind in ['day', 'week', 'month', 'year']:
        click(f'[data-ledger-horizon={kind}]')
        expect(loc('[data-ledger-check]')).to_have_attribute('data-state', 'closed')
        expect(loc('[data-heat-check]')).to_have_attribute('data-state', 'closed')
    for scope in ['installation', 'process', 'plant']:
        level.select_option(scope)
        expect(loc('[data-ledger-check]')).to_have_attribute('data-state', 'closed')
        assert loc('[data-ledger-materials] [data-material]').count()
    click('#sankey-tab')
    click('[data-sk-all="1"]')
    expect(loc('[data-sk-check]')).to_have_attribute('data-state', 'closed')
    flows = loc('.sk-ribbon').count()
    assert flows > 0
    click('#production-tab')
    expect(loc('.pg-message')).to_have_attribute('data-stage', 'ready')
    result = loc('.pg-metrics strong').first.inner_text()
    expect(loc('#pg-run')).to_be_enabled()
    for key in ['sales', 'purchases', 'groups', 'quality', 'money']:
        click(f'[data-pg-tab={key}]')
        assert loc('.pg-matrix tbody tr').count() > 0
        assert 'NaN' not in loc('.pg-matrix').inner_text()
    click('#prices-tab')
    expect(loc('#price-result')).to_have_text(result)
    price = loc('[data-price="buy:crude"]')
    old = price.input_value()
    price.fill('1')
    expect(loc('#price-result')).not_to_have_text(result)
    click('#price-cancel')
    expect(price).to_have_value(old)
    expect(loc('#price-result')).to_have_text(result)
    click('#price-investment')
    npv = loc('#inv-npv').inner_text()
    loc('#inv-source').select_option('manual')
    loc('#inv-capex').fill('250')
    expect(loc('#inv-npv')).not_to_have_text(npv)
    click('#investment-dialog [value=cancel]')
    click('#scheme-tab')
    click('#open-blends')
    click('#bp-many')
    expect(loc('#mg-result')).to_contain_text('Распределение компонентов')
    page.keyboard.press('Escape')
    click('#open-hookup')
    expect(loc('.hook-main')).to_have_attribute('data-status', 'complete')
    expect(loc('#hookup-apply')).to_be_disabled()
    click('#hookup-cancel')
    click('#open-advisor')
    choices = loc('[data-game-advisor][open] [data-advisor-build]')
    expect(choices.first).to_be_visible()
    ids = choices.evaluate_all('(els)=>els.map(e=>e.dataset.advisorBuild)')
    assert len(ids) == len(set(ids))
    examples = [reference(page, user, mode) for mode in ['island', 'grid']] if references else []
    click('#account')
    click('#logout')
    expect(loc('#login-user')).to_be_visible(timeout=30000)
    return sales, result, npv, flows, sorted(ids), examples


def verify(browser, url, references):
    page = browser.new_page(viewport={'width': 1440, 'height': 900})
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    assert page.goto(url, timeout=90000).ok
    baseline = None
    for user in ['test1', 'tes2', 'test3', 'test4', 'test5']:
        actual = check(page, user, references)
        if baseline is None:
            baseline = actual
        assert actual == baseline, (user, actual, baseline)
        assert not errors, errors
        print(user, 'OK', *actual[:4], 'suggestions', len(actual[4]), flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url')
    parser.add_argument('--browser', choices=['chromium', 'webkit'], default='chromium')
    parser.add_argument('--executable')
    parser.add_argument('--references', action='store_true', help='Include both large reference sites')
    args = parser.parse_args()
    with sync_playwright() as pw:
        browser = getattr(pw, args.browser).launch(executable_path=args.executable)
        try:
            verify(browser, args.url, args.references)
        finally:
            browser.close()
