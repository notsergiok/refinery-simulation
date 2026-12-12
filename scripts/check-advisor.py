#!/usr/bin/env python3
"""Play both recommendation workflows through the built simulator's GUI."""
import argparse
from pathlib import Path
import runpy

from playwright.sync_api import sync_playwright
from profile_login import sign_in, saved

serve_standalone = runpy.run_path(str(Path(__file__).with_name('playtest-refinery-projects.py')))['serve_standalone']


def check(page, url):
    errors = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.goto(url)
    sign_in(page)

    def click(selector):
        page.locator(selector).click()

    def advice(site=True):
        click('#open-advisor' if site else '[data-game-advisor] summary')
        box = page.locator('[data-game-advisor][open]')
        box.locator('.advisor-note').last.wait_for(state='visible')
        assert 'Не удалось' not in box.inner_text()
        rows = box.locator('.advisor-row')
        titles = rows.all_inner_texts()
        assert len(set(titles)) == len(titles), titles
        return box

    def builds(box):
        buttons = box.locator('[data-advisor-build]')
        types = buttons.evaluate_all("els => els.map(b => b.getAttribute('data-advisor-build'))")
        assert len(set(types)) == len(types), types
        return types

    def choose(code):
        click(f'[data-advisor-build="{code}"]')

    # In the demo the new VGO hydrotreater receives a capped branch from
    # existing dispatch. The sizing dialog must carry the proposed capacity.
    box = advice()
    assert 'card:2.07' in builds(box), box.inner_text()
    proposal = box.locator('.advisor-row').filter(has=page.locator('[data-advisor-build="card:2.07"]'))
    assert 'текущей отгрузки' in proposal.inner_text()
    assert '3396т/сут' in ''.join(proposal.inner_text().split())
    choose('card:2.07')
    click('#place-config')
    assert page.input_value('#capacity-value') == '3396'
    assert page.input_value('#capacity-year') == '1132'
    click('#capacity-confirm')
    click('#place-nearby')
    assert 'Гидроочистка' in page.inner_text('#connection-title')
    click('#auto-connect-process')
    assert page.locator('#auto-connect-process').is_disabled()
    assert 'Вакуумный газойль' in page.text_content('#connected-paths')
    assert 'Водород' in page.text_content('#connected-paths')
    assert page.locator('[data-disconnect]').count() == 2
    box = advice(site=False)
    assert not box.locator('[data-advisor-connect]').count(), box.inner_text()
    assert not {'card:2.07', 'import:vgo', 'import:hydrogen'}.intersection(builds(box))
    click('#finish-connections')
    assert 'card:2.07' not in builds(advice())

    # Cold start. A real feed displaces the corresponding purchase, and a
    # single advised line must disappear immediately after confirmation.
    click('#workspace-menu')
    click('#site-create')
    page.fill('#site-name', 'Проверка рекомендаций')
    click('#site-create-confirm')
    page.wait_for_function("document.querySelector('#workspace-menu').textContent.includes('Проверка рекомендаций')")
    box = advice()
    assert set(builds(box)) == {'card:1.01', 'import:crude', 'import:water', 'import:demulsifier'}
    choose('import:crude')
    click('#place-nearby')
    click('#finish-connections')
    box = advice()
    assert 'import:crude' not in builds(box)
    choose('card:1.01')
    click('#place-nearby')
    box = advice(site=False)
    assert set(builds(box)) == {'import:water', 'import:demulsifier'}, box.inner_text()
    click('[data-advisor-connect]')
    assert 'Нефть' in page.locator('#pipe-material').evaluate('select => select.selectedOptions[0].textContent')
    click('#connect-route')
    box = advice(site=False)
    assert not box.locator('[data-advisor-connect]').count()
    assert set(builds(box)) == {'import:water', 'import:demulsifier'}
    click('[data-connections]')
    assert page.locator('#auto-connect-process').is_disabled()
    assert page.locator('[data-disconnect]').count() == 1
    saved(page)
    assert not errors, errors


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('html', type=Path, nargs='?', default=Path('dist/index.html'))
    parser.add_argument('--browser', choices=['chromium', 'webkit'], default='chromium')
    parser.add_argument('--executable')
    args = parser.parse_args()
    with serve_standalone(args.html.read_bytes()) as url, sync_playwright() as pw:
        browser = getattr(pw, args.browser).launch(executable_path=args.executable)
        try:
            check(browser.new_page(viewport={'width': 1440, 'height': 900}), url)
            print(f'{args.browser} · ВГО и водород подключены, мощность перенесена, повторных линий и поставок нет.')
        finally:
            browser.close()
