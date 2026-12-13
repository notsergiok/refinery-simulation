"""Check annual distribution in the app via the ordinary test profile."""
from argparse import ArgumentParser
from playwright.sync_api import expect, sync_playwright
from profile_login import sign_in


def check(page, url):
    errors=[]
    page.on('pageerror', lambda error: errors.append(str(error)))
    response=page.goto(url,timeout=80000)
    assert response.ok
    sign_in(page)
    loc=page.locator
    page.set_default_timeout(45000)
    page.click('#sankey-tab')
    expect(loc('.sk-svg')).to_be_visible(timeout=180000)
    expect(loc('[data-sk-check]')).to_have_attribute('data-state','closed')
    assert '5 400,0' in loc('.sk-measures').inner_text().replace('\xa0',' ')
    expect(loc('.sk-ribbon')).to_have_count(41)
    expect(loc('.sk-node')).to_have_count(24)
    def check_fit():
        page.wait_for_timeout(150)
        issues=page.evaluate("""()=>{
            const problems=[];
            const labels=[...document.querySelectorAll('.sk-unit')];
            for (const n of labels) {
                const box=n.parentElement.querySelector('.sk-plaque').getBoundingClientRect();
                const bar=n.parentElement.querySelector('.sk-bar').getBoundingClientRect();
                if(Math.abs(bar.left-box.left)>0.05||Math.abs(bar.right-box.right)>0.05)
                    problems.push(n.textContent+' misplaced edges');
                for(const item of [n,n.parentElement.querySelector('.sk-value')]){
                    const label=item.getBoundingClientRect();
                    if(label.left<box.left-1||label.right>box.right+1||label.top<box.top-1||label.bottom>box.bottom+1)
                        problems.push(item.textContent+' clipped');
                }
                for (const other of labels) {
                    if(n===other)continue;
                    const b=other.parentElement.querySelector('.sk-plaque').getBoundingClientRect();
                    if(box.left<b.right&&b.left<box.right&&box.top<b.bottom&&b.top<box.bottom)
                        problems.push([n.textContent,other.textContent]);
                }
            }
            for(const node of document.querySelectorAll('#sankey,.sk-header,.sk-tools,.sk-legend,.sk-measures')){
                if(node.scrollWidth>node.clientWidth+1)problems.push(node.className);
            }
            return problems
        }""")
        assert not issues,issues
    check_fit()
    page.click('[data-sk-check]')
    expect(loc('.sk-card')).to_contain_text('Невязка')
    page.click('[data-sk-close]')
    initial=loc('.sk-zoom output').inner_text()
    page.click('[data-sk-zoom="1"]')
    assert initial!=loc('.sk-zoom output').inner_text()
    check_fit()
    page.click('[data-sk-zoom="0"]')
    loc('.sk-node').filter(has_text='Резервуары ДТ').click()
    expect(loc('.sk-card')).to_contain_text('РВС-А')
    expect(loc('.sk-card')).to_contain_text('РВС-Б')
    page.click('[data-sk-trace]')
    assert 2<loc('.sk-ribbon.sk-active').count()<41
    page.click('[data-sk-clear]')
    expect(loc('.sk-ribbon.sk-dim')).to_have_count(0)
    page.click('[data-sk-family="crude"]')
    expect(loc('.sk-ribbon.sk-active')).to_have_count(2)
    page.click('[data-sk-table]')
    expect(loc('.sk-list tbody tr:visible')).to_have_count(2)
    loc('.sk-list tbody tr:visible button').first.click()
    expect(loc('.sk-card')).to_contain_text('Δ запаса в трубе')
    page.click('[data-sk-close]')
    page.click('[data-sk-table]')
    loc('[data-sk-grade]').select_option(label='Вакуумный газойль')
    expect(loc('.sk-ribbon.sk-active')).to_have_count(3)
    page.click('[data-sk-all="1"]')
    expect(loc('.sk-ribbon')).to_have_count(55)
    check_fit()
    page.click('[data-sk-all="0"]')
    for width,height in ((1280,740),(1024,680),(768,860),(390,810),(320,660)):
        page.set_viewport_size({'width':width,'height':height})
        check_fit()
    page.click('#scheme-tab')
    page.click('#sankey-tab')
    expect(loc('.sk-svg')).to_have_count(1)
    assert not errors,errors


if __name__=='__main__':
    parser=ArgumentParser(description=__doc__)
    parser.add_argument('url')
    parser.add_argument('--browser',choices=['chromium','webkit'],default='chromium')
    parser.add_argument('--executable')
    args=parser.parse_args()
    with sync_playwright() as tools:
        browser=getattr(tools,args.browser).launch(executable_path=args.executable)
        try:
            check(browser.new_page(viewport={'width':1440,'height':900}),args.url)
            print(args.browser,'· Годовые потоки, фильтры, детализация, зум и размеры 320–1440 px проверены')
        finally:
            browser.close()
