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
    assert page.locator('#blend-grade option').evaluate_all(
        '(rows)=>rows.map(r=>r.value)') == ['diesel-C','diesel-class-2','diesel-class-4','ai-92','ai-95','ai-100']
    page.select_option('#blend-grade','diesel-class-2')
    draws=dialog.locator('[data-value=taken]')
    for i in range(draws.count()):
        draws.nth(i).fill('0')
    click('#blend-add')
    trial=dialog.locator('.bp-row').last
    trial.locator('[data-value=s]').fill('8')
    trial.locator('[data-value=d]').fill('830')
    expect(dialog.locator('[data-quality=cfppC]')).to_have_attribute('data-status','missing')
    trial.locator('[data-value=cfppC]').fill('−38,6')
    trial.locator('[data-value=cloudC]').fill('-30')
    expect(dialog.locator('.bp-verdict')).to_have_attribute('data-state','pass')
    expect(trial.locator('[data-value=cfppC]')).to_have_value('−38,6')
    expect(dialog.locator('[data-quality=cfppC] b')).to_have_text('-39')
    trial.locator('[data-value=s]').fill('10,2')
    expect(dialog.locator('[data-quality=sulfurMgKg] b')).to_have_text('> 10')
    expect(dialog.locator('.bp-verdict')).to_have_attribute('data-state','fail')
    trial.locator('[data-value=s]').fill('8')
    page.select_option('#blend-grade','diesel-class-4')
    expect(dialog.locator('[data-quality=cfppC]')).to_have_attribute('data-status','outside')
    trial.locator('[data-value=cfppC]').fill('-44')
    trial.locator('[data-value=cloudC]').fill('-34')
    expect(dialog.locator('.bp-verdict')).to_have_attribute('data-state','pass')
    for width in [320,390,700,1024,1400]:
        page.set_viewport_size({'width':width,'height':820})
        assert dialog.evaluate('e=>e.scrollWidth-e.clientWidth')<=1,width
        assert page.locator('#blend-rows').evaluate('e=>e.scrollWidth-e.clientWidth')<=1,width
    click('[data-remove-trial]')
    page.select_option('#blend-grade','diesel-C')
    click('#blend-all')
    click('#bp-many')
    expect(page.locator('#mg-source')).to_have_value('feed')
    expect(page.locator('#mg-result')).to_contain_text('Распределение компонентов')
    expect(page.locator('#mg-result tbody').first.locator('tr')).to_have_count(3)
    assert page.locator('#mg-grades [data-ron]').evaluate_all(
        '(rows)=>rows.map(r=>[r.dataset.ron,r.querySelector("[data-prop=price]").value])') == [
        ['92','100'],['95','104'],['100','110']]
    click('#mg-grades [data-duplicate="92"]')
    expect(page.locator('#mg-grades select').nth(1)).to_have_value('K4')
    click('#mg-solve')
    expect(page.locator('#mg-result tbody').first.locator('tr')).to_have_count(4)
    click('#mg-grades button[aria-label^="Удалить"]')
    page.locator('#mg-grades select').first.select_option('K4')
    page.locator('#mg-grades [data-prop=min]').first.fill('999999999')
    click('#mg-solve')
    expect(page.locator('#mg-result')).to_contain_text('минимумы недостижимы')
    page.locator('#mg-grades [data-prop=min]').first.fill('0')
    page.select_option('#mg-source','tanks')
    click('#mg-program summary')
    page.select_option('#mg-extra','alkylate')
    page.locator('#mg-program [data-prop=mass]').fill('1,5')
    click('#mg-solve')
    expect(page.locator('#mg-result')).to_contain_text('Сценарная закупка')
    for width in [320,390,700,1024,1400]:
        page.set_viewport_size({'width':width,'height':820})
        assert dialog.evaluate('e=>e.scrollWidth-e.clientWidth')<=1,width
    click('#bp-single')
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
    page.select_option('#blend-grade','ai-100')
    expect(page.locator('[data-quality=ron] small')).to_contain_text('100')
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
            print(args.browser,'· ДТ, АИ-92, 95 и 100, оптимизация, смена режима, восстановление, 320–1400 px')
        finally:
            browser.close()
