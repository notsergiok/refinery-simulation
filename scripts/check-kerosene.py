"""Commission kerosene treatment on the starter site and verify annual deliveries."""
from argparse import ArgumentParser
import re

from playwright.sync_api import expect, sync_playwright
from profile_login import saved, sign_in


def check(page, url, joint):
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.set_default_timeout(45000)
    assert page.goto(url, timeout=80000).ok
    sign_in(page)
    loc, press = page.locator, page.click

    def ready():
        expect(loc('#map-run-state')).to_have_attribute('data-state', 'ready', timeout=240000)

    raw, treated = 'Прямогонный керосин', 'Гидроочищенный керосин'
    avts = set(loc('#installation-select option').filter(has_text='ЭЛОУ-АВТ').evaluate_all(
        '(opts) => opts.map(o => o.value)'))
    assert len(avts) == 2, avts
    press('#open-streams')
    loc('#stream-search').fill(raw)
    expect(loc('.stream-title h3')).to_have_text(raw)
    for group in avts:
        expect(loc(f'.stream-unit [data-inspect="{group}"]')).to_have_count(1)
    process = '2.05' if joint else '2.03'
    press(f'[data-design="card:{process}"]')
    # 625 t/h * 7.8% * 8,000 h = 390 kt of nameplate kerosene feed.
    press('#place-config')
    loc('#capacity-year').fill('390')
    press('#capacity-confirm')
    press('#place-nearby')
    press('#inspector [data-hookup]')
    expect(loc('.hook-main')).to_have_attribute('data-status', 'ready')
    unit = loc('#hookup-scope').input_value()
    assert unit
    builds = loc('.hook-supply label').all_text_contents()
    assert not builds, builds
    loc('#hookup-imports').uncheck()
    expect(loc('.hook-main')).to_have_attribute('data-status', 'ready')
    feed = loc('.hook-line').filter(has=page.get_by_text(raw, exact=True))
    expect(feed).to_have_count(1 if joint else 2)
    if joint:
        expect(loc('.hook-main')).to_contain_text('Подача на')
    source_ids = {s.split(' · ')[0] for s in feed.locator('.hook-path span:first-child small').all_text_contents()}
    assert source_ids <= avts, (source_ids, avts)
    expect(loc('#hookup-apply')).to_have_text('Применить план')
    print(process, '·', unit, '· CDU draw-off from', sorted(source_ids), flush=True)
    press('#hookup-apply')
    expect(loc('#hookup-dialog')).not_to_be_visible()
    saved(page)
    ready()

    press('#sankey-tab')
    expect(loc('[data-sk-check]')).to_have_attribute('data-state', 'closed')
    press('[data-sk-table]')

    def deliveries(material):
        loc('[data-sk-grade]').select_option(label=material)
        rows = loc('.sk-list tbody tr:visible').evaluate_all(
            '(rows) => rows.map(r => Array.from(r.cells, c => c.textContent))')
        assert rows and all(r[1] == material for r in rows), rows
        return [(r[2], r[3], float(re.sub(r'\s', '', r[5]).replace(',', '.'))) for r in rows]

    supplied, shipped = deliveries(raw), deliveries(treated)
    print('Annual deliveries, t', supplied, shipped, flush=True)
    assert {src.split(' · ')[-1] for src, _, _ in supplied} == source_ids
    assert all(dst.endswith(unit) and t > 0 for _, dst, t in supplied)
    # The Sankey includes both delivery to the finished-goods park and the
    # downstream site gate. Do not count the same tonne at both boundaries.
    park = [(dst, t) for src, dst, t in shipped if src.endswith(unit)]
    assert park and all('Сдача' in dst and t > 0 for dst, t in park)
    gate = [(src, t) for src, dst, t in shipped if dst.endswith('site-gate-kerosene')]
    assert len(shipped) == len(park) + len(gate) and gate, shipped
    assert {src for src, _ in gate} == {dst for dst, _ in park}
    feed_t = sum(t for _, _, t in supplied)
    product_t = sum(t for _, t in gate)
    assert 0 < product_t <= sum(t for _, t in park)
    # 360 continuous days give 421,200 t before vessel holdup and limitations.
    if joint:
        distillates = deliveries('Дистилляты на гидроочистку')
        diesel_t = sum(t for _, dst, t in distillates if dst.endswith(unit))
        assert abs(diesel_t - 4 * feed_t) < 20, (diesel_t, feed_t)
        assert 100000 < product_t < feed_t <= 105310, (feed_t, product_t)
    else:
        assert 418000 < product_t < feed_t <= 421201, (feed_t, product_t)
    assert not errors, errors


if __name__ == '__main__':
    p = ArgumentParser(description=__doc__)
    p.add_argument('url')
    p.add_argument('--browser', choices=['chromium', 'webkit'], default='chromium')
    p.add_argument('--executable')
    p.add_argument('--joint', action='store_true', help='Test the 2.05 diesel and kerosene co-treater')
    args = p.parse_args()
    with sync_playwright() as pw:
        browser = getattr(pw, args.browser).launch(executable_path=args.executable)
        try:
            check(browser.new_page(viewport={'width': 1440, 'height': 900}), args.url, args.joint)
        finally:
            browser.close()
