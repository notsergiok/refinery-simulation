"""Commission a standalone isomerization unit from an empty project using the map."""
from argparse import ArgumentParser
from pathlib import Path
from re import compile as pattern
import runpy

from playwright.sync_api import expect, sync_playwright
from browser_saves import read_browser_save
from profile_login import sign_in, saved

scratch = runpy.run_path(str(Path(__file__).with_name('playtest-from-scratch.py')))
serve, Operator, number = (scratch[k] for k in ('serve_standalone', 'Operator', 'number'))


def check(page, url):
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_default_timeout(60000)
    assert page.goto(url, timeout=90000).ok
    sign_in(page)
    ui = Operator(page, {'builds': []})
    click, loc = page.click, page.locator
    button, status = loc('#pr-run'), loc('#pr-status')

    def current(*, after_write=True):
        if after_write:
            saved(page)
        return read_browser_save(page, 'fraktsiya.world.empty-layout-v1')['world']

    def run(expected='success'):
        click('#pr-run')
        expect(status).to_have_attribute('data-state', pattern('^(info|error|partial|success)$'), timeout=240000)
        assert status.get_attribute('data-state') == expected, status.inner_text()
        expect(button).to_be_enabled()
        for selector in ('#pr-title', '#pr-summary'):
            expect(loc(selector)).to_be_visible()
            assert loc(selector).inner_text().strip(), status.inner_text()
        assert not any(text in status.inner_text() for text in ('NaN', 'undefined', '[object Object]'))
        print(status.get_attribute('data-state'), loc('#pr-title').inner_text(), loc('#pr-summary').inner_text(), flush=True)

    def annual():
        expect(loc('#map-run-state')).to_have_attribute('data-state', 'ready', timeout=240000)
        report = ui.ledger('year')
        expect(loc('[data-heat-check]')).to_have_attribute('data-state', 'closed')
        incoming = report['mass-ledger']
        shipped = report['products-ledger']
        assert abs(number(incoming['Невязка баланса'])) <= .01, incoming
        assert number(incoming.get('Нефть сырая', '0')) > 0, incoming
        assert not {'Лёгкая нафта', 'Гидроочищенная нафта', 'Нафта на гидроочистку'} & incoming.keys(), incoming
        assert number(shipped.get('Изомеризат', '0')) > 0, shipped
        click('#scheme-tab')
        return shipped['Изомеризат']

    def check_map_tools():
        issues = loc('#plant').evaluate("""canvas=>{
          const map=canvas.getBoundingClientRect();
          const controls=document.querySelectorAll('.map-zoom button,.map-tools button,.layout-buttons button,#pr-minimize,#pr-undo');
          return [...controls].filter(el=>{
            const r=el.getBoundingClientRect();
            if(!r.width)return false;
            if(r.left<map.left || r.right>map.right || r.top<map.top || r.bottom>map.bottom)return true;
            return !el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
          }).map(el=>el.id);
        }""")
        assert not issues, (page.viewport_size, issues)

    # Keep the map camera and period totals intact when hiding service lines.
    expect(loc('#map-run-state')).to_have_attribute('data-state', 'ready', timeout=240000)
    page.set_viewport_size({'width': 320, 'height': 568})
    check_map_tools()
    click('#fit')
    utilities = loc('#utility-toggle')
    sales = loc('#total-sales').inner_text()
    zoom = loc('#zoom-value').inner_text()
    for shown in ('false', 'true'):
        click('#utility-toggle')
        expect(utilities).to_have_attribute('aria-pressed', shown)
        expect(loc('#zoom-value')).to_have_text(zoom)
        expect(loc('#total-sales')).to_have_text(sales)
    page.set_viewport_size({'width': 1440, 'height': 900})
    ui.workspace('empty')
    expect(button).to_have_text('П.Р.')
    expect(button).to_have_attribute('title', 'Пусть работает!')
    for width in (320, 390, 1440):
        page.set_viewport_size({'width': width, 'height': 900})
        assert button.evaluate("""b=>{
          const map=document.querySelector('#plant').getBoundingClientRect();
          const fit=document.querySelector('#fit').getBoundingClientRect();
          const r=b.getBoundingClientRect();
          return r.right<=map.right && r.bottom<=map.bottom && r.left>map.left+map.width/2 &&
            map.bottom-r.bottom<40 && (fit.right<=r.left || fit.left>=r.right) &&
            b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
        }"""), width

    page.set_viewport_size({'width': 320, 'height': 568})
    run('info')
    check_map_tools()
    assert not current()['groups']
    expect(loc('#pr-undo')).not_to_be_visible()
    page.set_viewport_size({'width': 390, 'height': 844})
    ui.build('card:3.03')
    expect(loc('#inspect-toggle')).to_have_attribute('aria-expanded', 'false')
    assert button.evaluate('''b=>{
      const r=b.getBoundingClientRect();
      return b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
    }'''), 'Inspector must leave the button reachable after placement on a phone'
    initial = current()
    target, = initial['groups']
    assert target['type'] == 'card:3.03'

    # Stop the worker before it can apply any changes to the editable design.
    click('#pr-run')
    expect(status).to_have_attribute('data-state', 'busy')
    expect(button).to_be_disabled()
    click('#pr-cancel')
    expect(loc('#pr-title')).to_contain_text('прерван')
    expect(button).to_be_enabled()
    expect(loc('#pr-undo')).not_to_be_visible()
    assert current() == initial, 'Cancellation must not overwrite the saved layout'

    run()
    expect(loc('#pr-undo')).to_be_visible()
    # Let the report time out with no pointer or keyboard focus inside it.
    page.mouse.move(1, 1)
    expect(status).to_be_hidden(timeout=20000)
    for w, h in ((320, 568), (540, 320), (568, 320), (390, 844)):
        page.set_viewport_size({'width': w, 'height': h})
        check_map_tools()
    click('#pr-reopen')
    expect(loc('#pr-undo')).to_be_visible()
    check_map_tools()
    click('#pr-details summary')
    expect(loc('#pr-details [data-pr-focus]').first).to_be_visible()
    assert not any(text in status.inner_text() for text in ('NaN', 'undefined', '[object Object]'))
    click('#pr-minimize')
    expect(status).to_be_hidden()
    expect(loc('#pr-reopen')).to_be_visible()
    expect(loc('#pr-report')).to_be_hidden()
    click('#pr-reopen')
    expect(loc('#pr-report')).to_be_visible()
    click('#pr-details summary')
    built = current()
    groups = {g['id']: g['type'] for g in built['groups']}
    assert groups[target['id']] == 'card:3.03'
    assert list(groups.values()).count('card:3.03') == 1
    assert any(t.startswith('dispatch:') for t in groups.values()), groups
    assert not any(t in ('import:lightNaphtha', 'import:naphtha', 'import:sweetNaphtha') for t in groups.values())
    assert len({n['groupId'] for n in built['nodes'] if n.get('recipe')}) >= 3, groups
    pipes = [(e['from'], e['to'], m) for e in built['edges'] if not e.get('groupId') for m in e['materials']]
    assert pipes and len(pipes) == len(set(pipes)), pipes
    print('Constructed', len(groups), 'groups and', len(pipes), 'inter-unit flows', flush=True)

    click('#pr-undo')
    expect(status).to_be_hidden()
    expect(loc('#pr-reopen')).to_be_hidden()
    expect(loc('#installation-select option')).to_have_count(2)
    assert current() == initial, 'Undo must restore the original unit, connections, inventory, IDs and cost'
    run()
    result = current()
    assert result == built, 'Recommissioning after undo should be deterministic'
    run('info')
    expect(loc('#pr-undo')).to_be_visible()
    assert current() == result, 'A second run must not add duplicate equipment, lines or cost'
    page.set_viewport_size({'width': 1440, 'height': 900})
    shipment = annual()
    page.reload()
    sign_in(page)
    expect(loc('#workspace-menu')).to_contain_text('Своя площадка')
    expect(loc('#installation-select option')).to_have_count(len(groups)+1)
    assert annual() == shipment, 'Annual shipment changed after reload'
    assert current(after_write=False) == result, 'Saved automatic connections were not restored'
    assert not ui.dialogs, ui.dialogs
    assert not errors, errors
    print('Cancel, undo, repeated run, reload and annual balances OK, isomerate shipped', shipment, 't', flush=True)


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('html', nargs='?', type=Path, default=Path('dist/index.html'))
    parser.add_argument('--browser', choices=['chromium', 'webkit'], default='chromium')
    parser.add_argument('--executable')
    args = parser.parse_args()
    with serve(args.html.read_bytes()) as url, sync_playwright() as pw:
        browser = getattr(pw, args.browser).launch(executable_path=args.executable)
        try:
            check(browser.new_page(viewport={'width': 1440, 'height': 900}), url)
        finally:
            browser.close()
