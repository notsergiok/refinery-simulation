"""Open v1 encrypted designs in a newer standalone build on the same origin."""
import argparse
import json
from pathlib import Path
import runpy

from playwright.sync_api import expect, sync_playwright
from browser_saves import read_browser_save
from profile_login import sign_in, saved

serve = runpy.run_path(str(Path(__file__).with_name('playtest-refinery-projects.py')))['serve_standalone']


def verify(page, url, previous):
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.set_default_timeout(60000)
    click, loc = page.click, page.locator
    menu = loc('#workspace-menu')
    old_id = 'site-reference-island'

    def active():
        return page.evaluate("localStorage.getItem('fraktsiya.user.test1.fraktsiya.workspace.active')")

    def record(site):
        saved(page)
        return read_browser_save(page, 'fraktsiya.world.' + site)

    def edit_source():
        loc('#installation-select').select_option(index=1)
        expect(loc('[data-service]')).to_have_attribute('aria-pressed', 'false')
        click('[data-service]')
        expect(loc('[data-service]')).to_have_attribute('aria-pressed', 'true')
        saved(page)

    page.route(url, lambda route: route.fulfill(status=200, content_type='text/html;charset=utf-8', body=previous))
    page.goto(url)
    sign_in(page, 'test1')
    click('#workspace-menu')
    click('#open-site-reference-island')
    expect(menu).to_contain_text('Автономный НПЗ', timeout=60000)
    assert active() == old_id
    edit_source()
    click('#workspace-menu')
    click('#site-create')
    loc('#site-name').fill('Именная копия')
    loc('#site-template').select_option('grid')
    click('#site-create-confirm')
    expect(menu).to_contain_text('Именная копия', timeout=60000)
    copy = active()
    assert copy.startswith('site-') and copy != 'site-reference-grid'
    expect(loc('#map-run-state')).to_have_attribute('data-state', 'ready', timeout=180000)
    click('#prices-tab')
    loc('[data-price="buy:crude"]').fill('31415')
    click('#price-apply')
    saved(page)
    before = {key: record(key) for key in (copy, old_id)}
    assert all(row['world']['reference']['version'] == 1 for row in before.values())
    assert before[copy]['world']['prices']['buy:crude'] == 31415
    print('Two edited v1 projects saved', flush=True)

    page.unroute(url)
    page.reload()
    sign_in(page, 'test1')
    expect(menu).to_contain_text('Именная копия', timeout=60000)
    assert active() == copy + '-v2'
    renewed = record(active())['world']
    assert renewed['reference'] == {'mode': 'grid', 'version': 2}
    assert renewed['prices']['buy:crude'] == 31415
    click('#workspace-menu')
    click('#site-archive summary')
    expect(loc('#archive-list [data-archive]')).to_have_count(2)
    for width in (320, 1280):
        page.set_viewport_size({'width': width, 'height': 800})
        assert loc('.workspace-lists').evaluate('d=>d.scrollWidth<=d.clientWidth+1'), width
    for site, data in before.items():
        with page.expect_download() as result:
            click(f'[data-archive="{site}"]')
        downloaded = json.loads(result.value.path().read_text())
        assert downloaded == data == record(site)
    print('Original projects and JSON downloads match exactly', flush=True)

    click('#upgrade-' + old_id)
    expect(menu).to_contain_text('Автономный НПЗ', timeout=60000)
    assert active() == old_id + '-v2'
    assert record(active())['world']['reference'] == {'mode': 'island', 'version': 2}
    edit_source()
    page.reload()
    sign_in(page, 'test1')
    expect(menu).to_contain_text('Автономный НПЗ', timeout=60000)
    loc('#installation-select').select_option(index=1)
    expect(loc('[data-service]')).to_have_attribute('aria-pressed', 'true')
    click('#workspace-menu')
    expect(loc('#archive-list [data-archive]')).to_have_count(2)
    expect(loc('#site-list').get_by_text('Именная копия', exact=True)).to_have_count(1)
    assert all(record(site) == data for site, data in before.items())
    click('#workspace-dialog button[value="cancel"]')
    click('#account')
    click('#logout')
    loc('#login-user').wait_for(state='visible')
    sign_in(page, 'tes2')
    click('#workspace-menu')
    expect(loc('#site-archive')).to_be_hidden()
    expect(loc('#site-list')).not_to_contain_text('Именная копия')
    assert not errors, errors
    print('Renewed projects survive re-login and stay private', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--previous', required=True, type=Path, help='Standalone build with version 1 examples')
    parser.add_argument('--html', type=Path, default=Path(__file__).resolve().parent.parent/'dist/index.html')
    parser.add_argument('--browser', choices=['webkit', 'chromium'], default='chromium')
    parser.add_argument('--executable')
    options = parser.parse_args()
    with serve(options.html.read_bytes()) as address, sync_playwright() as pw:
        browser = getattr(pw, options.browser).launch(executable_path=options.executable)
        try:
            verify(browser.new_page(), address, options.previous.read_bytes())
        finally:
            browser.close()
