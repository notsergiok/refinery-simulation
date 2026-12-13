#!/usr/bin/env python3
"""Remove the demo rail loading station, repair it and verify sales in the real daily report."""
import argparse
from pathlib import Path
import re
import runpy

from playwright.sync_api import sync_playwright
from profile_login import sign_in, saved

serve_standalone = runpy.run_path(str(Path(__file__).with_name('playtest-refinery-projects.py')))['serve_standalone']
PRODUCTS = {
    'Бензиновая смесь', 'СУГ', 'Вакуумный газойль', 'Тяжёлый газойль коксования',
    'Нефтяной кокс', 'Депарафинизированное ДТ',
}


def number(text):
    return float(re.search(r'-?[\d\s]+(?:,\d+)?', text).group().strip().replace(',', '.').translate(
        {ord(c): None for c in ' \xa0\u202f'}))


def sales_today(page):
    page.wait_for_function(r"() => /\d/.test(document.querySelector('#total-sales').textContent)", timeout=120000)
    assert page.locator('[data-horizon="day"]').get_attribute('aria-pressed') == 'true'
    return number(page.locator('#total-sales').inner_text())


def check(page, url):
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(url)
    sign_in(page)
    picker = page.locator('#installation-select')
    repair = page.locator('#repair-outlets')

    def select(label):
        option = picker.locator('option').filter(has_text=label)
        picker.select_option(option.get_attribute('value'))

    select('Железнодорожная отгрузка')
    assert not repair.is_visible()
    previous = set(picker.locator('option').all_text_contents())
    page.locator('[data-remove-installation]').click()
    assert 'Железнодорожная отгрузка' in page.locator('#remove-info').inner_text()
    page.locator('#remove-dialog [value="remove"]').click()
    repair.wait_for()
    without_rail = set(picker.locator('option').all_text_contents())
    assert len(previous - without_rail) == 1
    assert sales_today(page) == 0, 'Удаление товарной ж/д отгрузки должно остановить продажу'

    select('Товарный парк')
    diagnosis = page.locator('.outlet-reason').inner_text()
    assert all(product in diagnosis for product in PRODUCTS), diagnosis
    assert 'млн $' in page.locator('.outlet-reason [data-repair]').inner_text()
    repair.click()
    repair.wait_for(state='hidden')
    stations = set(picker.locator('option').all_text_contents()) - without_rail
    assert len(stations) == len(PRODUCTS), stations
    assert {name.split(' · ')[1] for name in stations} == PRODUCTS, stations
    assert not page.locator('[data-repair]').is_visible()
    restored = sales_today(page)
    assert restored > 10000, f'Проверяется суточный выпуск завода, получено всего {restored} т'

    page.locator('#balance-tab').click()
    rows = page.locator('[data-ledger-sales] tbody tr[data-material]')
    rows.first.wait_for(state='attached', timeout=120000)
    lots = rows.evaluate_all('rs => rs.map(r => [r.cells[0].textContent.split(" · ")[0], r.cells[3].textContent])')
    assert {name for name, mass in lots if number(mass) > 0} == PRODUCTS, lots
    assert abs(sum(number(mass) for _, mass in lots) - restored) < 1
    page.reload()
    picker.locator('option').filter(has_text='Сдача · Нефтяной кокс').wait_for(state='attached')
    assert set(picker.locator('option').all_text_contents()) == without_rail | stations
    assert not repair.is_visible()
    select('Товарный парк')
    assert not page.locator('[data-repair]').is_visible()
    assert abs(sales_today(page)-restored) < 1, 'Повторный расчёт сохранённой схемы изменил суточную сдачу'
    assert not errors, errors
    return restored


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('html', type=Path, nargs='?', default=Path('dist/index.html'))
    parser.add_argument('--browser', choices=['chromium', 'webkit'], default='chromium')
    parser.add_argument('--executable')
    args = parser.parse_args()
    with serve_standalone(args.html.read_bytes()) as url, sync_playwright() as pw:
        browser = getattr(pw, args.browser).launch(executable_path=args.executable)
        try:
            page = browser.new_page(viewport={'width': 1440, 'height': 900})
            sold = check(page, url)
            print(f'{args.browser}: 0 → {sold:g} т/сут, 6 сортов в журнале продаж, повторный расчёт совпал.')
        finally:
            browser.close()
