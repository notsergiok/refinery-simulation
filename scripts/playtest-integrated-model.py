#!/usr/bin/env python3
"""Operate the integrated five-million-tonne demo from the normal browser UI.

The desktop replay targets the legacy running clock and mutable counters.
Use check-study.py for current forecasts. --mobile-width tests the current UI.

Requires Playwright for Python plus a matching browser. Run for each engine:
  python3 scripts/playtest-integrated-model.py dist/index.html --browser chromium --output /tmp/refinery-integration

The script reads persisted state only to identify the physical pipe and compare
the game's own counters across a reload. Placement, changes and time controls
are performed exclusively through player actions.
"""
import argparse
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
number = HELPERS['number']
options = HELPERS['options']
DAY = 86400
URL = 'https://refinery-integration-test.invalid/'
SAVE_KEY = 'fraktsiya.world.urals-dual-avt-5mt-v1'


def saved(page):
    from browser_saves import read_browser_save
    if page.locator('#login-user').count():
        wait_saved(page)
    data = read_browser_save(page, SAVE_KEY)
    assert data, 'Демонстрационная площадка не сохранилась'
    return data['world'], len(json.dumps(data,ensure_ascii=False,separators=(',',':')).encode('utf-8'))


def controls(ui, period, seconds):
    ui.click('#speed')
    ui.page.locator('#time-period').select_option(period)
    ui.page.locator('#time-duration').select_option(str(seconds))
    ui.click('#time-dialog button')
    ui.page.locator('#time-dialog').wait_for(state='hidden')


def advance(ui, seconds, period, real_seconds=10):
    controls(ui, period, real_seconds)
    ui.pause(True)
    begin = ui.elapsed_seconds()
    t = time.monotonic()
    performance_windows = []
    ui.pause(False)
    try:
        # Keep the application in the foreground, without invoking any simulation API.
        while True:
            elapsed = ui.elapsed_seconds() - begin
            wall = time.monotonic() - t
            if wall >= 10 * (len(performance_windows)+1):
                performance_windows.append({'wallSeconds':round(wall,3),'modelDays':elapsed/DAY})
            if elapsed >= seconds:
                break
            if wall > 165:
                raise AssertionError(f'Часы не дошли до {begin + seconds} с, на экране {ui.text("#clock")}')
            ui.page.wait_for_timeout(160)
    finally:
        ui.pause(True)
    world, bytes_used = saved(ui.page)
    assert world['time'] >= begin + seconds
    return {'modelSeconds': world['time'] - begin, 'wallSeconds': round(time.monotonic() - t, 3),
            'progressSamples':performance_windows, 'saveBytesUtf8': bytes_used, 'inputT': world['input'], 'distilledT': world['distilledTonnes'],
            'soldT': world['sold'], 'revenue': world['revenue'], 'cash': world['cash']}


def rendered_map(ui):
    controls(ui,'day',60)
    ui.pause(False)
    try:
        ui.page.wait_for_function(
            "() => /^\\d+/.test(document.querySelector('#fps-readout').textContent.trim())",
            timeout=45000)
        samples = []
        for _ in range(3):
            samples.append(ui.text('#fps-readout'))
            ui.page.wait_for_timeout(650)
        return samples
    finally:
        ui.pause(True)


def choose_group(ui, group):
    ui.page.locator('#installation-select').select_option(group['id'])
    assert group['id'] in ui.text('#inspector .item-code')


def screenshot(page, output, name):
    page.screenshot(path=str(output / (name + '.png')))


