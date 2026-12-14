"""Verify the plant tour on a touch device, including camera anchors and narrow layouts."""
from argparse import ArgumentParser
from math import isfinite
from pathlib import Path
import runpy
from playwright.sync_api import expect, sync_playwright
from profile_login import sign_in

serve = runpy.run_path(str(Path(__file__).with_name('playtest-refinery-projects.py')))['serve_standalone']


def touch_input(page, canvas, chromium):
    # Chromium can inject actual multitouch contacts. WebKit automation only
    # supports individual taps, so replay the same TouchEvent lists there.
    session = page.context.new_cdp_session(page) if chromium else None
    fingers = {}

    def send(phase, *points):
        if session:
            session.send('Input.dispatchTouchEvent', {
                'type': 'touch'+phase,
                'touchPoints': [{'id': i, 'x': x, 'y': y} for i, x, y in points],
            })
            return
        changed = points or list(fingers.values())
        for i, x, y in changed:
            if phase in ('End', 'Cancel'):
                fingers.pop(i)
            else:
                fingers[i] = (i, x, y)
        canvas.evaluate("""(canvas,[phase,all,changed])=>{
          const contact=([identifier,clientX,clientY])=>({identifier,clientX,clientY,target:canvas});
          const event=new Event('touch'+phase.toLowerCase(),{bubbles:true,cancelable:true});
          Object.assign(event,{touches:all.map(contact),targetTouches:all.map(contact),changedTouches:changed.map(contact)});
          canvas.dispatchEvent(event);
        }""", [phase, list(map(list,fingers.values())),list(map(list,changed))])

    return send


