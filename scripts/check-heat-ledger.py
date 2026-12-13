"""Verify utility balance across periods and drill down to the posting apparatus."""
import argparse
from pathlib import Path
from runpy import run_path
from playwright.sync_api import expect, sync_playwright
from profile_login import sign_in

ROOT = Path(__file__).resolve().parents[1]
serve_standalone = run_path(str(ROOT/'scripts/playtest-refinery-projects.py'))['serve_standalone']


def check(page, url, image):
    errors = []
    page.on('pageerror',lambda error:errors.append(str(error)))
    page.goto(url)
    sign_in(page)
    loc = page.locator
    expect(loc('#map-run-state')).to_have_attribute('data-state','ready',timeout=160000)
    page.click('#inspect-study')
    page.click('.thermal-panel > summary')
    level=loc('[data-ledger-level]')
    for period in ['day','week','month','year']:
        level.select_option('plant')
        page.click(f'[data-ledger-horizon="{period}"]')
        expect(loc('[data-heat-check]')).to_have_attribute('data-state','closed')
        expect(loc('[data-heat-check]')).to_be_visible()
        assert loc('[data-term]').count()==13
        assert loc('[data-heat-process]').count()>=12
        row=loc('[data-heat-process]').filter(has_text='Гидроочистка дизельного пула').first
        heat=row.locator('xpath=ancestor::tr/td[1]').inner_text()
        print(period, heat,'МВт·ч',flush=True)
        target=row.get_attribute('data-heat-process')
        row.click()
        expect(level).to_have_value('process')
        expect(loc('[data-ledger-process]')).to_have_value(target)
        expect(loc('[data-duty="heatingKWh"] td').first).to_have_text(heat)
        expect(loc('[data-heat-check]')).to_have_attribute('data-state','closed')
        level.select_option('installation')
        expect(loc('[data-heat-process]')).to_have_count(2)
        expect(loc('[data-heat-check]')).to_have_attribute('data-state','closed')
        expect(loc('[data-ledger-check]')).to_have_attribute('data-state','closed')
    level.select_option('plant')
    if image:
        loc('.thermal-panel').screenshot(path=image)
    page.set_viewport_size({'width':320,'height':720})
    expect(loc('[data-heat-check]')).to_be_visible()
    assert loc('.thermal-panel').evaluate('panel=>panel.scrollWidth<=panel.clientWidth+1')
    assert not errors,errors


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--html',type=Path,default=ROOT/'dist/index.html')
    p.add_argument('--browser',choices=['chromium','webkit'],default='chromium')
    p.add_argument('--executable')
    p.add_argument('--image')
    args=p.parse_args()
    with serve_standalone(args.html.read_bytes()) as url, sync_playwright() as pw:
        b=getattr(pw,args.browser).launch(executable_path=args.executable)
        check(b.new_page(viewport={'width':1366,'height':900}),url,args.image)
        b.close()
