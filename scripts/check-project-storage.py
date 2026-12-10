"""Verify large histories commit atomically per site and survive a browser reload."""
import argparse
from pathlib import Path
from playwright.sync_api import sync_playwright

p=argparse.ArgumentParser(description=__doc__)
p.add_argument('--browser',choices=['webkit','chromium'],default='chromium')
p.add_argument('--executable')
args=p.parse_args()
source=(Path(__file__).resolve().parents[1]/'site-save-store.mjs').read_bytes()
with sync_playwright() as pw:
    browser=getattr(pw,args.browser).launch(executable_path=args.executable)
    page=browser.new_page()
    page.route('https://project-db.invalid/',lambda r:r.fulfill(body='<body>Storage QA</body>',content_type='text/html'))
    page.route('https://project-db.invalid/store.mjs',lambda r:r.fulfill(body=source,content_type='text/javascript'))
    page.goto('https://project-db.invalid/')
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
      if(old!==data.world.periodLedger.calendar.closed.day[0].packed)throw Error('Live archive mutated');
    }""")
    page.reload()
    result=page.evaluate("""async()=>{
      const {siteStore}=await import('/store.mjs');
      const api=siteStore(localStorage,indexedDB),s=await api.read('site-a'),b=await api.read('site-b');
      const db=await new Promise(ok=>{const r=indexedDB.open('fraktsiya-workspaces');r.onsuccess=()=>ok(r.result);});
      const count=()=>new Promise(ok=>{const r=db.transaction('history').objectStore('history').count();r.onsuccess=()=>ok(r.result);});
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
    print(args.browser,result,flush=True)
    browser.close()
