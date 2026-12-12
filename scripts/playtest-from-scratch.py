#!/usr/bin/env python3
"""Build and operate a fresh refinery using only the standalone game's visible UI.

Requires the Python Playwright package and a matching installed browser.
Example: python3 scripts/playtest-from-scratch.py dist/index.html --browser chromium
"""
import argparse
import hashlib
import json
from pathlib import Path
import runpy
import re

from playwright.sync_api import sync_playwright
from profile_login import sign_in, saved

serve_standalone = runpy.run_path(str(Path(__file__).with_name("playtest-refinery-projects.py")))["serve_standalone"]

OIL = 'Нефть сырая'
WATER = 'Промывная вода'
HYDROGEN = 'Водород'
BRINE = 'Дренаж ЭЛОУ'
NAPHTHA = 'Нафта на гидроочистку'
DISTILLATE = 'Дистилляты на гидроочистку'
VGO = 'Вакуумный газойль'
RESIDUE = 'Гудрон'
DIESEL = 'Депарафинизированное ДТ'
COKE = 'Нефтяной кокс'
COKER_GASOIL = 'Тяжёлый газойль коксования'
LPG = 'СУГ'
FUEL = 'Топливный газ'
ACID = 'Сероводород на очистку'
LOSS = 'Учитываемые потери'
PRIMARY = [NAPHTHA, DISTILLATE, VGO, RESIDUE]
SECONDARY = [DIESEL, COKE, COKER_GASOIL, LPG]


def number(text):
    compact = ''.join(text.split()).replace(',', '.').replace('−', '-')
    value = re.match(r'-?\d+(?:\.\d+)?', compact)
    if not value:
        raise ValueError(f'Число отсутствует в показании {text!r}')
    return float(value.group())


def options(page, selector):
    return page.locator(selector + ' option').evaluate_all('(items) => items.map(o => [o.value, o.textContent])')


