#!/usr/bin/env python3
"""Play the process-network release via its ordinary GUI in a new browser session.

This historical scenario expects the previous downstream suggestions and
running simulation. Its operating phase needs migration to the forecast model.
Current construction and shipment checks are in playtest-from-scratch.py.

Pass --previous V4.html to make two genuine old saves in the same browser origin
before loading the new standalone. No world objects or saved states are injected.
Evidence is written outside the repo to the directory passed to --output.

Requires Python Playwright and its matching Chromium or WebKit build. Example:
  python3 scripts/check-process-network.py dist/index.html --previous V4.html \
      --browser webkit --output /tmp/refinery-playtest
"""
import argparse
import gzip
import hashlib
import json
from pathlib import Path
import re
import runpy
import time

from playwright.sync_api import sync_playwright
from profile_login import sign_in, saved as wait_saved


HELPERS = runpy.run_path(str(Path(__file__).with_name('playtest-from-scratch.py')))
Operator = HELPERS['Operator']
options = HELPERS['options']
number = HELPERS['number']
URL = 'https://refinery-network-playtest.invalid/'
KEY = {'demo': 'fraktsiya.world.urals-dual-avt-5mt-v1', 'empty': 'fraktsiya.world.empty-layout-v1'}


from browser_saves import read_browser_save

def record(page, site):
    """Read the game's normal save after a user action, solely for verification."""
    if page.locator('#login-user').count():
        wait_saved(page)
    return read_browser_save(page, KEY[site])


def by_id(items):
    return {item['id']: item for item in items}


def save_evidence(output, name, world):
    with gzip.open(output / (name + '.json.gz'), 'wt', encoding='utf-8') as file:
        json.dump(world, file, ensure_ascii=False, separators=(',', ':'))


def external_edges(world):
    return [edge for edge in world['edges'] if not edge.get('groupId')]


def add_old_blueprint(ui, code, kind):
    before = dict(options(ui.page, '#installation-select'))
    ui.click('#library-tab')
    ui.page.locator('#library-kind').select_option(kind)
    ui.click(f'#library-results [data-id="{code}"]')
    ui.click('[data-place="offsite"]' if kind == 'offsites' else '[data-place="reference"]')
    ui.click('#place-nearby')
    added = dict(options(ui.page, '#installation-select')).keys() - before.keys()
    assert len(added) == 1, 'Старая версия не разместила выбранный объект'
    return added.pop()


def old_saves(ui):
    ui.pause(True)
    card = add_old_blueprint(ui, '3.01', 'cards')
    page = ui.page
    part = next(n for n in record(page, 'demo')['world']['nodes']
                if n.get('groupId') == card and n['equipmentType'] not in ['inlet', 'outlet'])
    ui.click(f'[data-object="{part["id"]}"]')
    ui.click('[data-service]')
    service = add_old_blueprint(ui, 'P07', 'offsites')
    ui.click('.service-links summary')
    client = page.locator('[data-dependency]').first
    client.check()
    demo = record(page, 'demo')
    assert by_id(demo['world']['nodes'])[part['id']]['online'] is False
    assert demo['world']['serviceDependencies']
    ui.workspace('empty')
    ui.build('source')
    ui.pause(False)
    ui.click('#balance-tab')
    page.wait_for_function("() => parseFloat(document.getElementById('metric-input').textContent)>0")
    ui.pause(True)
    personal = record(page, 'empty')
    ui.click('#scheme-tab')
    ui.workspace('demo')
    assert demo['version'] == personal['version'] == 4
    return {'demo': demo, 'empty': personal}, card, service, part['id']


def compare_old_stock(previous, current):
    assert current[:len(previous)] == previous, 'Изменился остаток ранее существовавшей среды'
    assert all(value == 0 for value in current[len(previous):]), 'При обновлении возник фиктивный запас'


