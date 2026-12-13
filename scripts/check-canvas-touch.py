"""Exercise real one- and two-finger map gestures in a mobile Chromium viewport."""
from argparse import ArgumentParser
from math import isclose
from pathlib import Path
import runpy

from playwright.sync_api import sync_playwright
from profile_login import sign_in

serve = runpy.run_path(str(Path(__file__).with_name('playtest-refinery-projects.py')))['serve_standalone']


def check(page, url):
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(url)
    sign_in(page)
    page.wait_for_selector('#map-run-state[data-state=ready]', state='attached', timeout=120000)
    plant = page.locator('#plant')
    box = plant.bounding_box()
    y = round(box['y'] + box['height']/2)
    cdp = page.context.new_cdp_session(page)

    def camera():
        # The UI rounds zoom to a whole percent. Check the actual map transform
        # as well, so a small scale drift or a frozen pan still fails the test.
        result = plant.evaluate("""async canvas => {
          await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
          const {a,e,f} = canvas.getContext('2d').getTransform();
          const dpr = canvas.width / canvas.getBoundingClientRect().width;
          return [a/dpr, e/dpr, f/dpr, document.querySelector('#zoom-value').textContent,
                  window.visualViewport.scale];
        }""")
        scale, x, top, label, viewport = result
        assert scale > 0 and label == f'{round(100*scale)}%' and viewport == 1, result
        return scale, x, top

    def touch(event, *points):
        # The CDP touchEnd payload identifies the finger to lift. Sending
        # no points releases all remaining fingers.
        cdp.send('Input.dispatchTouchEvent', {
            'type': 'touch' + event,
            'touchPoints': [{'id': i, 'x': x, 'y': top} for i, x, top in points]
        })

    def pan(start, dx, dy, previous=None):
        i, x, top = start
        before = camera()
        if previous:
            assert all(isclose(a, b, abs_tol=.001) for a, b in zip(before, previous)), (
                'jump when lifting one finger', previous, before)
        touch('Move', (i, x+dx, top+dy))
        after = camera()
        assert isclose(after[0], before[0], rel_tol=1e-6), ('pan changed zoom', before, after)
        assert abs(after[1]-before[1]-dx) < 1 and abs(after[2]-before[2]-dy) < 1, (
            'pan did not follow finger', before, after, dx, dy)

    for lift in (1, 2):
        touch('Start', (1, 60, y-15))
        pan((1, 60, y-15), 30, 15)
        before = camera()
        touch('Start', (1, 90, y), (2, 250, y))
        touch('Move', (1, 50, y), (2, 290, y))
        bigger = camera()
        assert isclose(bigger[0]/before[0], 240/160, rel_tol=.01), ('spread', before, bigger)
        a, b = (1, 70, y), (2, 270, y)
        touch('Move', a, b)
        smaller = camera()
        assert isclose(smaller[0]/bigger[0], 200/240, rel_tol=.01), ('pinch', bigger, smaller)
        # Both fingers move symmetrically about the same canvas point.
        # Its world position must not drift during the pinch.
        for view in (bigger, smaller):
            factor = view[0]/before[0]
            for anchor, old, new in zip((170, y-box['y']), before[1:], view[1:]):
                assert abs((anchor-old)*factor-(anchor-new)) < 1, ('pinch centre drift', before, view)
        a, b = (1, 95, y+20), (2, 295, y+20)
        touch('Move', a, b)
        translated = camera()
        assert isclose(translated[0], smaller[0], rel_tol=1e-6), 'parallel fingers changed zoom'
        assert abs(translated[1]-smaller[1]-25) < 1 and abs(translated[2]-smaller[2]-20) < 1, (
            'parallel fingers did not pan the map', smaller, translated)
        lifted, remaining = (a, b) if lift == 1 else (b, a)
        touch('End', lifted)
        pan(remaining, -23, 34, translated)
        touch('End')
        print('Pinch and one-finger continuation OK after lifting finger', lift, flush=True)

    touch('Start', (3, 110, y), (4, 230, y))
    fixed = camera()
    touch('Start', (5, 170, y+80))
    touch('Move', (3, 90, y), (4, 250, y), (5, 170, y+80))
    touch('End', (5, 170, y+80))
    assert camera() == fixed, 'third contact changed the camera'
    touch('Move', (3, 70, y), (4, 270, y))
    assert isclose(camera()[0]/fixed[0], 200/160, rel_tol=.01), 'pinch baseline after third contact'
    touch('Cancel')
    fixed = camera()
    touch('Start', (6, 150, y))
    cdp.send('Input.dispatchMouseEvent', {
        'type': 'mouseWheel', 'x': 150, 'y': y, 'deltaX': 0, 'deltaY': -120
    })
    assert camera() == fixed, 'wheel interfered with touch'
    pan((6, 150, y), 55, -40)
    touch('End')
    assert not errors, errors
    print('Single-finger pan after cancellation OK')


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('html', type=Path)
    parser.add_argument('--executable')
    args = parser.parse_args()
    with serve(args.html.read_bytes()) as address, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=args.executable)
        try:
            check(browser.new_page(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True), address)
        finally:
            browser.close()
