"""Exercise site creation/deletion, unit sizing, headers and historical balances through the built game."""
import argparse
from pathlib import Path
from playwright.sync_api import sync_playwright

URL = 'https://refinery-projects-test.invalid/'


def run(page, html):
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.route(URL, lambda route: route.fulfill(body=html, content_type='text/html; charset=utf-8'))
    page.goto(URL)
    click = lambda selector: page.locator(selector).click()
    label = lambda selector: page.locator(selector).inner_text()
    page.wait_for_function("() => document.querySelector('#installation-select').options.length>2")
    click('#pause')
    click('#balance-tab')
    kind=page.locator('[data-ledger-kind]')
    assert kind.locator('option').evaluate_all("opts=>opts.map(x=>x.value)") == ['day','week','month','year']
    for value in ('day','week','month','year'):
        kind.select_option(value)
        page.locator('[data-ledger-level]').select_option('installation')
        page.locator('[data-ledger-installation]').select_option(label=next(
            label for label in page.locator('[data-ledger-installation] option').all_text_contents() if 'АВТ' in label))
        page.locator('[data-ledger-level]').select_option('process')
        node=page.locator('[data-ledger-process]')
        assert node.locator('option').count() >= 3
        node.select_option(index=1)
    click('#scheme-tab')
    click('#workspace-menu')
    click('#site-create')
    page.locator('#site-name').fill('НПЗ на реке')
    click('#site-create-confirm')
    page.wait_for_function("() => document.querySelector('#workspace-menu').textContent.includes('НПЗ на реке')")
    assert 'Продолжить' in page.locator('#pause').get_attribute('aria-label')
    click('#build-toggle')
    click('[data-build="avt"]')
    click('#place-config')
    page.locator('#capacity-value').fill('1250')
    page.locator('#capacity-value').dispatch_event('input')
    assert page.locator('#capacity-equipment tbody tr').count()>4 and page.locator('#capacity-confirm').is_enabled()
    click('#capacity-confirm')
    click('#place-nearby')
    click('#finish-connections')
    assert '1' in label('.size-passport summary')
    page.locator('.size-passport summary').click()
    assert page.locator('.size-passport tbody tr').count()>4
    click('[data-period-report]')
    assert page.locator('[data-ledger-level]').input_value()=='installation'
    click('#scheme-tab')
    click('#build-toggle')
    click('[data-category="lines"]')
    page.locator('#header-material').select_option('header:hydrogen')
    click('[data-build="header:hydrogen"]')
    click('#place-nearby')
    click('#finish-connections')
    assert page.locator('#header-meters').is_visible()
    click('#build-toggle')
    click('[data-category="lines"]')
    page.locator('#header-material').select_option('header:naphtha')
    click('[data-build="header:naphtha"]')
    click('#place-nearby')
    click('#finish-connections')
    count=page.locator('#installation-select option').count()
    click('[data-remove-installation]')
    click('#remove-dialog button[value="cancel"]')
    assert page.locator('#installation-select option').count()==count
    click('[data-remove-installation]')
    click('#remove-dialog button[value="remove"]')
    page.wait_for_function("n=>document.querySelector('#installation-select').options.length===n",arg=count-1)
    page.reload()
    page.wait_for_function("() => document.querySelector('#workspace-menu').textContent.includes('НПЗ на реке')")
    assert page.locator('#installation-select option').count()==count-1
    click('#workspace-menu')
    click('[aria-label="Удалить площадку «НПЗ на реке»"]')
    click('#site-delete-dialog button[value="cancel"]')
    assert page.locator('#workspace-dialog').is_visible()
    click('[aria-label="Удалить площадку «НПЗ на реке»"]')
    click('#site-delete-confirm')
    page.wait_for_function("() => document.querySelector('#open-demo').disabled && !document.querySelector('[aria-label=\"Удалить площадку «НПЗ на реке»\"]')")
    click('#workspace-dialog button[value="cancel"]')
    page.reload()
    page.wait_for_function("() => document.querySelector('#installation-select').options.length>3")
    click('#workspace-menu')
    assert page.locator('#site-list .site-choice').count()==2
    assert not errors, errors
    print('Passed · 4 periods, 3 report levels, custom 1250 t/h, two header materials, create/delete and reload',flush=True)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('html',type=Path)
    p.add_argument('--browser',choices=['webkit','chromium'],default='chromium')
    p.add_argument('--executable')
    args=p.parse_args()
    with sync_playwright() as pw:
        browser=getattr(pw,args.browser).launch(executable_path=args.executable)
        page=browser.new_page(viewport={'width':1360,'height':900})
        try:
            run(page,args.html.read_bytes())
        except Exception:
            print('Page:',page.locator('#clock').inner_text(),'Notice:',page.locator('#toast').text_content(),
                  'Open dialogs:',page.locator('dialog[open]').evaluate_all('boxes=>boxes.map(b=>b.id)'),flush=True)
            raise
        finally:
            browser.close()
