"""Verify archive commits and explicit import of pre-profile browser projects."""
import argparse
from pathlib import Path
from runpy import run_path

from playwright.sync_api import expect, sync_playwright
from browser_saves import read_browser_save
from profile_login import sign_in

ROOT = Path(__file__).resolve().parents[1]
serve_standalone = run_path(str(ROOT/'scripts/playtest-refinery-projects.py'))['serve_standalone']
DEMO_KEY = 'fraktsiya.world.urals-dual-avt-5mt-v1'


def check_archive(page):
    page.evaluate("""async()=>{
      const {siteStore}=await import('/store.mjs');
      const api=siteStore(localStorage,indexedDB);
      const data={world:{time:0,periodLedger:{calendar:{
        snapshots:{0:{json:'x'.repeat(1400000)}},closed:{day:[{index:0,start:0,end:86400,packed:{json:'first'}}],
        week:[],month:[],year:[]},open:{}}}}};
      await api.write('site-a',data);
      const old=data.world.periodLedger.calendar.closed.day[0].packed;
      data.world.time=86400;const first=api.write('site-a',data);
      data.world.periodLedger.calendar.closed.day.push({index:1,start:86400,end:172800,packed:{json:'second'}});
      data.world.time=172800;const second=api.write('site-a',data);
      await Promise.all([first,second]);
      await api.write('site-b',{world:{time:7}});
      await api.write('site-large',{iv:'iv',data:'a'.repeat(1400000)});
      if(localStorage.getItem('site-large')!=='@fraktsiya.site.v1')throw Error('Large ciphertext in localStorage');
      const blocked=siteStore(localStorage,{open(){throw Error('Blocked')}});
      await blocked.write('site-fallback',{iv:'iv',data:'b'.repeat(1400000)});
      if((await blocked.read('site-fallback')).data.length!==1400000)throw Error('Missing fallback');
      await blocked.remove('site-fallback');
      if(old!==data.world.periodLedger.calendar.closed.day[0].packed)throw Error('Live archive mutated');
    }""")
    page.reload()
    result=page.evaluate("""async()=>{
      const {siteStore}=await import('/store.mjs');
      const api=siteStore(localStorage,indexedDB),s=await api.read('site-a'),b=await api.read('site-b');
      const db=await new Promise(ok=>{const r=indexedDB.open('fraktsiya-workspaces');r.onsuccess=()=>ok(r.result);});
      const count=()=>new Promise(ok=>{const r=db.transaction('history').objectStore('history').count();r.onsuccess=()=>ok(r.result);});
      if((await api.read('site-large')).data.length!==1400000)throw Error('Lost large ciphertext');
      await api.remove('site-large');
      if(await api.read('site-large'))throw Error('Stale site after deletion');
      const blocksBefore=await count();
      await api.write('site-a',s);
      const blocksAfter=await count();
      const deleted=api.remove('site-a');await deleted;
      const remaining=await count();db.close();
      const c=s.world.periodLedger.calendar;
      if(c.closed.day[0].packed.json!=='first'||c.closed.day[1].packed.json!=='second'||c.snapshots[0].json.length!==1400000||
        s.world.time!==172800||b.world.time!==7||blocksAfter!==blocksBefore||blocksBefore!==3||remaining!==0||
        (await api.read('site-a'))!==null||(await api.read('site-b')).world.time!==7)throw Error('Corrupt persisted archive');
      return {blocksBefore,blocksAfter,remaining};
    }""")
    print('Archive', result, flush=True)


