"""Verify a seasonal order, its annual output, saved fields and reference calendars."""
import argparse
from pathlib import Path
import runpy

from playwright.sync_api import sync_playwright, expect
from profile_login import sign_in, saved

serve=runpy.run_path(str(Path(__file__).with_name('playtest-refinery-projects.py')))['serve_standalone']


def check(page, url):
    errors=[]
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(url)
    sign_in(page)
    click, loc=page.click, page.locator
    ready='#map-run-state[data-state=ready]'
    close='#blend-dialog form[method=dialog] button'
    loc(ready).wait_for(timeout=180000)
    click('#open-blends')
    click('#bp-diesel')
    expect(loc('.dt-row:not(.dt-labels)')).to_have_count(12)
    expect(loc('#dt-mode')).to_contain_text('Авто')
    assert loc('.dt-row:not(.dt-labels)').nth(0).locator('.arcticT').bounding_box()['width']>0
    assert loc('.dt-row:not(.dt-labels)').nth(5).locator('.winterT').bounding_box()['width']==0
    for width in [320,375,700,768,1024,1400]:
        page.set_viewport_size({'width':width,'height':850})
        assert loc('#blend-dialog').evaluate('e=>e.scrollWidth-e.clientWidth')<=1,width
        assert loc('.dt-input input').first.bounding_box()['width']>=95,width
        assert loc('.dt-months').bounding_box()['y']>loc('.dt-input').bounding_box()['y']+30,width
    for key,value in [('arcticT','60'),('winterT','200')]:
        loc(f'#dt-plan [name={key}]').fill(value)
    click('.dt-months [value="12"]')
    click('#dt-plan button[type=submit]')
    expect(loc('#dt-mode')).to_contain_text('Применены')
    expect(loc('.dt-goals')).to_contain_text('200 из 200',timeout=240000)
    expect(loc('.dt-goals')).to_contain_text('60 из 60')
    saved(page)
    click(close)
    page.reload()
    sign_in(page)
    click('#open-blends')
    click('#bp-diesel')
    expect(loc('#dt-plan [name=arcticT]')).to_have_value('60')
    expect(loc('#dt-plan [name=winterT]')).to_have_value('200')
    expect(loc('.dt-months [value="12"]')).not_to_be_checked()
    click(close)
    for mode in ['grid','island']:
        click('#workspace-menu')
        click('#open-site-reference-'+mode)
        expect(loc('#workspace-menu')).to_contain_text('30 млн т', timeout=90000)
        loc(ready).wait_for(timeout=180000)
        click('#production-tab')
        click('#production [data-diesel-program]')
        expect(loc('#bp-diesel')).to_have_attribute('aria-pressed','true')
        expect(loc('.dt-row:not(.dt-labels)')).to_have_count(12,timeout=60000)
        values=loc('.dt-goals').inner_text().replace('\u00a0',' ')
        assert '2 400 из 2 400' in values and '1 100 из 1 100' in values,values
        expect(loc('.dt-months :checked')).to_have_count(6)
        if mode=='island':
            click('.dt-months [value="10"]')
            click('#dt-plan button[type=submit]')
            expect(loc('.dt-warning')).to_contain_text('ограничена',timeout=120000)
        click(close)
        click('#scheme-tab')
    assert not errors,errors


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('html',type=Path,nargs='?',default=Path('dist/index.html'))
    parser.add_argument('--browser',choices=['chromium','webkit'],default='chromium')
    parser.add_argument('--executable')
    args=parser.parse_args()
    with serve(args.html.read_bytes()) as url,sync_playwright() as pw:
        browser=getattr(pw,args.browser).launch(executable_path=args.executable)
        try:
            check(browser.new_page(viewport={'width':1366,'height':880}),url)
            print(args.browser,'· выпуск и цели ДТ, сохранение, два референса, дефицит, 320–1400 px')
        finally:
            browser.close()