def check_upgrade(ui, old, card, service, stopped, output):
    page = ui.page
    summary = {}
    for site in ['demo', 'empty']:
        if site == 'empty':
            ui.workspace(site)
        assert 'Продолжить' in page.locator('#pause').get_attribute('aria-label')
        # Toggling the inspector forces a regular save while the simulation is paused.
        ui.click('#inspect-toggle')
        ui.click('#inspect-toggle')
        current = record(page, site)
        previous = old[site]['world']
        world = current['world']
        assert current['version'] > old[site]['version']
        groups = by_id(world['groups'])
        assert groups.keys() == by_id(previous['groups']).keys()
        for group in previous['groups']:
            restored = groups[group['id']]
            assert (restored['x'], restored['y']) == (group['x'], group['y'])
        for field in ['cash', 'time', 'initial', 'input', 'sold', 'offsite', 'purchases', 'revenue', 'operating', 'construction']:
            assert world[field] == previous[field], f'{site}: {field}'
        for field in ['soldByMaterial', 'inputByMaterial', 'offsiteByMaterial']:
            compare_old_stock(previous[field], world[field])
        nodes, edges = by_id(world['nodes']), by_id(world['edges'])
        for node in previous['nodes']:
            if node.get('groupId') != card:
                compare_old_stock(node['stock'], nodes[node['id']]['stock'])
                if node.get('finished') is not None:
                    compare_old_stock(node['finished'], nodes[node['id']]['finished'])
            if node['id'] in nodes:
                restored = nodes[node['id']]
                assert (restored['x'], restored['y']) == (node['x'], node['y'])
        for edge in previous['edges']:
            if edge.get('groupId') == card:
                continue
            restored = edges[edge['id']]
            assert (edge['from'], edge['to']) == (restored['from'], restored['to'])
            assert len(restored['cells']) == len(edge['cells'])
            for previous_cell, cell in zip(edge['cells'], restored['cells']):
                compare_old_stock(previous_cell, cell)
        assert previous.get('serviceDependencies') == world.get('serviceDependencies')
        if site == 'demo':
            group = by_id(world['groups'])[card]
            assert group['type'] == 'card:3.01' and not group.get('qualitative')
            assert nodes[stopped].get('online') is False
            assert by_id(world['groups'])[service]['offsiteId'] == 'P07'
            assert any(n.get('recipe') for n in nodes.values() if n.get('groupId') == card)
            assert any(e['cells'] and not e.get('schematic') for e in edges.values() if e.get('groupId') == card)
            page.locator('#installation-select').select_option(card)
            assert page.locator('[data-auto-connect]').is_visible()
            page.screenshot(path=str(output / 'migrated-process.png'))
        summary[site] = {'groups': len(world['groups']), 'time': world['time'], 'cash': world['cash'],
                         'oldMaterials': len(previous['inputByMaterial']), 'materials': len(world['inputByMaterial'])}
    return summary


def assert_no_old_library(page):
    assert page.locator('#library-tab, #library').count() == 0


def game_page(browser, initial):
    context = browser.new_context(viewport={'width': 1440, 'height': 950})
    page = context.new_page()
    page.set_default_timeout(6000)
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    content = [initial]
    page.route(URL, lambda route: route.fulfill(body=content[0], content_type='text/html; charset=utf-8'))
    page.goto(URL)
    if page.locator('#login-user').count():
        sign_in(page)
    ui = Operator(page, {'builds': [], 'connections': [], 'rerouted': []})
    return context, ui, content, errors


def palette(ui):
    if ui.page.locator('#empty-build').is_visible():
        ui.click('#empty-build')
    elif ui.page.locator('#build-toggle').get_attribute('aria-pressed') != 'true':
        ui.click('#build-toggle')


def build_boundary(ui, key):
    mode, _ = key.split(':')
    page = ui.page
    palette(ui)
    ui.click('[data-category="offsite"]')
    page.locator('#build-offsite-scope').select_option('boundaries')
    page.locator('#boundary-mode').select_option(mode)
    page.locator('#boundary-material').select_option(key)
    ui.build(key)
    return ui.groups[key]