def check(page, url, chromium):
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_default_timeout(60000)
    assert page.goto(url, timeout=90000).ok
    sign_in(page)
    loc, click = page.locator, page.click
    expect(loc('#map-run-state')).to_have_attribute('data-state', 'ready', timeout=180000)
    dialog, canvas = loc('#tour-dialog'), loc('#tour-canvas')
    destination = loc('#tour-destination')
    sizes = [(320, 480), (320, 568), (480, 320), (568, 320), (768, 1024), (1440, 900), (390, 844)]

    def settle():
        page.evaluate('()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))')

    def fit():
        click('#tour-fit')
        # Auto-framing interpolates between the two camera positions.
        page.wait_for_timeout(500)

    def reachable(ids):
        # Also check near the sides. The centre of an ellipsized menu button
        # can still be tappable while its right edge clips the adjacent control.
        issues = page.evaluate("""ids=>ids.filter(id=>{
          const el=document.getElementById(id);
          if(!el)return true;
          const r=el.getBoundingClientRect();
          if(!r.width||!r.height||r.left<-.5||r.right>innerWidth+.5||r.top<-.5||r.bottom>innerHeight+.5)return true;
          return [.15,.5,.85].some(t=>!el.contains(document.elementFromPoint(r.x+t*r.width,r.y+r.height/2)));
        })""", ids)
        assert not issues, (page.viewport_size, issues)

    expect(loc('.map-tools #open-tour')).to_have_text('3D')
    expect(loc('#pan-tool')).to_have_count(0)
    for width, height in sizes:
        page.set_viewport_size({'width': width, 'height': height})
        settle()
        reachable(['workspace-menu','select-tool','move-tool','open-tour','utility-toggle'])

    selected = loc('#installation-select').input_value()
    old_zoom = loc('#zoom-value').inner_text()
    old_sales = loc('#total-sales').inner_text()
    expect(dialog).to_be_hidden()
    loc('#open-tour').tap()
    expect(dialog).to_be_visible()
    canvas.wait_for()
    page.wait_for_function("()=>Number(document.querySelector('#tour-canvas').dataset.scale)>0")

    for width, height in sizes:
        page.set_viewport_size({'width': width, 'height': height})
        settle()
        reachable(['tour-close', 'tour-zoom-in', 'tour-zoom-out', 'tour-fit', 'tour-destination',
                   'tour-prev', 'tour-next', 'tour-utility', 'tour-labels'])
        assert dialog.evaluate('el=>el.scrollWidth<=el.clientWidth+1'), (width, height)
        assert canvas.evaluate("""el=>{
          const r=el.getBoundingClientRect();
          return r.width>0&&r.height>0&&document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===el;
        }"""), (width, height)

    def camera():
        settle()
        # Convert the stored centre and scale to a screen-space affine transform.
        result = canvas.evaluate("""el=>{
          const r=el.getBoundingClientRect(),s=Number(el.dataset.scale);
          return [s,r.x+r.width/2-s*el.dataset.cx,r.y+r.height/2-s*el.dataset.cy];
        }""")
        assert all(v is not None and isfinite(v) for v in result) and result[0] > 0, result
        return result

    def same(a, b):
        assert all(abs(x-y)<.02 for x,y in zip(a,b)), (a,b)

    def anchor(before, after, ratio, start, end):
        assert abs(after[0]/before[0]-ratio)<.01, (before, after, ratio)
        for p, q, x, y in zip(start, end, before[1:], after[1:]):
            assert abs((p-x)*ratio-(q-y))<1, ('drift', before, after, start, end)

    fit()
    base = camera()
    # A nonempty, illuminated canvas must actually have been composited.
    assert canvas.evaluate("""el=>{
      const probe=document.createElement('canvas');
      probe.width=128;probe.height=96;
      const c=probe.getContext('2d');
      c.drawImage(el,0,0,128,96);
      const data=c.getImageData(0,0,128,96).data;
      let lit=0;
      for(let i=0;i<data.length;i+=4)if(data[i+3]&&Math.max(data[i],data[i+1],data[i+2])>100)lit++;
      return lit>12;
    }"""), 'The fit view is blank'
    zoom = loc('#tour-zoom-value')
    expect(zoom).to_contain_text('%')
    click('#tour-zoom-in')
    assert camera()[0] > base[0]
    click('#tour-zoom-out')
    same(base, camera())
    touch = touch_input(page, canvas, chromium)
    b = canvas.bounding_box()
    x,y = round(b['x']+b['width']/2),round(b['y']+b['height']/2)
    page_scale = page.evaluate('window.visualViewport.scale')
    for lift in (1, 2):
        touch('Start', (1,x-60,y-20))
        touch('Move', (1,x-48,y))
        panned = camera()
        anchor(base,panned,1,(x-60,y-20),(x-48,y))
        touch('Start', (1,x-48,y), (2,x+48,y))
        touch('Move', (1,x-96,y), (2,x+96,y))
        spread = camera()
        anchor(panned,spread,2,(x,y),(x,y))
        a,b = (1,x-80,y+12),(2,x+64,y+12)
        touch('Move', a, b)
        pinched = camera()
        anchor(spread,pinched,.75,(x,y),(x-8,y+12))
        released,kept = (a,b) if lift == 1 else (b,a)
        touch('End', released)
        same(pinched,camera())
        i,u,v = kept
        touch('Move', (i,u-18,v+20))
        touch('End')
        anchor(pinched,camera(),1,(u,v),(u-18,v+20))
        fit()
        same(base,camera())

    page.mouse.move(x,y)
    page.mouse.down()
    page.mouse.move(x-40,y+24,steps=4)
    page.mouse.up()
    moved = camera()
    anchor(base,moved,1,(x,y),(x-40,y+24))
    canvas.dispatch_event('wheel',{'deltaY':-120,'clientX':x+55,'clientY':y-48,'cancelable':True})
    wheeled = camera()
    assert wheeled[0]>moved[0]
    anchor(moved,wheeled,wheeled[0]/moved[0],(x+55,y-48),(x+55,y-48))
    assert page.evaluate('window.visualViewport.scale') == page_scale

    groups = loc('#installation-select option').evaluate_all('opts=>opts.map(o=>o.value).filter(Boolean)')
    stops = destination.locator('option').evaluate_all('opts=>opts.map(o=>o.value).filter(Boolean)')
    assert len(groups)>2 and set(groups).issubset(stops), (groups,stops)
    target = stops[len(stops)//2]
    destination.select_option(target)
    page.wait_for_timeout(500)
    focused = camera()
    assert focused[0]>base[0]
    click('#tour-next')
    page.wait_for_timeout(500)
    expect(destination).not_to_have_value(target)
    assert camera()[1:]!=focused[1:]
    click('#tour-prev')
    page.wait_for_timeout(500)
    expect(destination).to_have_value(target)
    same(focused,camera())
    for selector in ('#tour-labels','#tour-utility'):
        button = loc(selector)
        state = button.get_attribute('aria-pressed')
        assert state in ('true','false')
        for expected in ('false' if state=='true' else 'true',state):
            button.tap()
            expect(button).to_have_attribute('aria-pressed',expected)
            same(focused,camera())

    click('#tour-close')
    expect(dialog).to_be_hidden()
    reachable(['workspace-menu','open-tour'])
    click('#open-tour')
    expect(dialog).to_be_visible()
    fit()
    same(base,camera())
    click('#tour-zoom-in')
    click('#tour-close')
    expect(dialog).to_be_hidden()
    expect(loc('#installation-select')).to_have_value(selected)
    expect(loc('#zoom-value')).to_have_text(old_zoom)
    expect(loc('#total-sales')).to_have_text(old_sales)
    # Pick a known common span on the starter plant and move along its
    # independent hydrogen lanes. The display transform includes mobile insets.
    page.set_viewport_size({'width':1440,'height':900})
    click('#open-tour')
    fit()
    def tap_point(u,v):
        scale,tx,ty=camera()
        page.touchscreen.tap(round(tx+u*scale),round(ty+v*scale))
        settle()
    tap_point(488,-536)
    lane=loc('#tour-lane')
    expect(lane).to_be_visible()
    first=loc('#tour-name').inner_text()
    lane.tap()
    expect(loc('#tour-name')).not_to_have_text(first)
    click('#tour-locate')
    expect(dialog).to_be_hidden()
    expect(loc('#aside-tag')).to_have_text('ЛИНИЯ')
    click('#open-tour')
    destination.select_option(groups[1])
    page.wait_for_timeout(500)
    tap_point(-1132,-655)
    expect(loc('#tour-name')).to_contain_text('Атмосферная колонна')
    click('#tour-locate')
    expect(loc('#aside-tag')).to_have_text('АППАРАТ')

    # Verify the actual rendered (including rotated) captions, using the
    # drawing transform to tap their screen centres even on HiDPI devices.
    click('#open-tour')
    canvas.evaluate("""el=>{
      const ctx=el.getContext('2d'),draw=ctx.fillText;
      el.captions=[];
      ctx.fillText=function(text,...args){
        const m=this.getTransform(),r=el.getBoundingClientRect();
        el.captions.push([text,r.x+m.e*r.width/el.width,r.y+m.f*r.height/el.height,m.b/m.a]);
        return draw.call(this,text,...args);
      };
    }""")
    destination.select_option(groups[1])
    page.wait_for_timeout(500)
    def tap_label(phrase,rotated):
        settle()
        captions=canvas.evaluate('e=>e.captions.splice(0)')
        matches=[(x,y) for text,x,y,slope in captions if phrase in text and (abs(slope)>.01)==rotated]
        assert matches,(phrase,captions)
        page.touchscreen.tap(*map(round,matches[0]))
        expect(loc('#tour-name')).to_contain_text(phrase)
    tap_label('Атмосферная колонна',False)
    click('#tour-dismiss')
    tap_label('Промывная вода',True)
    click('#tour-locate')
    expect(loc('#aside-tag')).to_have_text('ЛИНИЯ')
    assert not errors,errors


if __name__=='__main__':
    parser=ArgumentParser(description=__doc__)
    parser.add_argument('html',type=Path,nargs='?',default=Path('dist/index.html'))
    parser.add_argument('--browser',choices=['chromium','webkit'],default='chromium')
    parser.add_argument('--executable')
    args=parser.parse_args()
    with serve(args.html.read_bytes()) as url,sync_playwright() as pw:
        browser=getattr(pw,args.browser).launch(executable_path=args.executable)
        try:
            page=browser.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True)
            check(page,url,args.browser=='chromium')
            print(args.browser,'· 3D-тур, зум, жесты, выбор установок, слои и возврат на схему, 320–1440 px')
        finally:
            browser.close()