def check_import(page):
    # Capture a valid refinery so the fixture tracks changes to the save schema.
    sign_in(page, 'test1')
    page.click('#account')
    expect(page.locator('#import-legacy')).to_be_hidden()
    page.click('#save-now')
    expect(page.locator('#profile-status')).to_contain_text('Сохранено')
    base = read_browser_save(page, DEMO_KEY)
    assert base['world']['groups']
    page.click('#logout')
    page.locator('#login-user').wait_for(state='visible')

    # One ordinary project, one with an IndexedDB archive and two damaged records.
    # The archive exceeds localStorage even after encryption, exercising both stores.
    page.evaluate("""async base=>{
      const {siteStore}=await import('/store.mjs');
      const api=siteStore(localStorage,indexedDB);
      const rows=['old','malformed','archive','broken'].map(name=>({
        id:'site-'+name,scenario:'site-'+name,template:'demo',label:'Архив '+name
      }));
      localStorage.setItem('fraktsiya.workspace.directory',JSON.stringify(rows));
      for(const row of rows){
        const key='fraktsiya.world.'+row.scenario;
        if(row.id==='site-malformed'){ localStorage.setItem(key,'{'); continue; }
        base.scenario=row.scenario;
        if(row.id==='site-archive'){
          const calendar=base.world.periodLedger.calendar;
          calendar.snapshots[99999]={json:JSON.stringify({sample:'x'.repeat(4200000)})};
        }
        await api.write(key,row.id==='site-broken'?{world:null}:base);
      }
      if(localStorage.getItem('fraktsiya.world.site-archive')!=='@fraktsiya.site.v1')throw Error('No archive');
    }""", base)
    page.reload()
    sign_in(page, 'test1')
    page.click('#workspace-menu')
    expect(page.locator('#site-list')).not_to_contain_text('Архив')
    page.click('#workspace-dialog button[value="cancel"]')
    page.click('#account')
    page.click('#import-legacy')
    expect(page.locator('#profile-status')).to_contain_text('Проектов скопировано · 2', timeout=30000)
    expect(page.locator('#profile-status')).to_contain_text('Не удалось прочитать 2')
    expect(page.locator('#import-legacy')).to_be_hidden()
    page.reload()
    page.locator('#account').wait_for(state='visible')
    page.click('#workspace-menu')
    choices = page.locator('#site-list .site-choice')
    expect(choices).to_have_count(4)
    for name in ('old','archive'):
        label = 'Архив '+name
        site_id = choices.filter(has_text=label).get_attribute('value')
        assert site_id.startswith('site-') and site_id!='site-'+name
        key = 'fraktsiya.world.'+site_id
        storage = page.evaluate("""key=>{
          const raw=localStorage.getItem('fraktsiya.user.test1.'+key);
          if(raw==='@fraktsiya.site.v1')return 'archive';
          const data=JSON.parse(raw);
          return data.iv && data.data && !data.world ? 'encrypted' : 'invalid';
        }""", key)
        assert storage == ('archive' if name=='archive' else 'encrypted'), storage
        original = read_browser_save(page, 'fraktsiya.world.site-'+name, legacy=True)
        copy = read_browser_save(page, key)
        assert original['scenario']=='site-'+name and copy['scenario']==site_id
        assert copy['world']==original['world']
    page.click('#open-'+site_id)
    expect(page.locator('#workspace-menu')).to_contain_text(label, timeout=30000)
    assert 'АВТ' in page.text_content('#installation-select')
    page.click('#account')
    page.click('#logout')
    page.locator('#login-user').wait_for(state='visible')
    sign_in(page, 'tes2')
    page.click('#account')
    expect(page.locator('#import-legacy')).to_be_hidden()
    page.click('#profile-close')
    page.click('#workspace-menu')
    expect(page.locator('#site-list')).not_to_contain_text('Архив')
    assert read_browser_save(page, key) is None
    print('Verified explicit profile import, encrypted copies, original archives and isolation', flush=True)


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--html', type=Path, default=ROOT/'dist/index.html')
    p.add_argument('--browser', choices=['webkit','chromium'], default='chromium')
    p.add_argument('--executable')
    args = p.parse_args()
    source = (ROOT/'site-save-store.mjs').read_bytes()
    with serve_standalone(args.html.read_bytes()) as url, sync_playwright() as pw:
        browser = getattr(pw,args.browser).launch(executable_path=args.executable)
        try:
            page = browser.new_page()
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.route(url+'store.mjs', lambda r: r.fulfill(body=source, content_type='text/javascript'))
            page.goto(url)
            check_archive(page)
            check_import(page)
            assert not errors, errors
        finally:
            browser.close()