def auto_connect(ui, group=None):
    if group:
        ui.page.locator('#installation-select').select_option(group)
        ui.click('[data-auto-connect]')
    else:
        palette(ui)
        ui.click('#connect-site')
    return record(ui.page, 'empty')['world']


def set_supply(ui, group, percent):
    page = ui.page
    for node in record(page, 'empty')['world']['nodes']:
        if node.get('groupId') != group:
            continue
        page.locator('#installation-select').select_option(group)
        ui.click(f'[data-object="{node["id"]}"]')
        slider = page.locator('#load')
        slider.focus()
        slider.press('Home')
        for _ in range(percent):
            slider.press('ArrowRight')
        assert int(slider.input_value()) == percent
        slider.press('Tab')


def check_menu(ui, output):
    page = ui.page
    assert_no_old_library(page)
    palette(ui)
    ui.click('[data-category="process"]')
    section = page.locator('#build-section')
    names = dict(options(page, '#build-section'))
    assert {'primary','secondary','blending'} <= names.keys(), names
    by_section = {}
    for key in ['primary', 'secondary', 'blending']:
        section.select_option(key)
        by_section[key] = page.locator('#inspector [data-build^="card:"]').evaluate_all('buttons => buttons.map(b => b.dataset.build)')
    offerings = [key for group in by_section.values() for key in group]
    assert len(offerings) == len(set(offerings)), 'Один вариант установки размещён больше чем в одном разделе'
    card_ids = {key.split(':')[1] for key in offerings}
    assert len(card_ids) == 56, f'В строительстве есть только {len(card_ids)} исходных карточек'
    section.select_option('secondary')
    classes = dict(options(page, '#build-feed'))
    filters = {}
    for key, name in classes.items():
        if not key:
            continue
        page.locator('#build-feed').select_option(key)
        cards = page.locator('#inspector [data-build]').evaluate_all('nodes => nodes.map(n => n.dataset.build)')
        assert cards, f'Пустая категория сырья {name}'
        filters[name] = cards
        if 'card:3.01' in cards:
            page.screenshot(path=str(output / 'secondary-feed-menu.png'))
    assert len(filters) >= 3 and len(set(tuple(keys) for keys in filters.values())) >= 3
    assert 'card:3.01' in filters['Нафта и бензиновые компоненты']
    assert 'card:3.01' not in filters['Тяжёлые остатки']
    assert 'card:4.02' in filters['Тяжёлые остатки']
    assert 'card:4.02' not in filters['Нафта и бензиновые компоненты']
    page.locator('#build-feed').select_option('')
    assert not page.locator('#all-cards').is_visible()
    return {'sections': names, 'installedTypesBySection': by_section, 'cardsByFeed': filters}


def build_downstream(ui, producer, material, recipient):
    """Follow a product's construction suggestion on the producing installation."""
    page = ui.page
    before = dict(options(page, '#installation-select'))
    page.locator('#installation-select').select_option(producer)
    inspector = page.locator('#inspector')
    inspector.get_by_text('Куда направить продукцию', exact=True).click()
    product = inspector.locator('details > summary').filter(has_text=re.compile('^' + re.escape(material) + '$'))
    product.click()
    inspector.locator(f'[data-build-process="{recipient}"]:visible').click()
    ui.click('#place-nearby')
    added = dict(options(page, '#installation-select')).keys() - before.keys()
    assert len(added) == 1, (material, recipient, added)
    ui.groups[recipient], = added
    if page.locator('#finish-connections').is_visible():
        ui.click('#finish-connections')
    return ui.groups[recipient]


def find_route(world, source, target, material):
    nodes = by_id(world['nodes'])
    found = [e for e in external_edges(world) if nodes[e['from']].get('groupId') == source
             and nodes[e['to']].get('groupId') == target and material in e['materials']]
    assert len(found) == 1, f'{source} → {target}, среда {material}, найдено линий: {len(found)}'
    return found[0]


