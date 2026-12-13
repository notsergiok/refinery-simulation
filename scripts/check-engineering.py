"""Exercise the feed register, commissioning workflow and project economics on an HTTP build."""
import argparse
import re
from playwright.sync_api import sync_playwright, expect
from profile_login import sign_in, saved


def run(page, url):
    errors = []
    page.on('pageerror', lambda err: errors.append(str(err)))
    response = page.goto(url, timeout=80000)
    assert response.ok
    sign_in(page)
    loc = page.locator
    press = page.click
    page.set_default_timeout(45000)
    def ready():
        expect(loc('#map-run-state')).to_have_attribute('data-state', 'ready', timeout=180000)
    def state(status):
        expect(loc('.hook-main')).to_have_attribute('data-status', status, timeout=45000)
    def count(kind):
        return int(loc('[data-hookup-count='+kind+']').text_content())
    def inputs():
        return loc('.hook-supply input')
    def choices():
        return loc('#installation-select option').count()
    def check_fit():
        excess = page.evaluate("""()=>[...document.querySelectorAll(
            '.control-bar,.map-nav,#study-summary,dialog[open],.hook-main,.hook-options,#stream-detail,#stream-list'
        )].filter(x=>x.offsetWidth && x.scrollWidth>x.clientWidth+1).map(x=>[x.id,x.className,x.scrollWidth-x.clientWidth])""")
        assert not excess, excess

    ready()
    initial = choices()
    for width in [320,390,458,640,670,768,865,970,1100,1145,1200,1310,1385,1450]:
        page.set_viewport_size({'width':width,'height':890})
        check_fit()
    press('#open-streams')
    # Match the number of materials advertised by the register, including
    # new trade products added after the original 118 streams.
    entries = loc('#stream-list button > span').all_text_contents()
    expect(loc('#streams-dialog .eng-head small')).to_contain_text(str(len(entries))+' потоков')
    assert len(entries) >= 118 and len(set(entries)) == len(entries)
    assert 'Водород' in entries and 'Нефть сырая' in entries
    loc('#stream-search').fill('Тяжёлый газойль коксования')
    expect(loc('.stream-title')).to_contain_text('Тяжёлый газойль коксования')
    for code in ['2.07','4.01','4.04','4.05']:
        assert loc(f'[data-design="card:{code}:cokerGasOil"]').count(), code
    page.set_viewport_size({'width':320,'height':752})
    check_fit()
    press('#streams-dialog .eng-icon')
    press('#open-hookup')
    state('complete')
    check_fit()
    assert not count('routes') and not count('builds')
    assert loc('#hookup-apply').is_disabled()
    press('#hookup-cancel')
    print('Demo, stream register, capacities and header widths OK',flush=True)
    page.set_viewport_size({'width':1420,'height':900})
    press('#open-investment')
    loc('#inv-npv').wait_for()
    previous = loc('#inv-npv').inner_text()
    expect(loc('#inv-source')).to_have_value('plant')
    expect(loc('#inv-term')).to_have_value('20')
    expect(loc('#inv-duration')).to_have_text('60 мес.')
    expect(loc('#inv-pi')).to_be_visible()
    expect(loc('#inv-payback')).to_be_visible()
    assert loc('#inv-months tbody tr').count()==60
    assert loc('#inv-cash tbody tr').count()==25
    loc('#inv-delivery').fill('42')
    expect(loc('#inv-duration')).to_have_text('66 мес.')
    assert loc('#inv-months tbody tr').count()==66
    assert loc('#inv-cash tbody tr').count()==26
    assert loc('#inv-npv').inner_text()!=previous
    loc('#inv-source').select_option('manual')
    loc('#inv-capex').fill('250')
    assert loc('#inv-npv').inner_text()!=previous
    press('#inv-save')
    expect(loc('#inv-status')).to_contain_text('Сохран',timeout=30000)
    press('#investment-dialog [value=cancel]')
    page.reload()
    sign_in(page)
    press('#open-investment')
    loc('#inv-npv').wait_for(timeout=180000)
    expect(loc('#inv-source')).to_have_value('manual')
    expect(loc('#inv-delivery')).to_have_value('42')
    assert float(loc('#inv-capex').input_value())==250
    press('#investment-dialog [value=cancel]')
    assert choices()==initial
    print('Saved investment scenario restored',flush=True)
    press('#workspace-menu')
    press('#site-create')
    loc('#site-name').fill('Первая очередь')
    press('#site-create-confirm')
    expect(loc('#workspace-menu')).to_contain_text('Первая очередь',timeout=30000)
    press('#open-hookup')
    state('empty')
    press('#hookup-build')
    press('[data-build="avt"]')
    press('#place-nearby')
    press('#inspector [data-hookup]')
    state('ready')
    assert loc('#hookup-scope').input_value()
    assert count('builds')==7 and count('routes')==7
    press('.hook-supply summary')
    assert inputs().count()==2
    inputs().first.uncheck()
    state('ready')
    assert count('builds')<7
    inputs().first.check()
    state('ready')
    assert count('builds')==7
    loc('#hookup-dispatch').uncheck()
    state('ready')
    assert count('builds')==2 and count('routes')==2
    loc('#hookup-imports').uncheck()
    state('blocked')
    assert loc('#hookup-apply').is_disabled()
    press('#hookup-cancel')
    assert choices()==2
    press('#open-hookup')
    state('ready')
    press('#hookup-apply')
    expect(loc('#installation-select option')).to_have_count(9,timeout=45000)
    saved(page)
    ready()
    assert float(re.sub(r'[^0-9,]','',loc('#total-sales').inner_text()).replace(',','.'))>6000
    print('New site, one AVT, imports and shipment. Sales',loc('#total-sales').inner_text(),flush=True)
    press('#open-hookup')
    state('complete')
    assert count('routes')==0 and count('builds')==0
    press('#hookup-cancel')
    press('#balance-tab')
    expect(loc('[data-ledger-check]')).to_have_attribute('data-state','closed')
    expect(loc('[data-heat-check]')).to_have_attribute('data-state','closed')
    assert not errors,errors
    print('No duplicate infrastructure. Both balances verified',flush=True)

    press('#scheme-tab')
    press('#workspace-menu')
    press('#site-create')
    loc('#site-name').fill('Собственный водород')
    press('#site-create-confirm')
    expect(loc('#workspace-menu')).to_contain_text('Собственный водород',timeout=30000)
    for query,design in [('Водород','card:2.04'),('Природный газ (метановая основа)','import:methane')]:
        press('#open-streams')
        loc('#stream-search').fill(query)
        loc('#stream-list button').filter(has_text=re.compile('^'+re.escape(query)+'$')).first.click()
        press(f'[data-design="{design}"]')
        press('#place-nearby')
    press('#open-hookup')
    state('ready')
    for attempt in range(2):
        press('.hook-production summary')
        expect(loc('[data-production]')).to_have_count(1,timeout=45000)
        press('[data-production]')
        expect(loc('.hook-preview')).to_be_visible()
        expect(loc('.hook-build').first).to_contain_text('Производство водорода')
        if not attempt:
            press('.hook-preview button')
            state('ready')
            assert choices()==3
    final_count=choices()+count('builds')
    press('#hookup-apply')
    expect(loc('#installation-select option')).to_have_count(final_count,timeout=45000)
    ready()
    press('#open-hookup')
    state('complete')
    assert not count('routes') and not count('builds')
    assert not errors,errors
    print('On-site hydrogen alternative and recheck OK',flush=True)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('url')
    p.add_argument('--browser',choices=['chromium','webkit'],default='chromium')
    p.add_argument('--executable')
    args=p.parse_args()
    with sync_playwright() as pw:
        b=getattr(pw,args.browser).launch(executable_path=args.executable)
        try:
            run(b.new_page(viewport={'width':1420,'height':900}),args.url)
        finally:
            b.close()
