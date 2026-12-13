"""Test the five sandbox logins, save, logout, isolation and re-open."""
import argparse
from playwright.sync_api import sync_playwright, expect
from profile_login import sign_in, saved


def verify(browser, url):
    errors, binaries = [], []
    context = browser.new_context(viewport={'width':1366,'height':860})
    page = context.new_page()
    page.on('pageerror',lambda exc:errors.append(str(exc)))
    page.on('request', lambda r:binaries.append(r.url) if r.url.split('?')[0].endswith('.bin') else None)
    page.goto(url)
    click = page.click
    assert not page.locator('#plant').is_visible()
    page.fill('#login-user','test1')
    page.fill('#login-password','invalid')
    click('#login-form button')
    expect(page.locator('#login-error')).not_to_be_empty()
    assert not page.locator('#plant').is_visible()
    catalogue = None
    for user in ('test1','tes2','test3','test4','test5'):
        sign_in(page,user)
        assert page.inner_text('#account-name')==user
        tools = page.locator('.nav-tab, #arrange-layout, #arrange-offsites')
        assert all(tools.nth(i).is_visible() for i in range(tools.count()))
        click('#workspace-menu')
        choices = page.locator('#reference-list .site-choice')
        expect(choices).to_have_count(2)
        current = (tools.evaluate_all('(nodes) => nodes.map(n => n.id)'),
                   choices.evaluate_all('(nodes) => nodes.map(n => n.value)'))
        if catalogue is None:
            catalogue = current
        assert current == catalogue, (user, current)
        assert {'balance-tab','sankey-tab','open-hookup','open-advisor','arrange-layout',
                'arrange-offsites','production-tab','prices-tab','open-investment','open-blends'} <= set(current[0])
        assert 'Тестовая площадка 321' not in page.inner_text('#site-list')
        if user=='test1':
            click('#site-create')
            page.fill('#site-name','Тестовая площадка 321')
            click('#site-create-confirm')
            expect(page.locator('#workspace-menu')).to_contain_text('321',timeout=30000)
            click('#build-toggle')
            click('[data-build="avt"]')
            click('#place-nearby')
            click('#finish-connections')
            saved(page)
        else:
            click('#workspace-dialog button[value="cancel"]')
        click('#account')
        click('#save-now')
        expect(page.locator('#profile-status')).to_contain_text('Сохранено',timeout=30000)
        click('#logout')
        page.locator('#login-user').wait_for(state='visible')
        assert not page.locator('#workspace').is_visible()
        print(user,'OK',flush=True)
    sign_in(page,'test1')
    expect(page.locator('#workspace-menu')).to_contain_text('321',timeout=30000)
    assert 'АВТ' in page.text_content('#installation-select')
    page.reload()
    expect(page.locator('#workspace-menu')).to_contain_text('321',timeout=30000)
    assert 'АВТ' in page.text_content('#installation-select')
    if page.locator('meta[name=refinery-api]').count():
        other=browser.new_page()
        other.goto(url)
        sign_in(other,'test1')
        assert 'АВТ' in other.text_content('#installation-select')
        assert '321' in other.text_content('#workspace-menu')
        other.close()
    else:
        assert not page.evaluate("""Object.keys(localStorage).some(k=>k.includes('fraktsiya.user.') && localStorage[k].includes('"world":'))""")
    assert not errors, errors
    assert not binaries, binaries
    print('Verified project contents, profile separation and reload',flush=True)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url')
    parser.add_argument('--browser',choices=['webkit','chromium'],default='chromium')
    parser.add_argument('--executable')
    args=parser.parse_args()
    with sync_playwright() as pw:
        browser=getattr(pw,args.browser).launch(executable_path=args.executable)
        try:
            verify(browser,args.url)
        finally:
            browser.close()
