"""Move the demo oil park using the actual map controls, including touch and undo."""
import argparse
from pathlib import Path
import runpy

from playwright.sync_api import sync_playwright
from profile_login import sign_in, saved

serve_standalone = runpy.run_path(str(Path(__file__).with_name('playtest-refinery-projects.py')))['serve_standalone']


def check(page, url):
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(url)
    sign_in(page)
    page.wait_for_selector('#map-run-state[data-state=ready]', timeout=120000)
    click = page.click
    text = lambda selector: page.locator(selector).inner_text()
    area = page.locator('#plant').bounding_box()
    centre = area['y'] + area['height']/2
    # At 1280 CSS px the first park is on the left edge of the fit-to-screen
    # overview, with clear space above and the upper CDU train to the right.
    origin = (69, centre + 13)
    blocked = (265, centre - 39)
    target = (69, centre - 150)
    oil = page.locator('#installation-select option').filter(has_text='Приём нефти').get_attribute('value')
    initial = (text('#zoom-value'), text('#total-sales'))
    selected = lambda: page.locator('#installation-select').input_value()

    def drag(start, end, cancel=False):
        page.mouse.move(*start)
        page.mouse.down()
        page.mouse.move(*end, steps=6)
        if cancel:
            page.keyboard.press('Escape')
        page.mouse.up()

    click('#move-tool')
    drag(origin, blocked)
    assert 'занято' in text('#toast'), text('#toast')
    assert not page.locator('#undo-layout').is_visible()
    drag(origin, target, cancel=True)
    assert not page.locator('#undo-layout').is_visible()

    click('#move-tool')
    page.touchscreen.tap(*origin)
    page.touchscreen.tap(*target)
    page.locator('#undo-layout').wait_for()
    assert selected() == oil
    assert (text('#zoom-value'), text('#total-sales')) == initial
    click('#undo-layout')
    page.locator('#undo-layout').wait_for(state='hidden')
    page.keyboard.down('Shift')
    drag(origin, target)
    page.keyboard.up('Shift')
    page.locator('#undo-layout').wait_for()
    assert selected() == oil
    assert (text('#zoom-value'), text('#total-sales')) == initial

    saved(page)
    page.reload()
    page.wait_for_selector('#map-run-state[data-state=ready]', timeout=120000)
    assert text('#total-sales') == initial[1]
    page.mouse.click(target[0]-35, target[1]-25)
    # The commercial meter may take precedence over the group outline.
    if page.locator('#inspector .crumb').is_visible():
        click('#inspector .crumb')
    page.locator('[data-move]').wait_for()
    assert selected() == oil
    click('#arrange-layout')
    page.locator('#arrange-layout[aria-busy="false"]').wait_for(timeout=120000)
    click('[data-move]')
    for _ in range(3):
        click('#zoom-out')
    page.mouse.click(175, centre - 240)
    assert 'перемещена' in text('#toast'), text('#toast')
    assert selected() == oil
    click('#undo-layout')
    assert text('#total-sales') == initial[1]
    page.set_viewport_size({'width':390,'height':844})
    click('#open-intake')
    click('[data-move]')
    assert not page.locator('#inspector').is_visible()
    page.touchscreen.tap(210, 255)
    assert 'перемещена' in text('#toast'), text('#toast')
    assert selected() == oil
    click('#undo-layout')
    assert not errors, errors
    print('Passed · collision, Esc, two taps, undo, Shift-drag, save and reload, inspector move after auto-layout')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('html', type=Path)
    parser.add_argument('--browser', choices=['webkit', 'chromium'], default='chromium')
    parser.add_argument('--executable')
    args = parser.parse_args()
    with serve_standalone(args.html.read_bytes()) as url, sync_playwright() as pw:
        browser = getattr(pw, args.browser).launch(executable_path=args.executable)
        try:
            page = browser.new_page(viewport={'width': 1280, 'height': 900}, has_touch=True)
            check(page, url)
        finally:
            browser.close()
