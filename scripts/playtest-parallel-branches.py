#!/usr/bin/env python3
"""Build a working dual-electrolyser refinery through real player controls.

The wiring phase exercises the current UI. The operating phase still requires
the legacy clock and mutable simulation rates. See playtest-refinery-projects.py
for current header checks.

python3 scripts/playtest-parallel-branches.py dist/index.html --browser chromium --output /tmp/refinery-branches

Requires Python Playwright and its matching browser. The saved world is only
read for checks of actual physical rates, sales, connectivity and persistence.
"""
import argparse
import hashlib
import json
from pathlib import Path
import runpy
import time

from playwright.sync_api import sync_playwright
from profile_login import sign_in


HERE = Path(__file__).parent
base = runpy.run_path(str(HERE / 'playtest-from-scratch.py'))
network = runpy.run_path(str(HERE / 'check-process-network.py'))
Operator, options = base['Operator'], base['options']
URL = 'https://refinery-branches-test.invalid/'
H2 = 'Водород'
OIL = 'Дистилляты на гидроочистку'
WATER = 'Промывная вода'
CAUSTIC = 'Щелочной раствор электролизёра'


def snapshot(page):
    return network['record'](page, 'empty')['world']


def snap_branch(world, source, dest, material=None):
    nodes = {n['id']: n for n in world['nodes']}
    candidates = [e for e in world['edges'] if not e.get('groupId') and
                  nodes[e['from']]['groupId'] == source and nodes[e['to']]['groupId'] == dest
                  and (material is None or material in e['materials'])]
    assert len(candidates) == 1, (source, dest, [e['id'] for e in candidates])
    e, = candidates
    return {'id': e['id'], 'from': e['from'], 'to': e['to'], 'material': e['materials'][0],
            'priority': e.get('headerInletPriority', 'normal'),
            'deliveryTph': (e.get('deliveryRates') or [0])[0] * 3600,
            'limitTph': e['throughput'] * 3600}


def editor(ui, group, direction):
    if ui.page.locator('#finish-connections').is_visible():
        ui.click('#finish-connections')
    ui.page.locator('#installation-select').select_option(group)
    ui.click('[data-connections]')
    ui.click('#' + direction + '-routes')


def choose_route(ui, source, dest, medium):
    editor(ui, source, 'outgoing')
    page = ui.page
    for local, _ in options(page, '#local-port'):
        page.locator('#local-port').select_option(local)
        if medium not in dict(options(page, '#pipe-material')).values():
            continue
        page.locator('#pipe-material').select_option(label=medium)
        if dest not in dict(options(page, '#remote-group')):
            continue
        page.locator('#remote-group').select_option(dest)
        ports = options(page, '#remote-port')
        assert len(ports) == 1, (source, dest, medium, ports)
        page.locator('#remote-port').select_option(ports[0][0])
        return
    raise AssertionError((source, dest, medium, ui.text('#path-description')))


def wire(ui, source, dest, medium, reserve=False):
    choose_route(ui, source, dest, medium)
    if reserve:
        ui.page.locator('#receipt-priority').select_option('surplus')
    ui.click('#connect-route')
    assert snap_branch(snapshot(ui.page), source, dest)['priority'] == ('surplus' if reserve else 'normal')
    ui.click('#finish-connections')


def advance(ui, seconds):
    begin = ui.elapsed_seconds()
    ui.click('#balance-tab')
    ui.pause(False)
    try:
        until = time.monotonic() + 70
        while ui.elapsed_seconds() < begin + seconds:
            assert time.monotonic() < until, 'Модельное время не продвигается'
            ui.page.wait_for_timeout(160)
    finally:
        ui.pause(True)
    ui.click('#scheme-tab')
    return snapshot(ui.page)


