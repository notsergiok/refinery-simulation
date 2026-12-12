#!/usr/bin/env python3
"""Exercise the layout controls and measure the renderer's routes on a real save.

Run against a standalone built from the same checkout as pipe-routing.mjs.
For --site built the existing GUI playthrough constructs an operating two-stage plant.
"""
import argparse
import copy
import hashlib
import json
from math import hypot
from pathlib import Path
import runpy
import subprocess
import time

from playwright.sync_api import sync_playwright
from profile_login import sign_in, saved as wait_saved


ROOT = Path(__file__).resolve().parents[1]
helpers = runpy.run_path(str(ROOT / 'scripts/playtest-from-scratch.py'))
Operator, number = helpers['Operator'], helpers['number']
GEOMETRY = '''
import {readFileSync} from 'node:fs';
import {layoutPipes} from './pipe-routing.mjs';
import {measureLayout} from './layout-quality.mjs';
const world = JSON.parse(readFileSync(0, 'utf8'));
const routes = layoutPipes(world);
const polylines = world.edges.map(({id}) => {
  const {points, length, bridges} = routes.get(id);
  return [id, length, bridges.length, points];
});
console.log(JSON.stringify({polylines, geometry: measureLayout(world, routes)}));
'''
# Observe the path commands passed to the native map renderer without adding
# equipment, changing coordinates, or substituting drawing results.
CAPTURE_PATHS = """
(() => {
  const NativePath = window.Path2D;
  const captured = window.__qaRoutePaths = [];
  window.Path2D = class extends NativePath {
    // Route paths start with a single move followed by one or more segments.
    // Ignore individual flow fragments and avoid relying on minified names.
    moveTo(x,y) {
      if (!this.started) {this.qaCoordinates = [[x,y]]; this.started = true;}
      else this.qaCoordinates = null;
      super.moveTo(x,y);
    }
    lineTo(x,y) {
      const points = this.qaCoordinates;
      if (points) {
        points.push([x,y]);
        if (points.length===2) {
          captured.push(points);
          // Keep the first construction pass when animated strokes fill the buffer.
          if (captured.length > 65536) captured.splice(4096,32768);
        }
      }
      super.lineTo(x,y);
    }
  };
})();
"""



def length_in_box(a, b, box):
    """Length strictly inside a group's rectangular outline, including diagonal jump arcs."""
    low, high = 0, 1
    for axis, (left, right) in enumerate(box):
        start = a[axis]
        delta = b[axis] - start
        if not delta:
            if not left < start < right:
                return 0
            continue
        enter, leave = sorted(((left - start) / delta, (right - start) / delta))
        low, high = max(low, enter), min(high, leave)
        if high <= low:
            return 0
    return (high - low) * hypot(a[0] - b[0], a[1] - b[1])


def measure(world, page):
    routing = subprocess.run(['node', '--input-type=module', '-e', GEOMETRY], cwd=ROOT,
                             input=json.dumps(world), capture_output=True, text=True, check=True)
    groups = {g['id']: [(g['x'] - g['width'] / 2, g['x'] + g['width'] / 2),
                        (g['y'] - g['height'] / 2, g['y'] + g['height'] / 2)] for g in world['groups']}
    nodes = {n['id']: n.get('groupId') for n in world['nodes']}
    edges = {e['id']: e for e in world['edges']}
    result = dict(groups=len(groups), nodes=len(nodes), pipes=len(edges), external=0, bridges=0,
                  externalLength=0, allLength=0, externalForeignHits=0, externalLengthInForeignBlocks=0)
    measurement = json.loads(routing.stdout)
    starts = [line[3][0] for line in measurement['polylines']]
    visible = page.evaluate('''starts => {
        const paths = window.__qaRoutePaths;
        for (let i=paths.length-starts.length; i>=0; --i) {
            if (starts.every(([x,y],j) => {
                const p = paths[i+j][0];
                return p && Math.hypot(p[0]-x,p[1]-y)<1e-6;
            })) return paths.slice(i,i+starts.length);
        }
        return [];
    }''', starts)
    assert len(visible) == len(edges), 'Не все маршруты были переданы в Path2D карты'
    for (key, length, bridges, points), captured in zip(measurement['polylines'], visible):
        assert len(points) == len(captured) and all(
            hypot(x - a, y - b) < 1e-6 for (x, y), (a, b) in zip(points, captured)
        ), f'Нарисованная линия {key} отличается от расчёта этой версии исходников'
        result['allLength'] += length
        result['bridges'] += bridges
        edge = edges[key]
        ends = {nodes[edge['from']], nodes[edge['to']]}
        if len(ends) < 2:
            continue
        result['external'] += 1
        result['externalLength'] += length
        for other, box in groups.items():
            if other in ends:
                continue
            inside = sum(length_in_box(a, b, box) for a, b in zip(points, points[1:]))
            if inside > 0.001:
                result['externalForeignHits'] += 1
                result['externalLengthInForeignBlocks'] += inside
    result.update({k: measurement['geometry'][k] for k in ['crossings', 'overlaps', 'intrusions', 'bends', 'area', 'groupOverlaps', 'unroutedEdges']})
    return {key: round(value, 2) for key, value in result.items()}