class Operator:
    def __init__(self, page, report):
        self.page = page
        self.report = report
        self.groups = {}
        self.horizon = 'day'
        self.dialogs = []
        page.on('dialog', self.confirm)

    def confirm(self, dialog):
        self.dialogs.append(dialog.message)
        dialog.accept()

    def click(self, selector):
        self.page.locator(selector).click()

    def text(self, selector):
        return self.page.locator(selector).inner_text().strip()

    def pause(self, paused):
        button = self.page.locator('#pause')
        if self.page.locator('#year-day').count():
            if button.get_attribute('aria-pressed') == str(paused).lower():
                button.click()
            assert button.get_attribute('aria-pressed') == str(not paused).lower()
            return
        if ('Продолжить' in button.get_attribute('aria-label')) != paused:
            button.click()
        assert ('Продолжить' in button.get_attribute('aria-label')) == paused

    def workspace(self, name):
        self.click('#workspace-menu')
        self.click('#open-' + name)
        self.page.locator('#workspace-dialog').wait_for(state='hidden')
        self.page.wait_for_function("name => document.getElementById('open-' + name).getAttribute('aria-current') === 'true'", arg=name)

    def build(self, key):
        before = dict(options(self.page, '#installation-select'))
        if self.page.locator('#empty-build').is_visible():
            self.click('#empty-build')
        elif self.page.locator('#build-toggle').get_attribute('aria-pressed') != 'true':
            self.click('#build-toggle')
        button = self.page.locator(f'[data-build="{key}"]')
        if not button.is_visible():
            categories = self.page.locator('[data-category]').evaluate_all('buttons => buttons.map(b => b.dataset.category)')
            for category in categories:
                self.click(f'[data-category="{category}"]')
                if button.is_visible():
                    break
                sections = self.page.locator('#build-section')
                if sections.is_visible():
                    for section, _ in options(self.page, '#build-section'):
                        sections.select_option(section)
                        if button.is_visible():
                            break
                if button.is_visible():
                    break
        assert button.is_visible() and button.is_enabled(), f'Комплект {key} недоступен. {self.text("#inspector")}'
        button.click()
        if key == 'source':
            self.page.locator('#plant').click()
        else:
            self.click('#place-nearby')
        after = dict(options(self.page, '#installation-select'))
        added = after.keys() - before.keys()
        assert len(added) == 1, f'{key}: {self.text("#toast")}'
        self.groups[key], = added
        self.report['builds'].append(after[self.groups[key]])
        if self.page.locator('#finish-connections').is_visible():
            self.click('#finish-connections')

    def outgoing(self, source):
        if self.page.locator('#finish-connections').is_visible():
            self.click('#finish-connections')
        self.page.locator('#installation-select').select_option(self.groups[source])
        self.click('[data-connections]')
        self.click('#outgoing-routes')

    def reject_gas_line(self):
        # The source diagram puts both oil tanks on the centreline; the angled
        # intake and outlet are visible on opposite sides. Use ordinary map hits.
        self.page.locator('#installation-select').select_option(self.groups['source'])
        self.click('#build-toggle')
        self.click('[data-category="lines"]')
        self.click('[data-line="gas"]')
        canvas = self.page.locator('#plant')
        box = canvas.bounding_box()
        scale = number(self.text('#zoom-value')) / 100
        for x, y in [(160, -15), (0, -75)]:
            canvas.click(position={'x': box['width'] / 2 + x * scale, 'y': box['height'] / 2 + y * scale})
        warning = self.text('#path-description')
        assert self.page.locator('#connect-route').is_disabled() and 'совместим' in warning
        self.report['rejected'] = warning
        self.click('#finish-connections')

    def prepare(self, medium, dest, local_prefix=None, remote_prefix=None):
        page = self.page
        for key, name in options(page, '#local-port'):
            if local_prefix and not name.startswith(local_prefix):
                continue
            page.locator('#local-port').select_option(key)
            if medium not in dict(options(page, '#pipe-material')).values():
                continue
            page.locator('#pipe-material').select_option(label=medium)
            if self.groups[dest] not in dict(options(page, '#remote-group')):
                continue
            page.locator('#remote-group').select_option(self.groups[dest])
            ports = [(k, n) for k, n in options(page, '#remote-port') if not remote_prefix or n.startswith(remote_prefix)]
            if not ports:
                continue
            assert len(ports) == 1, f'Выберите аппарат-получатель: {ports}'
            page.locator('#remote-port').select_option(ports[0][0])
            return self.text('#path-description')
        return None

    def connect(self, source, medium, dest, local=None, remote=None):
        self.outgoing(source)
        description = self.prepare(medium, dest, local, remote)
        assert description, f'{source} → {dest} ({medium}, {local}, {remote}): {self.text("#inspector")}'
        before = self.page.locator('#connected-paths [data-reroute]').count()
        self.click('#connect-route')
        after = self.page.locator('#connected-paths [data-reroute]').count()
        assert after == before + 1, f'{description}: {self.text("#toast")}'
        self.report['connections'].append([medium, description])

    def ledger(self, horizon=None):
        self.horizon = horizon or self.horizon
        self.click('#balance-tab')
        self.click(f'[data-ledger-horizon="{self.horizon}"]')
        check = self.page.locator('[data-ledger-check]')
        check.wait_for(timeout=120000)
        assert check.get_attribute('data-state') == 'closed', self.text('.ledger-residual')
        mass = dict(self.page.locator('.ledger-accounts [data-field]').evaluate_all(
            "rows => rows.map(r => [r.querySelector('dt').textContent,r.querySelector('dd').textContent])"))
        mass['Невязка баланса'] = self.text('.ledger-residual strong')
        mass['Отгружено продукции'] = mass['Отгрузка']
        cash = dict(self.page.locator('[data-ledger-cash] tbody tr').evaluate_all(
            "rows => rows.map(r => [r.cells[0].textContent,r.cells[1].textContent])"))
        # Sum over the full period, including separate terminals and grades.
        rows = self.page.locator('[data-ledger-materials] tbody tr[data-material]').evaluate_all(
            "rows => rows.map(r => [r.cells[0].textContent,r.cells[2].textContent,r.cells[7].textContent])")
        products = {}
        for material, received, sold in rows:
            if number(received) > 0:
                mass[material] = received
            if number(sold) > 0:
                products[material] = sold
        return {'clock': self.text('[data-ledger-status]'), 'mass-ledger': mass,
                'products-ledger': products, 'cash-ledger': cash}

    def elapsed_seconds(self):
        if self.page.locator('#year-day').count():
            return int(self.page.locator('#year-day').input_value()) * 86400
        days, hour, minute, second = map(int, re.findall(r'\d+', self.text('#clock')))
        return days * 86400 + hour * 3600 + minute * 60 + second

    def inspect_shipments(self, products, horizon):
        snapshot = self.ledger(horizon)
        assert all(number(snapshot['products-ledger'].get(product, '0')) >= .1 for product in products), snapshot
        assert abs(number(snapshot['mass-ledger']['Невязка баланса'])) <= .01
        assert number(snapshot['cash-ledger']['Выручка']) > 0
        self.click('#scheme-tab')
        return snapshot

    def reroute(self, medium, dest):
        self.outgoing('primaryStorage')
        paths = self.page.locator('#connected-paths details')
        if paths.get_attribute('open') is None:
            paths.locator('summary').click()
        row = paths.locator('p').filter(has_text=medium)
        assert row.count() == 1, f'Неоднозначная линия {medium}: {paths.inner_text()}'
        row.locator('xpath=following-sibling::*[1]').locator('[data-reroute]').click()
        self.page.locator('#remote-group').select_option(self.groups[dest])
        ports = options(self.page, '#remote-port')
        assert len(ports) == 1, ports
        description = self.text('#path-description')
        self.click('#connect-route')
        self.report['rerouted'].append([medium, description])
        self.outgoing('primaryStorage')
        assert self.prepare(medium, 'primaryRail'), f'Старая отгрузка {medium} всё ещё подключена'
        assert not self.prepare(medium, dest), f'Новая линия {medium} ещё свободна'

    def disconnect_water(self):
        self.outgoing('waterSupply')
        paths = self.page.locator('#connected-paths details')
        if paths.get_attribute('open') is None:
            paths.locator('summary').click()
        paths.locator('[data-disconnect]').click()
        assert self.page.locator('#connected-paths [data-disconnect]').count() == 0
        assert self.prepare(WATER, 'avt'), 'После отключения маршрут воды не освободился'
        self.report['disconnected'] = [WATER]
        self.connect('waterSupply', WATER, 'avt')

    def primary(self):
        self.workspace('empty')
        self.pause(True)
        assert len(options(self.page, '#installation-select')) == 1
        self.report['start'] = self.ledger()
        assert number(self.report['start']['mass-ledger']['Начальный запас']) == 0
        self.click('#scheme-tab')
        for key in ['source', 'waterSupply', 'avt', 'wastewater', 'primaryStorage', 'primaryRail']:
            self.build(key)
        self.reject_gas_line()
        self.outgoing('waterSupply')
        assert not self.prepare(WATER, 'primaryRail'), 'Вода ошибочно доступна для жд отгрузки'
        assert not self.prepare(WATER, 'avt', remote_prefix='Подогрев нефти'), 'Вода ошибочно доступна для нефтяного входа'
        self.connect('source', OIL, 'avt')
        assert not self.prepare(OIL, 'avt'), 'Разрешено повторить существующую нефтяную линию'
        self.connect('waterSupply', WATER, 'avt')
        self.disconnect_water()
        self.connect('avt', BRINE, 'wastewater')
        for medium in PRIMARY:
            self.connect('avt', medium, 'primaryStorage')
            self.connect('primaryStorage', medium, 'primaryRail')
        self.report['primary'] = self.inspect_shipments(PRIMARY, 'day')
        assert number(self.report['primary']['mass-ledger'][WATER]) > 0
        print('Первичные отгрузки:', self.report['primary']['products-ledger'], flush=True)

    def secondary(self):
        for key in ['hydrogenSupply', 'diesel', 'coker', 'offsites', 'tank', 'market']:
            self.build(key)
        self.reroute(DISTILLATE, 'diesel')
        self.reroute(RESIDUE, 'coker')
        for target in ['Реактор гидроочистки ДТ', 'Реактор депарафинизации']:
            self.connect('hydrogenSupply', HYDROGEN, 'diesel', remote=target)
        for source, medium, dest, local in [
            ('coker', COKE, 'tank', None), ('coker', COKER_GASOIL, 'tank', None),
            ('coker', LPG, 'tank', None), ('coker', FUEL, 'offsites', None),
            ('coker', NAPHTHA, 'primaryStorage', None), ('coker', DISTILLATE, 'primaryStorage', None),
            ('diesel', DIESEL, 'tank', None), ('diesel', LPG, 'tank', None),
            ('diesel', ACID, 'offsites', None), ('diesel', LOSS, 'offsites', None),
            *[('diesel', m, d, p) for m,d in [(NAPHTHA,'primaryStorage'),(FUEL,'offsites')]
              for p in ['Отпарная колонна', 'Стабилизатор и охлаждение']],
        ]:
            self.connect(source, medium, dest, local=local)
        for medium in SECONDARY:
            self.connect('tank', medium, 'market')
        warm = self.inspect_shipments(SECONDARY, 'day')
        self.report['secondary'] = self.inspect_shipments(SECONDARY, 'week')
        now = self.report['secondary']
        assert number(now['mass-ledger'][HYDROGEN]) > 0
        for product in SECONDARY:
            assert number(now['products-ledger'][product]) > number(warm['products-ledger'][product])
        for product in [DISTILLATE, RESIDUE]:
            assert product not in now['products-ledger'] and product not in warm['products-ledger']
        self.report['preComparison'] = warm
        print('После расширения:', self.report['secondary']['products-ledger'], flush=True)

    def persistence(self):
        before = self.ledger()
        saved(self.page)
        self.page.reload()
        self.page.locator('#account').wait_for()
        self.pause(True)
        assert self.ledger() == before, 'Баланс или время изменились после восстановления на паузе'
        self.page.wait_for_timeout(450)
        assert self.ledger() == before, 'Модель продвинулась на паузе'
        self.click('#scheme-tab')
        inventory = options(self.page, '#installation-select')
        self.workspace('demo')
        assert inventory != options(self.page, '#installation-select'), 'Демо подменено собственной схемой'
        self.workspace('empty')
        assert inventory == options(self.page, '#installation-select'), 'Не восстановлен собственный перечень установок'
        assert self.ledger() == before, 'Возвращение с демо изменило баланс'
        self.report['restored'] = {'groups': len(inventory) - 1, 'clock': before['clock'], 'dialogs': self.dialogs}


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('html', type=Path)
    cli.add_argument('--browser', choices=['chromium', 'webkit'], default='chromium')
    cli.add_argument('--executable')
    cli.add_argument('--smoke', action='store_true', help='Проверить первичную очередь и сохранение')
    cli.add_argument('--output', type=Path, help='Записать измеренный баланс и перечень проложенных маршрутов как JSON')
    args = cli.parse_args()
    bundle = args.html.read_bytes()
    report = {'sha256': hashlib.sha256(bundle).hexdigest(), 'builds': [], 'connections': [], 'rerouted': [], 'errors': []}
    try:
        with serve_standalone(bundle) as url, sync_playwright() as pw:
            browser = getattr(pw, args.browser).launch(executable_path=args.executable)
            report['browser'] = f'{args.browser} {browser.version}'
            page = browser.new_page(viewport={'width': 1360, 'height': 920})
            page.set_default_timeout(15000)
            page.on('pageerror', lambda error: report['errors'].append(str(error)))
            page.goto(url)
            if page.locator('#login-user').count():
                sign_in(page)
            operator = Operator(page, report)
            operator.primary()
            if not args.smoke:
                operator.secondary()
            operator.persistence()
            assert not report['errors'], report['errors']
            print('Восстановление на паузе:', report['restored']['clock'], flush=True)
            browser.close()
    finally:
        if args.output:
            args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')


if __name__ == '__main__':
    main()