def inspect_pipe(ui, output, image_name='flowing-crude-pipe'):
    world, _ = saved(ui.page)
    groups = {g['id']:g for g in world['groups']}
    nodes = {n['id']:n for n in world['nodes']}
    # A true external Urals line, with in-flight stock and actual throughput.
    candidates = [e for e in world['edges'] if not e.get('groupId') and not e.get('schematic')
                  and e.get('materials') == [0] and e.get('rate', 0) > 0 and
                  sum(cell[0] for cell in e.get('cells', [])) > 0]
    assert candidates, 'Не найдено действующей линии Urals у стартового завода'
    edge = candidates[0]
    node = nodes[edge['from']]
    choose_group(ui, groups[node['groupId']])
    ui.click(f'[data-object="{node["id"]}"]')
    ui.page.locator('summary').filter(has_text='Подключённые потоки').click()
    ui.click(f'[data-object="{edge["id"]}"]')
    panel = ui.page.locator('#stream-quality')
    panel.wait_for(state='visible')
    if panel.evaluate("el => el.tagName === 'DETAILS' && !el.open"):
        panel.locator('summary').click()
    text = panel.inner_text()
    assert re.search(r'сер[аыу]|серы', text, re.I) and re.search(r'плотност',text,re.I), text
    assert re.search(r'Urals|нефть',text,re.I) and 'Жидкость' in text and 'бар абс.' in text, text
    quality_rows = dict(panel.locator('[data-quality-grade="0"] .kv').evaluate_all(
        'rows => rows.map(row => [row.querySelector("span").innerText,row.querySelector("strong").innerText])'))
    sulfur = number(quality_rows['Сера'])
    density = number(quality_rows['Плотность при 15 °C'])
    assert sulfur >= 0 and 600 < density < 1100
    assert edge['id'] in ui.text('#inspector .item-code')
    screenshot(ui.page, output, image_name)
    return {'line':edge['id'], 'from':edge['from'], 'to':edge['to'],
            'throughputTph':edge['rate'] * 3600, 'pipeInventoryT':sum(cell[0] for cell in edge['cells']),
            'sulfurMgKg':sulfur,'densityKgM3':density,'visibleQuality':text}


def change_assay(ui, output, original):
    world, _ = saved(ui.page)
    source = next(g for g in world['groups'] if g['type'] == 'source')
    choose_group(ui, source)
    ui.page.locator('#feed-assay').select_option('light')
    assert ui.page.locator('#feed-assay').input_value() == 'light'
    # Lines contain the previous delivery until newly accepted oil traverses the actual tanks.
    ui.click('#balance-tab')
    advance(ui, 8 * 3600, 'day')
    ui.click('#scheme-tab')
    quality = inspect_pipe(ui, output, 'light-crude-pipe')
    assert quality['sulfurMgKg'] < original['sulfurMgKg'] * .90, (original,quality)
    assert quality['densityKgM3'] < original['densityKgM3'], (original,quality)
    return quality


def financial_rows(panel, selector):
    return panel.locator(selector + ' tr[data-material]').evaluate_all('''rows => rows.map(row => ({
      material:row.dataset.material, market:row.dataset.market, grade:row.dataset.grade,
      cells:[...row.querySelectorAll('th,td')].map(td => td.textContent.trim())
    }))''')


def statement(ui, kind, output, which='first'):
    ui.click('#balance-tab')
    area = ui.page.locator('#period-ledger')
    scope = area.locator('[data-ledger-kind]')
    scope.select_option(kind)
    periods = area.locator('[data-ledger-period]')
    choices = periods.locator('option').evaluate_all('es => es.map(x=>({value:x.value,text:x.textContent}))')
    assert choices
    reports = sorted(choices,key=lambda p:float(p['value']))
    chosen = reports[0] if which == 'first' else reports[-1]
    periods.select_option(chosen['value'])
    materials = financial_rows(area,'[data-ledger-materials]')
    sales = financial_rows(area,'[data-ledger-sales]')
    assert materials and sales, (kind, chosen, area.inner_text())
    rows = [r for r in sales if r['market'] and r['grade'] and r['cells']]
    assert rows, 'Отсутствуют продажи с известным покупателем и классом'
    assert any(r['market'] in ['roadDiesel','industrialDistillate'] for r in rows), rows
    for r in rows:
        assert number(r['cells'][3]) >= 0 and number(r['cells'][-1]) >= 0, r
    assert all(abs(number(r['cells'][-1])) <= .011 for r in materials), materials
    screenshot(ui.page, output, f'statement-{kind}-{which}')
    return {'kind':kind, 'selected':chosen, 'periods':choices, 'materials':materials, 'sales':rows,
            'totalSoldTonnes':sum(number(r['cells'][3]) for r in rows),
            'text':area.inner_text()}