def validate_routes(world):
    nodes = by_id(world['nodes'])
    used = set()
    for edge in external_edges(world):
        source, target = nodes[edge['from']], nodes[edge['to']]
        for material in edge['materials']:
            key = (source['id'], target['id'], material)
            assert material in source['outputs'] and material in target['inputs'], key
            assert key not in used, f'Дублируется адресный маршрут {key}'
            used.add(key)
    return used


def operate(ui, seconds):
    ui.click('#balance-tab')
    start = ui.elapsed_seconds()
    ui.pause(False)
    deadline = time.monotonic() + 60
    try:
        while ui.elapsed_seconds() < start + seconds:
            if time.monotonic() > deadline:
                raise AssertionError('Модельные часы остановились')
            ui.page.wait_for_timeout(120)
    finally:
        ui.pause(True)
    ledger = ui.ledger()
    assert abs(number(ledger['mass-ledger']['Невязка баланса'])) <= .01
    ui.click('#scheme-tab')
    return record(ui.page, 'empty')['world'], ledger


def one_material(world, group):
    materials = {i for n in world['nodes'] if n.get('groupId') == group for i in n['inputs'] + n['outputs']}
    assert len(materials) == 1, (group, materials)
    return materials.pop()


def net_rate(before, after, material):
    dt = after['time'] - before['time']
    assert dt > 0
    return (after['soldByMaterial'][material] - before['soldByMaterial'][material]) * 3600 / dt


def processed_rate(before, after, group, feed):
    """Use cumulative reacted tonnes on the node treating this specific feed."""
    def reacted(world):
        nodes = [n for n in world['nodes'] if n.get('groupId') == group
                 and any(material == feed for material, _ in (n.get('recipe') or {}).get('inputs', []))]
        assert len(nodes) == 1 and len(nodes[0]['recipe']['inputs']) == 1, (group, feed)
        return nodes[0]['processedTonnes']
    return (reacted(after) - reacted(before)) * 3600 / (after['time'] - before['time'])


