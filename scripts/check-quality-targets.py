"""Browser regression for product targets, reference specs and a change of crude."""
import argparse
from playwright.sync_api import sync_playwright, expect
from profile_login import sign_in, saved


def check(page, url, screenshots):
    errors = []
    page.on('pageerror',lambda exc:errors.append(str(exc)))
    page.goto(url)
    sign_in(page)
    loc = page.locator
    def ready():
        expect(loc('#map-run-state')).to_have_attribute('data-state','ready',timeout=150000)
    ready()
    page.click('#open-intake')
    assert loc('#feed-assay option').count() >= 114
    page.click('#browse-crudes')
    expect(loc('#assay-preview h3')).to_have_text('Urals')
    assert loc('#assay-preview tbody tr').count()==6
    assert loc('#assay-preview a').count()==2
    if screenshots:
        page.screenshot(path='/tmp/refinery-view-assay.png')
    loc('#assay-list').select_option('register')
    assert loc('#assay-hits button').count()==354
    loc('#assay-hits button').filter(has_text='без разгонки').first.click()
    assert loc('#use-assay').is_disabled()
    loc('#assay-list').select_option('samples')
    loc('#assay-search').fill('Arab Medium')
    expect(loc('#assay-preview h3')).to_have_text('Arab Medium')
    page.click('#assay-dialog [value=cancel]')
    assert loc('#feed-assay').input_value()=='urals'
    page.click('[data-horizon=year]')
    page.click('#inspect-study')
    page.click('.spec-panel summary')
    loc('[data-ledger-standard] option').nth(32).wait_for(state='attached')
    loc('[data-ledger-standard]').select_option('diesel-C')
    expect(loc('.spec-panel')).to_contain_text('Цетановое')
    page.click('#scheme-tab')
    choices=loc('#installation-select')
    choices.select_option(label=next(s for s in loc('#installation-select option').all_text_contents() if 'депара' in s.lower()))
    for mode,target in [('normal','8'),('high','5'),('low','50')]:
        if mode!='normal':
            loc('#process-mode').select_option(mode)
        ready()
        expect(loc('.sulfur-goal')).to_have_attribute('data-target',target,timeout=30000)
        report=loc('#operating-readout').inner_text()
        assert 'кг/т' in report and 'т/сут' in report
        dewax=loc('[data-process="game:dewax"] .output-spec').first.inner_text()
        print(mode, loc('.sulfur-goal strong').last.inner_text(), dewax,flush=True)
        sulfur=float(dewax.split('S ')[1].split(' ')[0].replace(',','.'))
        assert sulfur<=float(target) + 0.1 and sulfur>float(target)*.85,dewax
    page.click('#open-intake')
    page.click('#browse-crudes')
    page.fill('#assay-search','Arab Medium')
    page.click('#use-assay')
    expect(loc('#feed-assay')).to_have_value('arabMedium')
    saved(page)
    page.reload()
    sign_in(page)
    page.click('#open-intake')
    expect(loc('#feed-assay')).to_have_value('arabMedium')
    loc('#feed-assay').select_option('custom')
    loc('[name=profiles]').check()
    loc('[name=s3]').fill('6500')
    loc('[name=d3]').fill('836')
    page.click('#quality-form button')
    expect(loc('#feed-assay')).to_have_value('custom')
    expect(loc('[data-feed-node] .tbp-table tbody tr').nth(3)).to_contain_text('836')
    saved(page)
    assert not errors,errors
    print('Checked public assays, missing measurements, manual cuts, saved grade and three diesel targets',flush=True)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url')
    parser.add_argument('--browser',choices=['webkit','chromium'],default='chromium')
    parser.add_argument('--executable')
    parser.add_argument('--screenshots',action='store_true')
    args=parser.parse_args()
    with sync_playwright() as pw:
        browser=getattr(pw,args.browser).launch(executable_path=args.executable)
        check(browser.new_page(viewport={'width':1366,'height':920}),args.url,args.screenshots)
        browser.close()