def replay(page, out, report):
    ui = Operator(page, report)
    page.locator('#installation-select option').nth(1).wait_for(state='attached')
    ui.pause(True)
    ui.workspace('empty')
    ui.pause(True)
    assert len(options(page, '#installation-select')) == 1

    def build(kind):
        ui.build(kind)
        return ui.groups[kind]

    main, backup = build('card:6.07'), build('card:6.07')
    hydro = build('card:2.04')
    allocations = {}
    for key in ['import:water', 'import:caustic', 'dispatch:saltConcentrate', 'dispatch:spentElectrolyte',
                'dispatch:oxygen', 'import:distillate', 'dispatch:sweetDiesel', 'dispatch:acidGas',
                'dispatch:naphtha', 'dispatch:fuelGas', 'dispatch:loss']:
        allocations[key] = network['build_boundary'](ui, key)
    network['palette'](ui)
    ui.click('[data-category="lines"]')
    page.locator('#header-material').select_option('header:distillate')
    header = build('header:distillate')
    for producer in (main, backup):
        wire(ui, allocations['import:water'], producer, WATER)
        wire(ui, allocations['import:caustic'], producer, CAUSTIC)
    editor(ui, header, 'incoming')
    ui.click('#auto-connect-process')
    world = snapshot(page)
    import_main = allocations['import:distillate']
    initial = snap_branch(world, import_main, header)
    offtake = snap_branch(world, header, hydro)
    assert initial['material'] == offtake['material']
    ui.click('#finish-connections')

    editor(ui, hydro, 'incoming')
    hydrogen_ports = []
    for local, _ in options(page, '#local-port'):
        page.locator('#local-port').select_option(local)
        if H2 not in dict(options(page, '#pipe-material')).values():
            continue
        page.locator('#pipe-material').select_option(label=H2)
        hydrogen_ports = options(page, '#remote-group')
        break
    choices = dict(hydrogen_ports)
    assert main in choices and backup in choices and main in choices[main] and backup in choices[backup], choices
    report['duplicateChoices'] = hydrogen_ports
    page.locator('#remote-group').select_option(main)
    ui.click('#connect-route')
    first = snap_branch(snapshot(page), main, hydro)
    reserve = page.locator('#backup-supply details')
    reserve.locator('summary').click()
    choice = next((v for v, label in options(page, '#backup-supply select') if backup in label and H2 in label), None)
    assert choice is not None, ui.text('#backup-supply')
    page.locator('#backup-supply select').select_option(choice)
    assert page.get_by_role('combobox', name='Поставщик резервной подачи и получатель').count() == 1
    report['reserveOffer'] = ui.text('#backup-supply')
    page.screenshot(path=str(out / 'reserve-offer.png'))
    reserve.locator('button').click()
    world = snapshot(page)
    second = snap_branch(world, backup, hydro)
    assert second['priority'] == 'surplus' and second['to'] == first['to'] and second['from'] != first['from']
    assert snap_branch(world, main, hydro)['id'] == first['id']
    connected = page.locator('#connected-paths details')
    if not connected.evaluate('n => n.open'):
        connected.locator('summary').click()
    report['connectedRows'] = connected.locator('p').all_text_contents()
    assert any(backup in row and 'Резервная подача' in row for row in report['connectedRows']), report['connectedRows']
    assert any(main in row and hydro in row for row in report['connectedRows'])
    connected.locator('p').last.scroll_into_view_if_needed()
    page.screenshot(path=str(out / 'two-electrolysers.png'))
    ui.click('#finish-connections')

    spare_oil = network['build_boundary'](ui, 'import:distillate')
    wire(ui, spare_oil, header, OIL, reserve=True)
    spare = snap_branch(snapshot(page), spare_oil, header)
    page.locator('#installation-select').select_option(header)
    priorities = page.locator('[data-header-priority]')
    assert priorities.count() == 3
    spare_priority = page.locator(f'[data-header-priority="{spare["id"]}"]')
    assert spare_priority.input_value() == 'surplus'
    spare_priority.select_option('normal')
    assert snap_branch(snapshot(page), spare_oil, header)['priority'] == 'normal'
    spare_priority.select_option('surplus')
    report['header'] = {'group': header, 'main': initial, 'reserve': spare, 'offtake': offtake}
    priorities.last.scroll_into_view_if_needed()
    page.screenshot(path=str(out / 'liquid-header.png'))
    network['palette'](ui)
    ui.click('#connect-site')
    ui.click('#speed')
    page.locator('#time-period').select_option('day')
    page.locator('#time-duration').select_option('60')
    ui.click('#time-dialog button')
    page.locator('#time-dialog').wait_for(state='hidden')

    def rates(world):
        rack = allocations['dispatch:sweetDiesel']
        sold = sum(node['boundaryByMaterial'][node['inputs'][0]] for node in world['nodes']
                   if node['groupId'] == rack and node.get('boundaryByMaterial') and node['inputs'])
        return {
            'modelSeconds': world['time'], 'soldDieselT': sold,
            'main': snap_branch(world, main, hydro),
            'backup': snap_branch(world, backup, hydro),
            'liquidMain': snap_branch(world, import_main, header),
            'liquidReserve': snap_branch(world, spare_oil, header),
            'liquidToConsumer': snap_branch(world, header, hydro),
        }

    active = advance(ui, 7200)
    report['operating'] = rates(active)
    print('До переключения', report['operating'], flush=True)
    assert report['operating']['main']['deliveryTph'] > .01
    assert report['operating']['backup']['deliveryTph'] < .02
    assert report['operating']['soldDieselT'] > 1

    page.locator('#installation-select').select_option(main)
    ui.click('[data-service]')
    trial = advance(ui, 3600)
    report['failover'] = rates(trial)
    print('После остановки', report['failover'], flush=True)
    assert report['failover']['backup']['deliveryTph'] > .05
    assert report['failover']['main']['deliveryTph'] < .02
    assert report['failover']['soldDieselT'] > report['operating']['soldDieselT'] + 1
    assert report['failover']['liquidToConsumer']['deliveryTph'] > 0

    page.locator('#installation-select').select_option(import_main)
    ui.click('[data-service]')
    trial = advance(ui, 3600)
    report['liquidFailover'] = rates(trial)
    assert report['liquidFailover']['liquidMain']['deliveryTph'] < .02
    assert report['liquidFailover']['liquidReserve']['deliveryTph'] > 1
    assert report['liquidFailover']['liquidToConsumer']['deliveryTph'] > 1
    assert report['liquidFailover']['soldDieselT'] > report['failover']['soldDieselT'] + 1
    page.locator('#installation-select').select_option(header)
    report['headerMeters'] = ui.text('#header-meters')
    assert all(group in report['headerMeters'] for group in (import_main, spare_oil, hydro))
    page.locator('#header-meters .kv').last.scroll_into_view_if_needed()
    page.screenshot(path=str(out / 'liquid-failover.png'))

    stored_edges = sorted((e['id'], e['from'], e['to'], e.get('headerInletPriority')) for e in trial['edges'] if not e.get('groupId'))
    own_groups = dict(options(page, '#installation-select'))
    ui.workspace('demo')
    assert own_groups != dict(options(page, '#installation-select'))
    ui.workspace('empty')
    page.reload()
    page.wait_for_function("() => document.querySelector('#installation-select').options.length>5")
    assert own_groups == dict(options(page, '#installation-select'))
    assert 'Продолжить' in page.locator('#pause').get_attribute('aria-label')
    restored = snapshot(page)
    actual = sorted((e['id'], e['from'], e['to'], e.get('headerInletPriority')) for e in restored['edges'] if not e.get('groupId'))
    assert actual == stored_edges and restored['time'] == trial['time'] and restored['cash'] == trial['cash']
    report['restored'] = {'groups': len(restored['groups']), 'externalLines': len(actual), 'time': restored['time']}
    ui.click('#balance-tab')
    period = page.locator('[data-ledger-kind]')
    level = page.locator('[data-ledger-level]')
    report['reports'] = []
    for term in ('day', 'week', 'month', 'year'):
        period.select_option(term)
        for scope in ('plant', 'installation', 'process'):
            level.select_option(scope)
            if scope in ('installation', 'process'):
                page.locator('[data-ledger-installation]').select_option(hydro)
            if scope == 'process':
                page.locator('[data-ledger-process]').select_option(index=1)
            assert page.locator('[data-ledger-materials] tr[data-material]').count() > 0, (term, scope)
            report['reports'].append([term, scope])
    page.screenshot(path=str(out / 'process-report.png'))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('html', type=Path)
    parser.add_argument('--browser', choices=['chromium', 'webkit'], default='chromium')
    parser.add_argument('--executable')
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    html = args.html.read_bytes()
    out = args.output / args.browser
    out.mkdir(parents=True, exist_ok=True)
    report = {'sha256': hashlib.sha256(html).hexdigest(), 'builds': [], 'errors': []}
    with sync_playwright() as pw:
        browser = getattr(pw, args.browser).launch(executable_path=args.executable)
        page = browser.new_page(viewport={'width': 1440, 'height': 950})
        page.set_default_timeout(12000)
        page.set_default_navigation_timeout(90000)
        page.on('pageerror', lambda error:report['errors'].append(str(error)))
        page.route(URL, lambda route:route.fulfill(body=html, content_type='text/html; charset=utf-8'))
        report['browser'] = args.browser + ' ' + browser.version
        try:
            page.goto(URL)
            if page.locator('#login-user').count():
                sign_in(page)
            replay(page, out, report)
            assert not report['errors'], report['errors']
        except Exception as error:
            report['failure'] = str(error)
            report['inspector'] = page.locator('#inspector').inner_text()[:3500]
            page.screenshot(path=str(out / 'failure.png'))
            raise
        finally:
            (out / 'result.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
            browser.close()


if __name__ == '__main__':
    main()