def network(ui, output):
    ui.workspace('empty')
    ui.pause(True)
    menu = check_menu(ui, output)
    page = ui.page
    weak = build_boundary(ui, 'import:sweetNaphtha')
    set_supply(ui, weak, 6)
    ui.build('card:1.04')
    splitter = ui.groups['card:1.04']
    reformer = build_downstream(ui, splitter, 'Тяжёлая нафта', 'card:3.01')
    aromatics = build_downstream(ui, reformer, 'Риформат', 'card:3.08')
    # Separate physical offtakes keep every coproduct from backing up the plants.
    sales = ['lightNaphtha','richGas','lpg','fuelGas','loss','benzene','toluene','xylenes',
             'aromaticRaffinate','naturalGasoline','heavyAromatics']
    outlets = {name: build_boundary(ui, 'dispatch:' + name) for name in sales}
    before = record(page, 'empty')['world']
    assert not external_edges(before)
    world = auto_connect(ui)
    initial_routes = validate_routes(world)
    assert world['cash'] < before['cash'] and world['construction'] > before['construction']
    ui.click('#build-toggle')
    ids = {key: one_material(world, terminal) for key, terminal in outlets.items()}
    feed = one_material(world, weak)
    names = page.locator('#legend details > div > span').all_text_contents()
    heavy = names.index('Тяжёлая нафта')
    reformate = names.index('Риформат')
    initial_chain = [find_route(world, weak, splitter, feed), find_route(world, splitter, reformer, heavy),
                     find_route(world, reformer, aromatics, reformate), find_route(world, aromatics, outlets['benzene'], ids['benzene'])]
    assert all(n['outputs'] != [ids['benzene']] for n in world['nodes'] if n['process'] == 'source')
    world_again = auto_connect(ui)
    assert validate_routes(world_again) == initial_routes and world_again['cash'] == world['cash']
    ui.click('#build-toggle')
    ui.click('#fit')
    page.screenshot(path=str(output / 'one-click-network.png'))
    # Reserve 130 t/h at a second splitter with two separate buyers. Its feed,
    # product lines and terminals stay physically independent of the first unit.
    reserved = build_boundary(ui, 'import:sweetNaphtha')
    set_supply(ui, reserved, 52)
    ui.build('card:1.04')
    protected_splitter = ui.groups['card:1.04']
    protected_market = build_boundary(ui, 'dispatch:heavyNaphtha')
    protected_light_market = build_boundary(ui, 'dispatch:lightNaphtha')
    ui.groups.update(reserved=reserved, protected=protected_splitter, protectedMarket=protected_market,
                     lightMarket=protected_light_market)
    ui.connect('reserved', 'Гидроочищенная нафта', 'protected')
    ui.connect('protected', 'Тяжёлая нафта', 'protectedMarket')
    ui.connect('protected', 'Лёгкая нафта', 'lightMarket')
    ui.click('#finish-connections')
    ui.click('#speed')
    page.locator('#time-period').select_option('week')
    page.locator('#time-duration').select_option('60')
    ui.click('#time-dialog button')
    warm_low, _ = operate(ui, 16 * 3600)
    save_evidence(output, 'before-measuring-shortage', warm_low)
    low, low_ledger = operate(ui, 3 * 3600)
    shortage_rate = net_rate(warm_low, low, ids['benzene'])
    old_sale_rate = net_rate(warm_low, low, heavy)
    low_processed = processed_rate(warm_low, low, splitter, feed)
    low_protected = processed_rate(warm_low, low, protected_splitter, feed)
    committed = find_route(low, reserved, protected_splitter, feed)
    old_routes = validate_routes(low)
    spare = build_boundary(ui, 'import:sweetNaphtha')
    topped_up = auto_connect(ui, splitter)
    find_route(topped_up, spare, splitter, feed)
    assert find_route(topped_up, reserved, protected_splitter, feed)['id'] == committed['id']
    assert not any(by_id(topped_up['nodes'])[e['from']].get('groupId') == reserved and
                   by_id(topped_up['nodes'])[e['to']].get('groupId') == splitter for e in external_edges(topped_up))
    assert old_routes < validate_routes(topped_up)
    page.screenshot(path=str(output / 'top-up-connections.png'))
    save_evidence(output, 'just-connected', topped_up)
    warm_high, _ = operate(ui, 16 * 3600)
    save_evidence(output, 'before-measuring-topup', warm_high)
    high, high_ledger = operate(ui, 3 * 3600)
    high_rate = net_rate(warm_high, high, ids['benzene'])
    sale_rate = net_rate(warm_high, high, heavy)
    high_processed = processed_rate(warm_high, high, splitter, feed)
    high_protected = processed_rate(warm_high, high, protected_splitter, feed)
    diagnostics = {}
    for phase, snapshot, processed, protected, benzene_rate, heavy_rate in [
        ('low', low, low_processed, low_protected, shortage_rate, old_sale_rate),
        ('high', high, high_processed, high_protected, high_rate, sale_rate)
    ]:
        nodes = by_id(snapshot['nodes'])
        groups = by_id(snapshot['groups'])
        diagnostics[phase] = {'time':snapshot['time'],'cash':snapshot['cash'],
            'processingTph': {'splitter': processed, 'reservedSplitter': protected},
            'saleTph': {'benzene': benzene_rate, 'reservedHeavyNaphtha': heavy_rate},
            'flows': [{'id':e['id'],'from':nodes[e['from']]['groupId'],'to':nodes[e['to']]['groupId'],'material':e['materials'],
                       'rateTph':e['rate']*3600,'capacityTph':e['throughput']*3600,'priority':e.get('priority')}
                      for e in external_edges(snapshot)],
            'types':{g['id']:g['type'] for g in groups.values()}}
    (output / 'throughput.json').write_text(json.dumps(diagnostics,ensure_ascii=False,indent=2)+'\n')
    print('Переработка, т/ч', low_processed, '→', high_processed,
          'защищённая ветка', low_protected, '→', high_protected,
          'бензол', shortage_rate, '→', high_rate,
          'сбыт тяжёлой нафты', old_sale_rate, '→', sale_rate, flush=True)
    assert .3 < shortage_rate and high_rate > max(2, 2 * shortage_rate), (shortage_rate, high_rate)
    assert 10 < low_processed < 20 and high_processed > 2 * low_processed, (low_processed, high_processed)
    assert low_protected > 100 and high_protected >= .97 * low_protected, (low_protected, high_protected)
    assert old_sale_rate > 60 and sale_rate >= .97 * old_sale_rate, (old_sale_rate, sale_rate)
    assert all(high['soldByMaterial'][ids[k]] > 0 for k in ['benzene','toluene','xylenes'])
    assert high['inputByMaterial'][ids['benzene']] == 0
    assert high['inputByMaterial'][heavy] == high['inputByMaterial'][reformate] == 0
    assert high['inputByMaterial'][feed] > 0
    assert all(value == 0 for index, value in enumerate(high['inputByMaterial']) if index != feed)
    ui.click('#balance-tab')
    page.screenshot(path=str(output / 'production-balance.png'))
    ui.click('#scheme-tab')
    ui.click('#fit')
    page.screenshot(path=str(output / 'network.png'))
    saved = record(page, 'empty')
    page.reload()
    assert 'Продолжить' in page.locator('#pause').get_attribute('aria-label')
    assert ui.ledger() == high_ledger
    assert saved['world'] == record(page, 'empty')['world']
    return {
        'menu': menu, 'groups': len(high['groups']),
        'externalRoutesBeforeTopup': len(old_routes), 'externalRoutes': len(validate_routes(high)),
        'chain': [{field: edge[field] for field in ['id', 'from', 'to', 'materials']} for edge in initial_chain],
        'rateWindowsModelHours': [(low['time'] - warm_low['time']) / 3600, (high['time'] - warm_high['time']) / 3600],
        'reservedLineId': committed['id'],
        'benzeneTphBefore': shortage_rate, 'benzeneTphAfter': high_rate,
        'splitterTphBefore': low_processed, 'splitterTphAfter': high_processed,
        'reservedSplitterTphBefore': low_protected, 'reservedSplitterTphAfter': high_protected,
        'reservedSaleTphBefore': old_sale_rate, 'reservedSaleTphAfter': sale_rate,
        'before': low_ledger, 'after': high_ledger, 'reload': True
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('html', type=Path)
    parser.add_argument('--previous', type=Path, help='Автономная сборка с сохранениями v4')
    parser.add_argument('--browser', choices=['chromium','webkit'], default='chromium')
    parser.add_argument('--executable')
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    output = args.output / args.browser
    output.mkdir(parents=True, exist_ok=True)
    html = args.html.read_bytes()
    report = {'sha256':hashlib.sha256(html).hexdigest()}
    try:
        with sync_playwright() as pw:
            browser = getattr(pw,args.browser).launch(executable_path=args.executable)
            report['browser'] = f'{args.browser} {browser.version}'
            if args.previous:
                previous = args.previous.read_bytes()
                report['previousSha256'] = hashlib.sha256(previous).hexdigest()
                context, ui, content, errors = game_page(browser, previous)
                old, card, service, stopped = old_saves(ui)
                content[0] = html
                ui.page.reload()
                if ui.page.locator('#login-user').count():
                    sign_in(ui.page)
                assert_no_old_library(ui.page)
                report['migration'] = check_upgrade(ui, old, card, service, stopped, output)
                assert not errors, errors
                print('Перенос сохранений:', report['migration'], flush=True)
                context.close()
            context, ui, _, errors = game_page(browser, html)
            report['network'] = network(ui, output)
            assert not errors, errors
            print('Производительность по бензолу, т/ч:', report['network']['benzeneTphBefore'], '→', report['network']['benzeneTphAfter'], flush=True)
            context.close()
            browser.close()
    except Exception as error:
        report['failure'] = f'{type(error).__name__}: {error}'
        raise
    finally:
        (output / 'result.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')


if __name__ == '__main__':
    main()