def saved_game(page, site, *, after_reload=False):
    scenario = 'empty-layout-v1' if site == 'built' else 'urals-dual-avt-5mt-v1'
    # Read the game's own autosave after the UI has saved; never seed a layout here.
    from browser_saves import read_browser_save
    # A restored project is ready for reading without triggering a new write.
    if not after_reload and page.locator('#login-user').count():
        wait_saved(page)
    return read_browser_save(page, 'fraktsiya.world.'+scenario)['world']


def positions(world):
    return {s: {obj['id']: (obj['x'], obj['y']) for obj in world[s]} for s in ['groups', 'nodes']}


def physical_state(world):
    snapshot = copy.deepcopy(world)
    snapshot.pop('layoutRouting', None)
    for group in snapshot['groups']:
        for field in ('x', 'y', 'width', 'height'):
            del group[field]
    for node in snapshot['nodes']:
        # Old saves store both physical and diagram coordinates in x/y. The
        # arranged diagram retains the physical ones separately for construction.
        node['x'] = node.pop('siteX', node['x'])
        node['y'] = node.pop('siteY', node['y'])
    return snapshot


def take_photo(page, path):
    page.locator('#fit').click()
    page.mouse.move(5, 5)
    page.evaluate('() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
    page.locator('.map-panel').screenshot(path=str(path))


class InterleavedOperator(Operator):
    """Place both queues in deliberately interleaved order, using normal build controls."""

    def build(self, key):
        if not self.groups:
            for kit in ['source', 'market', 'coker', 'primaryRail', 'diesel', 'wastewater',
                        'tank', 'waterSupply', 'primaryStorage', 'offsites', 'hydrogenSupply', 'avt']:
                super().build(kit)
        assert key in self.groups


def arrange(page):
    start = time.monotonic()
    page.locator('#arrange-layout').click()
    page.wait_for_function("() => document.getElementById('arrange-layout').getAttribute('aria-busy') !== 'true'", timeout=90000)
    assert page.locator('#undo-layout').is_visible(), page.locator('#layout-status').inner_text()
    return round(time.monotonic() - start, 3)


def playthrough(page, args, report):
    operator = InterleavedOperator if args.site == 'built' else Operator
    ui = operator(page, {'builds': [], 'connections': [], 'rerouted': []})
    if args.site == 'built':
        ui.primary()
        ui.secondary()
    ui.pause(True)
    if page.locator('#close-inspector').is_visible():
        page.locator('#close-inspector').click()
    before = saved_game(page, args.site)
    before_coords = positions(before)
    stamp = args.browser + '-' + args.site
    take_photo(page, args.output / (stamp + '-before.png'))
    report['before'] = measure(before, page)
    print('До', report['before'], flush=True)
    if args.baseline:
        return
    page.locator('#arrange-layout').click()
    cancel = page.locator('#cancel-layout')
    if cancel.is_visible():
        cancel.click()
        cancel.wait_for(state='hidden')
        assert saved_game(page, args.site) == before, 'Отмена поиска изменила исходную схему'
        report['cancel'] = True
    else:
        # Browsers may finish a small search before another pointer event.
        page.locator('#undo-layout').click()
        report['cancel'] = 'completed before next click'
    page.evaluate('window.__qaRoutePaths.length=0')
    report['seconds'] = arrange(page)
    status = ui.text('#layout-status')
    after = saved_game(page, args.site)
    assert positions(after) != before_coords, 'Ни один контур не передвинут'
    assert physical_state(after) == physical_state(before), 'Состояние завода изменено при компоновке на паузе'
    take_photo(page, args.output / (stamp + '-after.png'))
    report['after'] = measure(after, page)
    assert str(report['after']['crossings']) == status.split('→')[-1].strip(), f'UI: {status}'
    print('После', report['after'], flush=True)
    assert report['after']['crossings'] < report['before']['crossings'], 'Число реальных пересечений не сократилось'
    assert report['after']['groupOverlaps'] <= report['before']['groupOverlaps']
    assert not report['after']['unroutedEdges']
    ui.click('#undo-layout')
    assert saved_game(page, args.site) == before, 'Отмена не восстановила точное содержимое площадки'
    # Playback is a read-only projection. Re-layout can proceed during
    # playback, but cannot alter the stock, cash or time of the saved design.
    page.locator('#map-run-state[data-state="ready"]').wait_for(timeout=120000)
    ui.pause(False)
    second_duration = arrange(page)
    page.wait_for_function("document.querySelector('#year-day').valueAsNumber > 0")
    ui.pause(True)
    rebuilt = saved_game(page, args.site)
    assert physical_state(rebuilt) == physical_state(before)
    assert positions(rebuilt) == positions(after), 'На той же схеме результат невоспроизводим'
    page.reload()
    page.locator('#account').wait_for(timeout=30000)
    assert page.locator('#pause').get_attribute('aria-pressed') == 'false', 'Показ года запустился после перезагрузки'
    assert saved_game(page, args.site, after_reload=True) == rebuilt, 'Перезагрузка изменила сохранённую схему'
    before_bal = ui.ledger('day')
    after_bal = ui.ledger('week')
    assert number(after_bal['mass-ledger']['Отгрузка']) > number(before_bal['mass-ledger']['Отгрузка']) > 0
    report['checks'] = {'repeatSeconds': second_duration, 'undo': True, 'reload': True,
                        'forecast': after_bal['clock'], 'soldDay': before_bal['mass-ledger']['Отгрузка'],
                        'soldWeek': after_bal['mass-ledger']['Отгрузка'],
                        'residual': after_bal['mass-ledger']['Невязка баланса']}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('html', type=Path)
    parser.add_argument('--browser', choices=['chromium', 'webkit'], default='chromium')
    parser.add_argument('--executable')
    parser.add_argument('--site', choices=['demo', 'built'], default='demo')
    parser.add_argument('--baseline', action='store_true', help='Снять только исходные трассы и изображение')
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    html = args.html.read_bytes()
    report = {'sha256': hashlib.sha256(html).hexdigest(), 'site': args.site}
    try:
        with helpers['serve_standalone'](html) as url, sync_playwright() as pw:
            b = getattr(pw, args.browser).launch(executable_path=args.executable)
            report['browser'] = f'{args.browser} {b.version}'
            page = b.new_page(viewport={'width': 1440, 'height': 1000}, device_scale_factor=1)
            page.set_default_timeout(15000)
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.add_init_script(CAPTURE_PATHS)
            page.goto(url)
            if page.locator('#login-user').count():
                sign_in(page)
            playthrough(page, args, report)
            assert not errors, errors
            b.close()
    finally:
        name = f'{args.browser}-{args.site}' + ('-baseline' if args.baseline else '') + '.json'
        (args.output / name).write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')


if __name__ == '__main__':
    main()