def product_park(ui, output):
    world, _ = saved(ui.page)
    park = next(g for g in world['groups'] if g['type'] == 'tank')
    choose_group(ui, park)
    select = ui.page.locator('#park-strategy')
    assert set(dict(options(ui.page,'#park-strategy'))) == {'separate','blend'}
    assert select.input_value() == 'separate'
    tanks = ui.page.locator('#park-readout .park-tank')
    assert tanks.count() == 2, ui.text('#park-readout')
    stocks = tanks.all_inner_texts()
    assert any('₽/т' in t for t in stocks), stocks
    select.select_option('blend')
    assert ui.page.locator('#park-strategy').input_value() == 'blend'
    blend_text = ui.text('#park-readout')
    assert re.search(r'смесь|дозирован',blend_text,re.I), blend_text
    screenshot(ui.page,output,'segregated-diesel-and-blending')
    ui.page.locator('#park-strategy').select_option('separate')
    return {'tanks':stocks,'blendReadout':blend_text}


def operating_mode(ui, output):
    world, _ = saved(ui.page)
    candidates = sorted(world['groups'], key=lambda g: (g['type']!='diesel', g['type']!='avt'))
    for group in candidates:
        choose_group(ui, group)
        mode = ui.page.locator('#process-mode')
        if not mode.is_visible():
            continue
        choices = dict(options(ui.page, '#process-mode'))
        old = mode.input_value()
        target = next((v for v in ['high', 'low'] if v != old and v in choices), None)
        assert target and 'normal' in choices, choices
        mode.select_option(target)
        assert ui.page.locator('#process-mode').input_value() == target
        screenshot(ui.page, output, 'changed-operating-mode')
        return {'group':group['id'],'type':group['type'],'original':old,'new':target,'choices':choices}
    raise AssertionError('В стартовых установках отсутствует выбор режима')


def build_from_advice(ui, output):
    page = ui.page
    ui.click('#open-advisor')
    advice = page.locator('details.game-advisor').first
    if not advice.evaluate('e => e.open'):
        advice.locator('summary').first.click()
    before = dict(options(page,'#installation-select'))
    choices = advice.locator('[data-advisor-build]:visible:enabled')
    choices.first.wait_for(state='visible')
    item = choices.first
    selected_type = item.get_attribute('data-advisor-build')
    screenshot(page, output, 'build-recommendations')
    item.click()
    ui.click('#place-nearby')
    after = dict(options(page,'#installation-select'))
    added = after.keys() - before.keys()
    assert len(added) == 1, (selected_type, ui.text('#toast'))
    group_id, = added
    world, _ = saved(page)
    actual = next(g for g in world['groups'] if g['id'] == group_id)
    assert actual['type'] == selected_type, (actual['type'],selected_type)
    if page.locator('#finish-connections').is_visible():
        ui.click('#finish-connections')
    choose_group(ui, actual)
    advice = page.locator('details.game-advisor').first
    if not advice.evaluate('e => e.open'):
        advice.locator('summary').first.click()
    advice.locator('.advisor-row').first.wait_for(state='visible')
    guidance = advice.inner_text()
    assert len(guidance) > 40
    return {'selectedType': selected_type, 'group':group_id, 'afterPlacement':guidance}


