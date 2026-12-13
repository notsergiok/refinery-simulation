"""Exercise project planning, validation, adoption and undo on an HTTP build."""
import argparse
from playwright.sync_api import sync_playwright, expect
from profile_login import sign_in,saved


def check(page,url,images,mixture=False):
    errors=[]
    page.on('pageerror',lambda error: (errors.append(str(error)),print('pageerror',error,flush=True)))
    page.set_default_timeout(60000)
    assert page.goto(url,timeout=75000).ok
    loc=page.locator
    press=page.click
    def pic(name):
        if images:page.screenshot(path=images+'-'+name+'.png')
    def ready():
        expect(loc('#map-run-state')).to_have_attribute('data-state','ready',timeout=210000)
    def stage(value):
        expect(loc('.pg-message')).to_have_attribute('data-stage',value,timeout=210000)
    def result():
        return loc('.pg-metrics strong').first.inner_text()
    sign_in(page)
    ready()
    press('#production-tab')
    stage('ready')
    base=result()
    pic('before')
    print('Base',base,flush=True)
    for width in [320,390,480,551,600,640,680,740,741,768,820,842,865,940,970,971,1020,1100,1160,1181,1200,1280,1381,1450,1531,1600]:
        page.set_viewport_size({'width':width,'height':885})
        excess=page.evaluate("""()=>[...document.querySelectorAll('.control-bar,.control-bar nav, .control-bar .nav-tab, #production,.pg-wrap, .pg-body, .pg-report, .pg-metrics')]
          .filter(n=>n.offsetWidth&&n.scrollWidth>n.clientWidth+2).map(n=>[n.className||n.id,n.scrollWidth-n.clientWidth])""")
        if width in (320,768,1020):pic(str(width))
        assert not excess,(width,excess)
    page.set_viewport_size({'width':1440,'height':900})
    crude=loc('#pg-purchases-0-min')
    press('#pg-form details:has(#pg-purchases-0-min) summary')
    crude.fill('6000')
    press('#pg-run')
    stage('infeasible')
    assert not loc('#pg-apply').count()
    print('Unattainable minimum explains',loc('.pg-result').inner_text()[:265],flush=True)
    press('#pg-reset')
    press('#pg-run')
    stage('verify')
    pic('plan')
    press('#pg-stop')
    stage('cancelled')
    assert not loc('#pg-apply').count()
    press('#pg-run')
    stage('verified')
    physical=result()
    pic('verified')
    assert physical!=base
    print('Verified',physical,loc('.pg-proposal').inner_text()[:390],flush=True)
    for tab in ['purchases','quality','money','groups']:
        press('[data-pg-tab="'+tab+'"]')
        assert loc('#production tbody tr').count()>1
    pic('units')
    press('#pg-apply')
    stage('applied')
    saved(page)
    assert result()==physical
    press('#sankey-tab')
    expect(loc('#sankey svg').first).to_be_visible(timeout=20000)
    pic('sankey')
    press('#prices-tab')
    expect(loc('#price-result')).to_have_text(physical)
    press('#production-tab')
    stage('applied')
    press('#pg-undo')
    stage('ready')
    assert result()==base
    saved(page)
    if mixture:
        press('#pg-form details:has(#pg-alt) summary')
        loc('#pg-alt').select_option('arabMedium')
        loc('#pg-alt-price').fill('24000')
        loc('#pg-share').select_option('.5' if loc('#pg-share option[value=".5"]').count() else '0.5')
        press('#pg-form details:has(#pg-purchases-0-max) summary')
        loc('#pg-purchases-0-max').fill('5000')
        press('#pg-run')
        stage('verified')
        mixed=result()
        press('#pg-apply')
        stage('applied')
        saved(page)
        press('#prices-tab')
        expect(loc('#prices input[data-price="buy:crude"]')).to_have_value('26000')
        page.reload()
        sign_in(page)
        press('#production-tab')
        stage('applied')
        assert result()==mixed
        assert loc('#pg-purchases-0-max').input_value()=='5000'
        assert loc('#pg-alt').input_value()==''
        press('#pg-undo')
        stage('ready')
        saved(page)
        assert result()==base
        print('Mixture, price, limit and undo after reload OK',flush=True)
    assert not errors,errors
    print('Application, prices, annual flows and undo OK',flush=True)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('url')
    p.add_argument('--browser',choices=['chromium','webkit'],default='chromium')
    p.add_argument('--executable')
    p.add_argument('--images')
    p.add_argument('--mixture',action='store_true',help='Also verify saving a second crude and undo after reload')
    args=p.parse_args()
    with sync_playwright() as pw:
        browser=getattr(pw,args.browser).launch(executable_path=args.executable)
        try:check(browser.new_page(viewport={'width':1440,'height':900}),args.url,args.images,args.mixture)
        finally:browser.close()
