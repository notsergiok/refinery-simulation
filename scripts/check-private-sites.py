"""Check owner access and logout across all demo profiles. Supply password on stdin."""
import argparse
import sys
from playwright.sync_api import sync_playwright, expect
from profile_login import sign_in


def verify(browser, url, owner, password, expected, calibrated=False):
    context = browser.new_context(viewport={'width': 1440, 'height': 900})
    page = context.new_page()
    page.set_default_timeout(60000)
    errors, downloads = [], []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('request', lambda req: downloads.append(req.url) if req.url.endswith('.bin') else None)
    assert page.goto(url, timeout=90000).ok
    server = page.locator('meta[name=refinery-api]').count()
    loc, click = page.locator, page.click

    def login():
        loc('#login-user').fill(owner)
        loc('#login-password').fill(password)
        click('#login-form button')
        expect(loc('#account-name')).to_have_text(owner, timeout=60000)
        expect(loc('#review-site')).to_be_visible(timeout=60000)

    def logout():
        click('#account')
        click('#logout')
        expect(loc('#login-user')).to_be_visible(timeout=60000)
        assert not loc('#workspace').is_visible()

    loc('#login-user').fill(owner)
    loc('#login-password').fill('incorrect')
    click('#login-form button')
    expect(loc('#login-error')).not_to_be_empty()
    assert not downloads
    login()
    click('#workspace-menu')
    labels = loc('.site-choice strong').all_text_contents()
    assert len(set(labels)) == len(labels) == expected
    first_id = loc('.site-choice').first.get_attribute('value')
    click('#review-all')
    expect(loc('.sr-all tbody tr')).to_have_count(expected)
    loc('.sr-all .sr-link').first.click()
    expect(loc('.sr-summary')).to_be_visible()
    expect(loc('.sr-panel')).to_contain_text('Пуск с пустой схемы')
    loc('.sr-nav button').nth(1).click()
    expect(loc('.sr-panel')).to_contain_text('Пуск · 360 суток')
    loc('.sr-nav button').nth(2).click()
    expect(loc('.sr-panel meter').first).to_be_visible()
    loc('.sr-nav button').nth(3).click()
    expect(loc('.sr-image img')).to_be_visible()
    page.wait_for_function("document.querySelector('.sr-image img').naturalWidth > 0")
    if calibrated:
        loc('.sr-nav').get_by_role('button', name='Бензины', exact=True).click()
        expect(loc('.sr-gas-cards')).to_be_visible()
        expect(loc('.sr-panel')).to_contain_text('Компоненты по исходным документам')
        loc('.sr-gas-selector button').last.click()
        expect(loc('.sr-panel')).to_contain_text('WAPE после')
        expect(loc('.sr-gas-groups .sr-link')).to_have_count(expected)
        loc('.sr-gas-groups .sr-link').last.click()
        expect(loc('.sr-gas-cards')).to_be_visible()
        expect(loc('.sr-panel')).to_contain_text('Выпуск базовой смеси')
        loc('.sr-nav').get_by_role('button', name='Классы и марки', exact=True).click()
        expect(loc('.sr-panel')).to_contain_text('Марки и классы в источнике')
        expect(loc('.sr-panel')).to_contain_text('Что отгрузила модель')
        loc('.sr-gas-selector button').last.click()
        expect(loc('.sr-panel')).to_contain_text('состав выпуска по документам')
        expect(loc('.sr-fuel-sites .sr-link')).to_have_count(expected*2)
        pair = loc('.sr-panel .sr-table:not(.sr-fuel-sites) .sr-link')
        if pair.count():
            pair.last.click()
            expect(loc('.sr-panel')).to_contain_text('два задания на смешение')
            loc('.sr-panel summary').filter(has_text='Какие компоненты').first.click()
            expect(loc('.sr-panel')).to_contain_text('Δ вовлечения')
            loc('.sr-gas-selector button').last.click()
        loc('.sr-fuel-sites .sr-link').first.click()
        expect(loc('.sr-panel')).to_contain_text('Что отгрузила модель')
        loc('.sr-nav').get_by_role('button', name='Диагностика', exact=True).click()
        expect(loc('.sr-panel')).to_contain_text('Куда ушла масса')
        loc('.sr-gas-selector button').last.click()
        expect(loc('.sr-operations .sr-link')).to_have_count(expected)
        loc('.sr-operations .sr-link').first.click()
        expect(loc('.sr-panel')).to_contain_text('Изменения обвязки')
        picker = loc('.source-review .eng-head select')
        units = 0
        ids = picker.locator('option').evaluate_all('(options) => options.map(o => o.value)')
        assert len(set(ids)) == expected and all(ids)
        for key in ids:
            picker.select_option(value=key)
            expect(picker).to_have_value(key)
            expect(loc('.sr-operation-cards')).to_be_visible(timeout=60000)
            expect(loc('.sr-panel')).to_contain_text('Отгрузка по потокам')
            expect(loc('.sr-duties tbody tr').first).to_be_visible()
            assert not loc('.sr-panel').get_by_text('NaN', exact=False).count()
            units += loc('.sr-duties tbody tr').count()
        print('Boundary and routing diagnostics OK', expected, units, flush=True)
        utility = loc('.sr-nav').get_by_role('button', name='ТЗП и выпуск', exact=True)
        if utility.count():
            utility.click()
            expect(loc('.sr-utility-cards')).to_be_visible()
            loc('.sr-gas-selector button').last.click()
            expect(loc('.sr-utilities .sr-link')).to_have_count(expected)
            dispatch = loc('.sr-dispatch').count() > 0
            if dispatch:
                expect(loc('.sr-dispatch .sr-link')).to_have_count(2 * expected)
                expect(loc('.sr-panel')).to_contain_text('Расход топлива в годовом расчёте')
            loc('.sr-utilities .sr-link').first.click()
            for key in ids:
                picker.select_option(value=key)
                expect(picker).to_have_value(key)
                expect(loc('.sr-utility-cards')).to_be_visible(timeout=60000)
                if dispatch:
                    expect(loc('.sr-panel')).to_contain_text('Смешение перед отгрузкой')
                    expect(loc('.sr-panel')).to_contain_text('Итоговая отгрузка')
                for label in ['Пуск и производство водорода','Печи, котлы и генерация',
                              'Назначение полупродуктов','Сера в дизельном топливе']:
                    expect(loc('.sr-panel')).to_contain_text(label)
                assert not any(x in loc('.sr-panel').text_content() for x in ('NaN','undefined','Infinity'))
            print('Utility, cold startup and product routing checks OK',expected,flush=True)
        print('Gasoline shipment, classes, component evidence and group reports OK', flush=True)
    click('.source-review .eng-head form button')
    click('#workspace-menu')
    second = loc('.site-choice').last
    next_id = second.get_attribute('value')
    second.click()
    expect(loc('#workspace-menu')).to_contain_text(labels[-1], timeout=60000)
    loc('#installation-select option').first.wait_for(state='attached')
    assert loc('#installation-select option').count() > 2
    click('#review-site')
    expect(loc('.sr-summary')).to_be_visible()
    click('.source-review .eng-head form button')
    if not server:
        assert len(downloads) == 1
        assert not page.evaluate("Object.keys(sessionStorage).some(x=>x.startsWith('fraktsiya.access.'))")
    logout()
    print('Owner list, mapped equipment, drawings, navigation and logout OK', flush=True)
    count = len(downloads)
    for other in ('test1','tes2','test3','test4','test5'):
        sign_in(page,other)
        click('#workspace-menu')
        names = loc('.site-choice strong').all_text_contents()
        assert len(names) == 2 and not set(names).intersection(labels)
        assert not loc('#review-site').is_visible() and not loc('#review-all').is_visible()
        assert not loc('#open-'+next_id).count() and not loc('#open-'+first_id).count()
        if server:
            headers={'X-Refinery-User':other}
            assert context.request.get(url+'api/projects/'+first_id,headers=headers).json() is None
            assert context.request.get(url+'api/reviews/'+first_id,headers=headers).status == 404
        else:
            assert len(downloads) == count
            assert not page.evaluate('(labels) => Object.values(localStorage).some(v=>labels.some(s=>v.includes(s)))',labels)
        click('#workspace-dialog button[value=cancel]')
        logout()
        print(other, 'isolated', flush=True)
    login()
    expect(loc('#workspace-menu')).to_contain_text(labels[-1], timeout=60000)
    click('#workspace-menu')
    click('#review-all')
    expect(loc('.sr-all tbody tr')).to_have_count(expected)
    assert loc('.sr-all tbody tr').evaluate_all(
        '(rows) => rows.every(row => row.cells[4].innerText.trim() !== "—")')
    assert not errors, errors
    print('Owner re-entry and persistence OK',flush=True)
    context.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url')
    parser.add_argument('owner')
    parser.add_argument('count',type=int)
    parser.add_argument('--browser',choices=['webkit','chromium'],default='chromium')
    parser.add_argument('--executable')
    parser.add_argument('--calibrated',action='store_true')
    args = parser.parse_args()
    secret = sys.stdin.readline().rstrip('\r\n')
    assert secret
    with sync_playwright() as pw:
        browser = getattr(pw,args.browser).launch(executable_path=args.executable)
        try:
            verify(browser,args.url,args.owner,secret,args.count,args.calibrated)
        finally:
            browser.close()
