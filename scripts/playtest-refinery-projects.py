"""Exercise site creation/deletion, unit sizing, headers and historical balances through the built game."""
import argparse
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright
from profile_login import sign_in, saved


@contextmanager
def serve_standalone(html):
    # A real origin allows WebKit to resolve the game's Blob workers during reloads.
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path != '/':
                self.send_error(404)
                return
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Content-Length', str(len(html)))
            self.end_headers()
            self.wfile.write(html)

        def log_message(self, *args):
            pass

    with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f'http://127.0.0.1:{server.server_port}/'
        finally:
            server.shutdown()
            thread.join()


def run(page, url):
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(url)
    sign_in(page)
    click = lambda selector: page.locator(selector).click()
    label = lambda selector: page.locator(selector).inner_text()
    page.wait_for_function("() => document.querySelector('#installation-select').options.length>2")
    assert page.locator('#pause').get_attribute('aria-pressed')=='false'
    click('#balance-tab')
    assert page.locator('[data-ledger-mode="forecast"]').get_attribute('aria-pressed')=='true'
    for forecast in ('day','week','month','year'):
        click(f'[data-ledger-horizon="{forecast}"]')
        assert page.locator(f'[data-ledger-horizon="{forecast}"]').get_attribute('aria-pressed')=='true'
    click('[data-ledger-horizon="day"]')
    page.locator('[data-ledger-check]').wait_for(timeout=120000)
    assert 'сутки' in label('[data-ledger-status]')
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    click('[data-ledger-mode="archive"]')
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
    assert page.locator('#pause').get_attribute('aria-pressed')=='false'
    click('#build-toggle')
    item = page.locator('[data-build="avt"]')
    assert '2500ттг' in ''.join(item.inner_text().split())
    assert item.locator('.capacity-day').evaluate('(e)=>parseFloat(getComputedStyle(e).fontSize)<parseFloat(getComputedStyle(e.parentNode).fontSize)')
    item.click()
    click('#place-config')
    day = page.locator('#capacity-value')
    year = page.locator('#capacity-year')
    assert day.input_value() == '7500' and year.input_value() == '2500'
    assert all('ттг' in text and 'т/сут' not in text for text in page.locator('#capacity-preset option').all_text_contents()[:-1])
    assert page.locator('.capacity-fields input').first.get_attribute('id') == 'capacity-year'
    assert page.evaluate('''() => parseFloat(getComputedStyle(document.querySelector('#capacity-value')).fontSize) <
      parseFloat(getComputedStyle(document.querySelector('#capacity-year')).fontSize)''')
    assert 'Коэффициент страны' not in label('#capacity-dialog') and 'Показатель степени' not in label('#capacity-dialog')
    page.locator('#capacity-preset').select_option(index=2)
    assert day.input_value() == '15000' and year.input_value() == '5000'
    day.fill('0')
    assert page.locator('#capacity-confirm').is_disabled()
    day.fill('12 001,5')
    assert year.input_value().replace(',', '.') == '4000.5'
    year.fill('10000')
    assert day.input_value() == '30000'
    assert 'т/сут' in label('#capacity-summary') and 'ттг' in label('#capacity-summary')
    assert page.locator('#capacity-equipment tbody tr').count()>4 and page.locator('#capacity-confirm').is_enabled()
    click('#capacity-confirm')
    click('#place-nearby')
    click('#finish-connections')
    passport = ''.join(label('.size-passport summary').split())
    assert '30000т/сут' in passport and '10000ттг' in passport
    page.locator('.size-passport summary').click()
    assert page.locator('.size-passport tbody tr').count()>4
    assert 'т/сут' in label('.size-passport tbody') and 'ттг' in label('.size-passport tbody')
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
    saved(page)
    page.reload()
    page.wait_for_function("() => document.querySelector('#workspace-menu').textContent.includes('НПЗ на реке')")
    assert page.locator('#installation-select option').count()==count-1
    click('#workspace-menu')
    click('[aria-label="Удалить площадку «НПЗ на реке»"]')
    click('#site-delete-dialog button[value="cancel"]')
    page.locator('#workspace-dialog').wait_for(state='visible')
    click('[aria-label="Удалить площадку «НПЗ на реке»"]')
    click('#site-delete-confirm')
    page.wait_for_function("() => document.querySelector('#open-demo').disabled && !document.querySelector('[aria-label=\"Удалить площадку «НПЗ на реке»\"]')")
    click('#workspace-dialog button[value="cancel"]')
    saved(page)
    page.reload()
    page.wait_for_function("() => document.querySelector('#installation-select').options.length>3")
    click('#workspace-menu')
    assert page.locator('#site-list .site-choice').count()==2
    assert not errors, errors
    print('Passed · day–year forecast and archive, 3 report levels, custom 30 000 t/d and 10 000 kt/y, two header materials, create/delete and reload',flush=True)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('html',type=Path)
    p.add_argument('--browser',choices=['webkit','chromium'],default='chromium')
    p.add_argument('--executable')
    p.add_argument('--width',type=int,default=1440)
    args=p.parse_args()
    with serve_standalone(args.html.read_bytes()) as url, sync_playwright() as pw:
        browser=getattr(pw,args.browser).launch(executable_path=args.executable)
        page=browser.new_page(viewport={'width':args.width,'height':900})
        try:
            run(page,url)
        except Exception:
            print('Page:',page.locator('#clock').inner_text(),'Notice:',page.locator('#toast').text_content(),
                  'Open dialogs:',page.locator('dialog[open]').evaluate_all('boxes=>boxes.map(b=>b.id)'),flush=True)
            raise
        finally:
            browser.close()
