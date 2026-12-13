"""Check Sankey gestures, camera anchors, and tap vs drag on a phone-sized display."""
from argparse import ArgumentParser
from pathlib import Path
import runpy
from playwright.sync_api import expect, sync_playwright
from profile_login import sign_in

serve = runpy.run_path(str(Path(__file__).with_name('playtest-refinery-projects.py')))['serve_standalone']


def check(page, url, chromium):
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(url)
    sign_in(page)
    page.click('#sankey-tab')
    svg = page.locator('.sk-svg')
    svg.wait_for(timeout=180000)
    page.click('[data-sk-zoom="0"]')
    card = page.locator('.sk-card')

    def camera():
        return svg.evaluate("""async svg=>{
            await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
            const {a,e,f}=svg.getScreenCTM();
            return [a,e,f];
        }""")

    def same(a,b):
        assert all(abs(i-j)<.02 for i,j in zip(a,b)), (a,b)

    def anchor(before,after,scale,p,q):
        assert abs(after[0]/before[0]-scale)<.01, (before,after,scale)
        for start,end,x,y in zip(p,q,before[1:],after[1:]):
            assert abs((start-x)*scale-(end-y))<1, ('anchor drift', before, after, p, q)

    # Chromium injects real contacts. WebKit automation can tap, but cannot
    # inject two simultaneous fingers. Use its native touch event path there.
    cdp = page.context.new_cdp_session(page) if chromium else None
    fingers = {}

    def touch(phase, *points):
        if cdp:
            cdp.send('Input.dispatchTouchEvent', {
                'type':'touch'+phase, 'touchPoints':[
                    {'id':i, 'x':x, 'y':y} for i,x,y in points
                ]})
            return
        changed = points or list(fingers.values())
        for i,x,y in changed:
            if phase in ['End','Cancel']:
                fingers.pop(i)
            else:
                fingers[i] = (i,x,y)
        svg.evaluate("""(svg,[phase,all,changed])=>{
          const contacts=([identifier,clientX,clientY])=>({identifier,clientX,clientY,target:svg});
          const event=new Event('touch'+phase.toLowerCase(),{bubbles:true,cancelable:true});
          Object.assign(event,{touches:all.map(contacts),targetTouches:all.map(contacts),changedTouches:changed.map(contacts)});
          svg.dispatchEvent(event);
        }""", [phase, list(map(list,fingers.values())),list(map(list,changed))])

    base = camera()
    box = svg.bounding_box()
    cx,cy = (round(box['x']+box['width']/2),round(box['y']+box['height']/2))
    for lift in [1,2]:
        touch('Start',(1,cx-60,cy-20))
        touch('Move',(1,cx-48,cy))
        panned = camera()
        anchor(base,panned,1,(cx-60,cy-20),(cx-48,cy))
        touch('Start',(1,cx-48,cy),(2,cx+48,cy))
        touch('Move',(1,cx-96,cy),(2,cx+96,cy))
        spread = camera()
        anchor(panned,spread,2,(cx,cy),(cx,cy))
        a,b = (1,cx-80,cy+12),(2,cx+64,cy+12)
        touch('Move',a,b)
        smaller = camera()
        anchor(spread,smaller,.75,(cx,cy),(cx-8,cy+12))
        lifted,kept = (a,b) if lift==1 else (b,a)
        touch('End',lifted)
        same(smaller,camera())
        i,x,y = kept
        touch('Move',(i,x-18,y+20))
        anchor(smaller,camera(),1,(x,y),(x-18,y+20))
        touch('End')
        expect(card).to_be_hidden()
        page.click('[data-sk-zoom="0"]')
        same(base,camera())
    node = page.locator('.sk-node').filter(has_text='Резервуары ДТ')
    b = node.bounding_box()
    x,y = round(b['x']+b['width']/2),round(b['y']+b['height']/2)
    touch('Start',(1,x,y))
    touch('Move',(1,x-24,y+19))
    touch('End')
    expect(card).to_be_hidden()
    page.touchscreen.tap(x-24,y+19)
    expect(card).to_contain_text('РВС-А')
    page.click('[data-sk-close]')
    page.click('[data-sk-zoom="0"]')
    same(base,camera())

    page.mouse.move(x,y)
    page.mouse.down()
    page.mouse.move(x-43,y+24,steps=4)
    page.mouse.up()
    moved = camera()
    anchor(base,moved,1,(x,y),(x-43,y+24))
    expect(card).to_be_hidden()
    svg.dispatch_event('wheel',{'deltaY':-120,'clientX':cx+55,'clientY':cy,'cancelable':True})
    anchor(moved,camera(),1.34986,(cx+55,cy),(cx+55,cy))
    assert page.evaluate('window.visualViewport.scale')==1
    viewport = page.locator('.sk-scroll')
    viewport.focus()
    page.keyboard.press('0')
    same(base,camera())
    page.keyboard.press('ArrowRight')
    anchor(base,camera(),1,(cx,cy),(cx-56,cy))
    assert not errors,errors


if __name__=='__main__':
    parser=ArgumentParser(description=__doc__)
    parser.add_argument('html',type=Path)
    parser.add_argument('--browser',choices=['chromium','webkit'],default='chromium')
    parser.add_argument('--executable')
    args=parser.parse_args()
    with serve(args.html.read_bytes()) as url,sync_playwright() as pw:
        browser=getattr(pw,args.browser).launch(executable_path=args.executable)
        try:
            page=browser.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True)
            check(page,url,args.browser=='chromium')
            print(args.browser,'· Pan, zoom, two-finger transitions, taps, drag and keyboard OK')
        finally:
            browser.close()
