"""Browser regression for period selectors and assays on two physical supply lines.

Run from the repository with python3 scripts/check-ledger-view.py [--browser webkit].
The fixture uses the shipping simulator, archive and report component.
"""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import threading
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = """<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/ledger.css">
<style>body{display:block;overflow:auto}#ledger-fixture{width:100%;max-width:1100px;margin:auto}</style>
<main id="ledger-fixture"></main><script type="module">
import {createEmptyWorld,buildGroup,setSourceQuality,connect,step,advanceTime} from '/engine.mjs';
import {M} from '/scenario-data.mjs';
import {resetLedger} from '/game-ledger.mjs';
import {renderLedger} from '/game-ledger-view.mjs';
const world=createEmptyWorld();world.cash=1e9;
const a=buildGroup(world,'import:crude',-1200,-300),b=buildGroup(world,'import:crude',-1200,300),g=buildGroup(world,'at',0,0);
const node=(group,key)=>world.nodes.find(n=>n.groupId===group.id&&n.key===key);
a.label='Северный поставщик';b.label='Южный поставщик';
setSourceQuality(world,node(a,'account').id,{sulfurWtPct:.7});
setSourceQuality(world,node(b,'account').id,{sulfurWtPct:1.55});
const inlet=node(g,'feed'),line=s=>connect(world,node(s,'buffer').id,inlet.id,'liquid',[M.crude]);
const p=line(a),q=line(b);
world.time=15*86400-600;resetLedger(world);step(world,720);
const view=renderLedger(document.querySelector('main'),world);
const projected=createEmptyWorld();projected.cash=1e9;const vendor=buildGroup(projected,'import:finishedDiesel',0,0);
const account=projected.nodes.find(n=>n.groupId===vendor.id&&n.key==='account');
setSourceQuality(projected,account.id,{sulfurWtPct:.0008,cetane:53,densityKgM3:832});
resetLedger(projected);advanceTime(projected,86400);
window.fixture={ready:()=>view.setForecast(projected,1/360),horizon:k=>view.selectHorizon(k),g:g.id,inlet:inlet.id,oil:M.crude,p:p.id,q:q.id,open:()=>view.selectScope({groupId:g.id,nodeId:inlet.id})};
</script>"""


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def run(browser, url):
    page = browser.new_page(viewport={"width": 1060, "height": 800})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route(url, lambda route: route.fulfill(content_type="text/html; charset=utf-8", body=FIXTURE))
    page.goto(url)
    page.wait_for_function("window.fixture", timeout=25000)
    values = page.evaluate("({g:fixture.g,inlet:fixture.inlet,p:fixture.p,q:fixture.q,oil:String(fixture.oil)})")
    select = lambda key: page.locator(f"[data-ledger-{key}]")
    assert page.locator('[data-ledger-mode="forecast"]').get_attribute("aria-pressed") == "true"
    assert page.locator('.ledger-waiting').is_visible()
    page.evaluate("fixture.ready()")
    assert select("check").get_attribute("data-state") == "closed"
    assert select("materials").locator("tr[data-material]").count() > 0
    page.locator('[data-ledger-horizon="year"]').click()
    assert page.locator(".ledger-waiting").is_visible()
    page.locator('[data-ledger-mode="archive"]').click()
    for kind in ["year", "month", "week", "day"]:
        select("kind").select_option(kind)
        assert select("materials").locator("tr[data-material]").count() > 0
    select("period").select_option("14")
    select("level").select_option("installation")
    select("installation").select_option(values["g"])
    select("level").select_option("process")
    select("process").select_option(values["inlet"])
    select("direction").select_option("in")
    select("material").select_option(values["oil"])
    rows = select("lines").locator("tbody tr[data-line]")
    assert rows.count() == 2, rows.all_text_contents()
    observed = rows.evaluate_all("rs => rs.map(r=>[r.dataset.line,r.cells[2].textContent,r.cells[7].textContent])")
    assert {r[0] for r in observed} == {values["p"], values["q"]}, observed
    assert {r[2].replace('\xa0','').replace('\u202f','') for r in observed} == {"7000", "15500"}, observed
    assert any("Северный" in r[1] for r in observed) and any("Южный" in r[1] for r in observed)
    select("assay").select_option("tbp")
    assert "540" in select("lines").locator("thead").inner_text()
    assert "—" not in rows.first.locator("td").all_text_contents()[-6:]
    sender = rows.first.locator("[data-ledger-endpoint]").first
    source_id = sender.get_attribute("data-ledger-endpoint")
    sender.click()
    assert select("process").input_value() == source_id
    assert select("period").input_value() == "14"
    select("previous").click()
    assert "архива" in select("status").inner_text()
    assert not select("materials").is_visible()
    select("next").click()
    assert select("materials").locator("tr[data-material]").count() > 0
    page.evaluate("fixture.open()")
    assert select("process").input_value() == values["inlet"]
    assert select("period").input_value() == "15"
    page.locator(".spec-panel > summary").click()
    select("standard").select_option("bnd-70")
    assert select("sample").input_value() == "manual"
    penetration = page.locator('[data-test-value="penetration25"]')
    outcome = page.locator('[data-criterion="penetration25"]')
    penetration.fill("70")
    assert outcome.get_attribute("data-result") == "outside"
    select("standard").select_option("en-bitumen-70")
    assert outcome.get_attribute("data-result") == "within"
    select("standard").select_option("diesel-C")
    sulfur = page.locator('[data-test-value="sulfurMgKg"]')
    sulfur.fill("9,5")
    assert page.locator('[data-criterion="sulfurMgKg"]').get_attribute('data-result') == 'within'
    sulfur.fill("10.4")
    assert page.locator(".spec-panel p[data-result=outside]").count() == 1
    page.locator(".spec-prices > summary").click()
    assert select("benchmarks").locator('tbody a[href^="https://"]').count() == 9
    page.set_viewport_size({"width": 320, "height": 672})
    assert page.evaluate("document.documentElement.scrollWidth <= 320"), "Report overflows the narrow viewport"
    page.evaluate("fixture.horizon('day')")
    assert page.locator('[data-ledger-mode="forecast"]').get_attribute('aria-pressed') == 'true'
    assert select("level").input_value() == 'plant'
    assert not page.locator(".ledger-waiting").is_visible()
    assert select("sample").input_value() != "manual"
    assert page.locator('[data-criterion="sulfurMgKg"] td').nth(1).inner_text() == "8"
    assert page.locator(".spec-panel p[data-result=partial]").count() == 1
    assert page.locator('[data-test-value="sulfurMgKg"]').count() == 0
    assert not errors, errors
    page.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--browser", choices=["chromium", "webkit"], default="chromium")
    parser.add_argument("--executable")
    args = parser.parse_args()
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietServer, directory=ROOT))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as pw:
            with getattr(pw,args.browser).launch(executable_path=args.executable) as browser:
                run(browser, f"http://127.0.0.1:{server.server_port}/__ledger_fixture__")
                print(f"{args.browser} {browser.version} · report, two sources, scopes, 4 periods, history and 320 px passed")
    finally:
        server.shutdown()
        server.server_close()