def replay(page, output, result):
    ui = Operator(page, {'builds':[], 'connections':[], 'rerouted':[]})
    ui.pause(True)
    ui.click('#help')
    assert re.search(r'5\s*000 тыс\. т', ui.text('#scenario-description')), ui.text('#scenario-description')
    page.locator('#show-fps').check()
    ui.click('#help-dialog form button')
    result['overviewFrameReadout'] = rendered_map(ui)
    ui.click('#balance-tab')
    result['day'] = advance(ui,DAY,'day')
    print('Сутки',result['day'],flush=True)
    assert result['day']['distilledT'] > 0 and result['day']['soldT'] > 0
    ui.click('#scheme-tab')
    result['pipe'] = inspect_pipe(ui, output)
    ui.click('#balance-tab')
    result['month'] = advance(ui,30 * DAY,'month')
    print('Месяц',result['month'],flush=True)
    assert result['month']['distilledT'] > result['day']['distilledT']
    assert result['month']['soldT'] > result['day']['soldT']
    result['monthStatement'] = statement(ui,'month',output)
    assert len(result['monthStatement']['periods']) >= 2
    result['annualStatement'] = statement(ui,'year',output)
    assert result['annualStatement']['totalSoldTonnes'] > result['monthStatement']['totalSoldTonnes']
    ui.click('#scheme-tab')
    result['park'] = product_park(ui, output)
    result['mode'] = operating_mode(ui, output)
    result['changedAssay'] = change_assay(ui,output,result['pipe'])
    result['advice'] = build_from_advice(ui,output)
    world, count = saved(page)
    page.reload()
    assert 'Продолжить' in page.locator('#pause').get_attribute('aria-label')
    restored, _ = saved(page)
    assert restored['time'] == world['time'] and restored['cash'] == world['cash']
    assert {g['id'] for g in restored['groups']} == {g['id'] for g in world['groups']}
    choose_group(ui,next(g for g in world['groups'] if g['id'] == result['mode']['group']))
    assert page.locator('#process-mode').input_value() == result['mode']['new']
    result['reload'] = {'modelSeconds':world['time'],'groups':len(world['groups']),'saveBytesUtf8':count}


def mobile_smoke(page, output, result):
    ui = Operator(page, {'builds':[], 'connections':[], 'rerouted':[]})
    ui.pause(True)
    screens = {}
    for label,button in [('map','#scheme-tab'),('finance','#balance-tab'),('recommendations','#open-advisor')]:
        if label == 'recommendations':
            ui.click('#scheme-tab')
        ui.click(button)
        if label == 'finance':
            ui.click('[data-ledger-horizon="year"]')
            page.locator('[data-ledger-check]').wait_for(timeout=120000)
        elif label == 'recommendations':
            page.locator('[data-advisor-results] .advisor-row').first.wait_for()
        dims = page.evaluate('''() => {
          window.scrollTo(10000, 0);
          const x = window.scrollX;
          window.scrollTo(0,0);
          return {width:document.documentElement.clientWidth, pageWidth:document.documentElement.scrollWidth, scrollX:x};
        }''')
        assert dims['scrollX'] == 0 and dims['pageWidth'] <= dims['width'] + 1, (label,dims)
        screens[label] = dims
        screenshot(page,output,label)
    result['mobileLayout'] = screens


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('html', type=Path)
    parser.add_argument('--browser', choices=['chromium','webkit'], default='chromium')
    parser.add_argument('--executable')
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--mobile-width', type=int, choices=[320,390], help='Проверить карту, отчёт и рекомендации на телефоне')
    args = parser.parse_args()
    html = args.html.read_bytes()
    output = args.output / (args.browser if not args.mobile_width else f'{args.browser}-{args.mobile_width}px')
    output.mkdir(parents=True, exist_ok=True)
    report = {'sha256':hashlib.sha256(html).hexdigest(),'errors':[]}
    try:
        with sync_playwright() as pw:
            browser = getattr(pw,args.browser).launch(executable_path=args.executable)
            report['browser'] = f'{args.browser} {browser.version}'
            page = browser.new_page(viewport={'width':args.mobile_width or 1440,'height':844 if args.mobile_width else 950})
            page.set_default_timeout(30000)
            page.set_default_navigation_timeout(120000)
            page.on('pageerror',lambda error:report['errors'].append(str(error)))
            page.route(URL,lambda route:route.fulfill(body=html,content_type='text/html; charset=utf-8'))
            launch = time.monotonic()
            page.goto(URL)
            if page.locator('#login-user').count():
                sign_in(page)
            report['navigationSeconds'] = round(time.monotonic()-launch,3)
            (mobile_smoke if args.mobile_width else replay)(page,output,report)
            assert not report['errors'], report['errors']
            browser.close()
    except Exception as error:
        report['failure'] = f'{type(error).__name__}: {error}'
        raise
    finally:
        (output/'result.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')


if __name__ == '__main__':
    main()
