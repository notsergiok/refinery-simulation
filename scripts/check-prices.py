"""Exercise price sensitivity, validation, reset and saved values in the browser."""
from pathlib import Path
import argparse
import runpy
from playwright.sync_api import expect, sync_playwright
from profile_login import sign_in, saved

serve = runpy.run_path(str(Path(__file__).with_name('playtest-refinery-projects.py')))['serve_standalone']


def check(page, url):
    errors = []
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(url)
    sign_in(page)
    loc = page.locator
    click = page.click
    def ready():
        loc('#price-result').wait_for(timeout=180000)
    def field(key):
        return loc('[data-price="'+key+'"]')

    click('#prices-tab')
    ready()
    initial = loc('#price-result').inner_text()
    for width in [320,390,501,640,740,900,1024,1360,1600]:
        page.set_viewport_size({'width':width,'height':830})
        excess = page.evaluate("""()=>[...document.querySelectorAll(
            '#prices,.pr-panes,.pr-scroll,.pr-editor,.pr-analysis,.pr-card,.pr-controls,.pr-actions,.pr-filters,.pr-title'
        )].filter(e=>e.clientWidth+1<e.scrollWidth).map(e=>[e.className,e.scrollWidth-e.clientWidth])""")
        assert not excess,(width,excess)
    page.select_option('#price-year','2050')
    expect(loc('#price-chart')).to_contain_text('86,93')
    assert loc('#price-result').inner_text()==initial
    click('[data-price-kind="buy"]')
    loc('#price-search').fill('нефть')
    crude = field('buy:crude')
    expect(crude).to_be_visible()
    original = crude.input_value()
    crude.fill('1 2')
    expect(loc('#price-apply')).to_be_disabled()
    expect(crude).to_have_attribute('aria-invalid','true')
    crude.fill('0')
    expect(loc('#price-apply')).to_be_enabled()
    click('#price-cancel')
    expect(crude).to_have_value(original)
    crude.fill('29 000,25')
    updated = loc('#price-result').inner_text()
    assert initial!=updated
    expect(loc('#price-effect')).to_have_class('pr-loss')
    click('#scheme-tab')
    click('#prices-tab')
    expect(crude).to_have_value('29 000,25')
    loc('#price-search').fill('')
    click('[data-price-kind="discount"]')
    discount=field('discount:industrialDistillate')
    discount.fill('101')
    expect(loc('#price-apply')).to_be_disabled()
    click('[data-price-kind="sell"]')
    click('#price-errors')
    expect(discount).to_be_focused()
    discount.press('Escape')
    click('[data-price-kind="utility"]')
    field('utility:electricity').fill('7,4')
    assert updated!=loc('#price-result').inner_text()
    click('#price-reset')
    expect(loc('#price-apply')).to_be_disabled()
    assert initial==loc('#price-result').inner_text()
    click('[data-price-kind="buy"]')
    crude.fill('29 000,25')
    click('#price-apply')
    saved(page)
    ready()
    assert updated==loc('#price-result').inner_text()
    page.reload()
    sign_in(page)
    click('#prices-tab')
    ready()
    expect(crude).to_have_value('29000,25')
    assert updated==loc('#price-result').inner_text()
    click('#price-reset')
    assert initial==loc('#price-result').inner_text()
    click('#price-cancel')
    assert updated==loc('#price-result').inner_text()
    click('#price-investment')
    expect(loc('#inv-npv')).to_be_visible()
    assert not errors,errors
    print('Annual result ·',initial,'→',updated,flush=True)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('html',type=Path,nargs='?',default=Path('dist/index.html'))
    p.add_argument('--url')
    p.add_argument('--browser',choices=['chromium','webkit'],default='chromium')
    p.add_argument('--executable')
    args=p.parse_args()
    with sync_playwright() as pw:
        browser=getattr(pw,args.browser).launch(executable_path=args.executable)
        try:
            page=browser.new_page(viewport={'width':1420,'height':850})
            if args.url:
                check(page,args.url)
            else:
                with serve(args.html.read_bytes()) as url:
                    check(page,url)
        finally:
            browser.close()
