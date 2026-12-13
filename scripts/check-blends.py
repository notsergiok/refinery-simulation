"""Check trial, optimization, operating controls and persistence in a standalone build."""
import argparse
from pathlib import Path
import runpy

from playwright.sync_api import sync_playwright, expect
from profile_login import sign_in, saved

serve_standalone=runpy.run_path(str(Path(__file__).with_name('playtest-refinery-projects.py')))['serve_standalone']


def check(page,url):
    errors=[]
    page.on('pageerror',lambda error: errors.append(str(error)))
    page.goto(url)
    sign_in(page)
    page.locator('#map-run-state[data-state=ready]').wait_for(timeout=120000)
    click=page.click
    dialog=page.locator('#blend-dialog')
    click('#open-blends')
    expect(dialog).to_be_visible()
    expect(page.locator('#blend-grade')).to_have_value('diesel-C')
    click('#blend-add')
    expect(dialog.locator('[data-state=fail]')).to_be_visible()
    click('#blend-solve')
    expect(dialog.locator('[data-state=pass]')).to_be_visible()
    expect(dialog.locator('[data-quality=sulfurMgKg] b')).to_have_text('10')
    for width in [320,390,700,1024,1400]:
        page.set_viewport_size({'width':width,'height':820})
        for node in (dialog,page.locator('#blend-rows')):
            assert node.evaluate('e=>e.scrollWidth-e.clientWidth')<=1,width
    click('#blend-strategy')
    expect(dialog).to_be_hidden()
    saved(page)
    click('#open-blends')
    expect(page.locator('#blend-strategy')).to_contain_text('Разделить')
    assert not dialog.locator('[data-remove-trial]').count()
    page.select_option('#blend-grade','ai-95')
    expect(dialog.locator('[data-state=fail]')).to_be_visible()
    click('#blend-solve')
    expect(dialog.locator('[data-state=pass]')).to_be_visible()
    expect(dialog.locator('[data-quality=ron] b')).to_have_text('95')
    click('#blend-ratio')
    expect(dialog).to_be_hidden()
    saved(page)
    page.reload()
    sign_in(page)
    click('#open-blends')
    expect(page.locator('#blend-strategy')).to_contain_text('Разделить')
    page.select_option('#blend-grade','ai-95')
    click('#blend-auto')
    expect(dialog).to_be_hidden()
    saved(page)
    click('#open-blends')
    page.select_option('#blend-grade','ai-95')
    assert not dialog.locator('#blend-auto').count()
    assert not errors,errors


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('html',type=Path,nargs='?',default=Path('dist/index.html'))
    parser.add_argument('--browser',choices=['chromium','webkit'],default='chromium')
    parser.add_argument('--executable')
    args=parser.parse_args()
    with serve_standalone(args.html.read_bytes()) as url,sync_playwright() as pw:
        browser=getattr(pw,args.browser).launch(executable_path=args.executable)
        try:
            check(browser.new_page(viewport={'width':1366,'height':880}),url)
            print(args.browser,'· ДТ и АИ-95, оптимизация, смена режима, восстановление, 320–1400 px')
        finally:
            browser.close()
