"""Check the demo, all forecast horizons, annual replay and intake sizing on an HTTP build."""
import argparse
import re
import time

from playwright.sync_api import sync_playwright
from profile_login import sign_in, saved


def number(label):
    return float(re.sub(r'[^0-9,.-]', '', label).replace(',', '.'))


def check(page, url, full_replay):
    errors = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    started = time.monotonic()
    response = page.goto(url)
    sign_in(page)
    assert response.ok, response.status
    read = lambda selector: page.locator(selector).text_content()
    click = lambda selector: page.locator(selector).click()

    def ready():
        page.wait_for_function("""() => ['error','ready'].includes(document.querySelector('#map-run-state').dataset.state)""",
                               timeout=120000)
        status = page.locator('#map-run-state')
        assert status.get_attribute('data-state') == 'ready', status.get_attribute('title')

    ready()
    print('Opened', response.url, response.status, 'ready in', round(time.monotonic()-started, 2), 's', flush=True)
    assert not page.locator('#repair-outlets').is_visible()
    for key, days in [('day', 1), ('week', 7), ('month', 30), ('year', 360)]:
        click(f'[data-horizon="{key}"]')
        # The demo's sub-tonne difference from nameplate rounds to one
        # tonne over the full year. The model checks unrounded mass separately.
        expected = 5_399_999 if key == 'year' else 15_000 * days
        assert number(read('#total-receipt')) == expected, read('#total-receipt')
        assert number(read('#total-sales')) > 14000*days
        print(key, read('#total-receipt'), read('#total-sales'), read('#total-net'), flush=True)
        click('#balance-tab')
        assert page.locator(f'[data-ledger-horizon="{key}"]').get_attribute('aria-pressed') == 'true'
        for level in ['plant', 'installation', 'process']:
            page.locator('[data-ledger-level]').select_option(level)
            assert page.locator('[data-ledger-check]').get_attribute('data-state') == 'closed', level
        click('#scheme-tab')
    for seconds in [300, 180, 60]:
        page.locator('#time-duration').select_option(str(seconds))
        click('#pause')
        page.wait_for_function("document.querySelector('#year-day').valueAsNumber >= 1")
        click('#pause')
        frozen = read('#clock')
        page.wait_for_timeout(250)
        assert read('#clock') == frozen
        click('#end-playback')
    if full_replay:
        started = time.monotonic()
        click('#pause')
        page.wait_for_function("document.querySelector('#year-day').valueAsNumber === 360", timeout=75000)
        elapsed = time.monotonic() - started
        assert 59 < elapsed < 65, elapsed
        print('Replay finished in', round(elapsed, 2), 's', flush=True)
    else:
        click('#pause')
        page.locator('#year-day').fill('354')
        click('#pause')
        page.wait_for_function("document.querySelector('#year-day').valueAsNumber === 360")
    assert read('#clock') == 'День 360 / 360'
    assert number(read('#running-shipments')) == number(read('#total-sales'))
    assert page.locator('#pause').get_attribute('aria-pressed') == 'false'
    click('#end-playback')
    click('[data-horizon="day"]')
    click('#open-intake')
    assert 'Urals' not in read('#inspector .identity')
    assert page.locator('#feed-assay').input_value() == 'urals'
    click('#inspector .apparatus-list button[data-object]:has-text("коммерческий учёт")')
    assert page.locator('#intake-day').input_value() == '15000'
    assert page.locator('#intake-year').input_value() == '5000'
    page.locator('#intake-day').fill('0')
    assert page.locator('#intake-form button').is_disabled()
    page.locator('#intake-day').fill('9000')
    assert page.locator('#intake-year').input_value() == '3000'
    page.locator('#intake-year').fill('4 000')
    assert page.locator('#intake-day').input_value() == '12000'
    click('#intake-form button')
    assert number(read('#intake-limit')) == 4000 and 'ттг' in read('#intake-limit')
    ready()
    assert abs(number(read('#total-receipt'))-12000) < 1, read('#total-receipt')
    print('Resized', read('#intake-limit'), read('#total-receipt'), 'per day', read('#map-run-state'), flush=True)
    page.reload()
    page.wait_for_function(r"document.querySelector('#intake-limit').textContent.replace(/\D/g,'') === '4000'")
    click('#open-intake')
    assert page.locator('#intake-year').input_value() == '4000'
    assert page.locator('#time-duration').input_value() == '60'
    ready()
    assert abs(number(read('#total-receipt'))-12000) < 1
    assert not errors, errors
    print('Passed · four horizons, three scopes and speeds, pause, replay, resizing, persistence', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url')
    parser.add_argument('--browser', choices=['chromium','webkit'], default='chromium')
    parser.add_argument('--executable')
    parser.add_argument('--full-replay', action='store_true')
    args = parser.parse_args()
    with sync_playwright() as pw:
        browser = getattr(pw, args.browser).launch(executable_path=args.executable)
        try:
            check(browser.new_page(viewport={'width':1440, 'height':900}), args.url, args.full_replay)
        finally:
            browser.close()
