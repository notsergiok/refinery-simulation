"""Measure nonempty 2D-canvas paints in two standalone builds (Playwright for Python).

python3 scripts/bench-browser-frames.py BEFORE.html AFTER.html --browser chromium \
    --executable /usr/bin/chromium --dpr 2 --output /tmp/browser-frames.json
Repeat with --browser webkit and the matching Playwright browser, or use
--throttle 4 for Chromium's DevTools CPU slowdown. No app instrumentation is shipped.
"""
import argparse
import hashlib
import json
import math
import statistics
from pathlib import Path
import runpy
from playwright.sync_api import sync_playwright
from profile_login import sign_in

serve_standalone = runpy.run_path(str(Path(__file__).with_name("playtest-refinery-projects.py")))["serve_standalone"]

# On the first real paint by each monitored canvas in an animation frame, remove
# the per-instance wrappers. Remaining strokes then run at native speed.
# Dedupe all visible map layers using the browser's rAF timestamp, count the
# inspector independently, and record actual paint-call times for the intervals.
PROBE = """
(() => {
  const request = window.requestAnimationFrame.bind(window);
  const methods = ['clearRect','drawImage','fillRect','fill','stroke','putImageData','fillText','strokeText'];
  let recording = null;
  function restore(target) {
    for (const name of methods) delete target.ctx[name];
  }
  function arm(stamp) {
    const session = recording;
    if (!session) return;
    if (session.lastArmed === stamp) return;
    session.lastArmed = stamp;
    for (const target of session.targets) {
      if (target.armed) continue;
      target.armed = true;
      for (const name of methods) {
        target.ctx[name] = function() {
          const out = CanvasRenderingContext2D.prototype[name].apply(this,arguments);
          target.frames++;
          if (recording === session && session.stamp[target.role] !== session.lastArmed) {
            session.stamp[target.role] = session.lastArmed;
            session.events[target.role].push(performance.now());
          }
          restore(target);
          target.armed = false;
          return out;
        };
      }
    }
  }
  window.requestAnimationFrame = callback => request(stamp => {
    arm(stamp);
    return callback(stamp);
  });
  function tick(stamp) {
    if (!recording) return;
    arm(stamp);
    request(tick);
  }
  window.measurePaints = duration => {
    const plant = document.getElementById('plant');
    const specimen = document.getElementById('specimen');
    const canvases = [plant, ...plant.parentElement.querySelectorAll('.refinery-map-layer'), specimen]
      .filter((c,i,all) => c && all.indexOf(c)===i);
    const targets = canvases.filter(c => {
      const rect = c.getBoundingClientRect();
      return rect.width && rect.height && rect.right>0 && rect.left<innerWidth &&
        rect.bottom>0 && rect.top<innerHeight && getComputedStyle(c).visibility!=='hidden';
    }).map(canvas => ({ctx:canvas.getContext('2d'),role:canvas===specimen?'specimen':'map',
      name:canvas.dataset.layer || canvas.id || canvas.className, frames:0, width:canvas.width,height:canvas.height}));
    if (!targets.some(t=>t.role==='map') || !targets.some(t=>t.role==='specimen'))
      throw Error('Map and selected apparatus must both be on screen.');
    const start = performance.now();
    const clock = document.getElementById('clock');
    const initialClock = clock.textContent;
    recording = {lastArmed:null,events:{map:[],specimen:[]},stamp:{},targets};
    arm(-1);
    request(tick);
    return new Promise(resolve => setTimeout(() => {
      const {events} = recording;
      recording = null;
      targets.forEach(restore);
      for (const times of Object.values(events)) {
        for (let i=0;i<times.length;i++) times[i]-=start;
      }
      resolve({elapsed:performance.now()-start, events, initialClock, finalClock:clock.textContent,
        zoom:document.getElementById('zoom-value').textContent, dpr:window.devicePixelRatio,
        reactorStats:document.getElementById('object-stats').textContent,
        surfaces:targets.map(({role,name,width,height,frames,ctx})=>({role,name,width,height,frames,
          finalWidth:ctx.canvas.width,finalHeight:ctx.canvas.height}))});
    },duration));
  };
})();
"""


def describe(times, elapsed):
    intervals = sorted(b-a for a, b in zip(times, times[1:]))
    return {
        "painted_frames": len(times), "fps": round(len(times)*1000/elapsed, 2),
        "p95_ms": round(intervals[math.ceil(0.95 * len(intervals))-1], 2) if intervals else None,
    }


def exercise(browser, url, args):
    context = browser.new_context(viewport={"width": args.width, "height": args.height},
                                  device_scale_factor=args.dpr)
    try:
        page = context.new_page()
        page.add_init_script(PROBE)
        page_errors = []
        page.on("pageerror", lambda error: page_errors.append(str(error)))
        if args.throttle != 1:
            cdp = context.new_cdp_session(page)
            cdp.send("Emulation.setCPUThrottlingRate", {"rate": args.throttle})
        page.goto(url)
        if page.locator('#login-user').count():
            sign_in(page)
        replay = bool(page.locator('#year-day').count())
        if replay:
            page.locator('#map-run-state[data-state="ready"]').wait_for(timeout=120000)
            page.select_option('#time-duration', '300' if args.calendar else '180')
            page.click('#pause')
        selector = page.locator('#installation-select')
        option = selector.locator('option').filter(has_text='Комбинированная бензиновая').first
        group=option.get_attribute('value')
        selector.select_option(group)
        page.locator('#inspector button[data-object]').filter(has_text='Реактор гидроочистки нафты').first.click()
        page.locator('#specimen').scroll_into_view_if_needed()
        scenes = {}
        slow, fast = ("year-300s", "year-60s") if replay else ("day", "month")
        sequence = [f"{slow}/detail", f"{slow}/overview", f"{fast}/overview", f"{fast}/detail", "paused"] if args.calendar else ["detail", "overview", "paused"]
        for scene in sequence:
            if scene in ("overview", f"{slow}/overview"):
                page.locator("#fit").click()
            elif scene == "year-60s/overview":
                page.select_option('#time-duration', '60')
            elif scene == "month/overview":
                page.locator("#speed").click()
                page.locator("#time-period").select_option("month")
                page.locator("#time-duration").select_option("10")
                page.locator("#time-dialog button.action").click()
            elif scene == f"{fast}/detail":
                selector.select_option(group)
                page.locator('#inspector button[data-object]').filter(has_text='Реактор гидроочистки нафты').first.click()
                page.locator('#specimen').scroll_into_view_if_needed()
            elif scene == "paused":
                page.locator("#pause").click()
            page.wait_for_timeout(args.warmup_ms)
            result = page.evaluate("duration => window.measurePaints(duration)",
                                   args.pause_ms if scene == "paused" else args.sample_ms)
            events = result.pop('events')
            elapsed = result["elapsed"]
            result["paint"] = {name: describe(times, elapsed) for name, times in events.items()}
            result["second_half"] = {name: describe([t for t in times if t >= elapsed/2], elapsed/2)
                                     for name,times in events.items()}
            result["paint_times_ms"] = {name:[round(t, 2) for t in times] for name,times in events.items()}
            if scene != "paused":
                if args.sample_ms >= 2500 and result["initialClock"] == result["finalClock"]:
                    raise ValueError(f"{scene}: simulation clock did not advance")
                if not all(times for times in events.values()):
                    raise ValueError(f"{scene}: map or inspector did not paint")
            # The forecast animates flows independently of the paused year replay.
            if scene == "paused" and result["initialClock"] != result["finalClock"]:
                raise ValueError("Paused scene advanced its clock")
            if args.calendar and scene == "paused" and not replay and any(events.values()):
                raise ValueError("Paused scene drew another frame")
            scenes[scene] = result
        if page_errors:
            raise RuntimeError(page_errors)
        return scenes
    finally:
        context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("before", type=Path)
    parser.add_argument("after", type=Path, nargs="?", help="second build to compare against the first")
    parser.add_argument("--calendar", action="store_true", help="measure year/300 s and year/60 s (legacy day/60 s and month/10 s)")
    parser.add_argument("--browser", choices=["chromium", "webkit"], default="chromium")
    parser.add_argument("--executable")
    parser.add_argument("--dpr", type=float, default=2)
    parser.add_argument("--width", type=int, default=1180)
    parser.add_argument("--height", type=int, default=820)
    parser.add_argument("--throttle", type=float, default=1)
    parser.add_argument("--runs", type=int, default=3)
    parser.add_argument("--sample-ms", type=int, default=6000)
    parser.add_argument("--pause-ms", type=int, default=1800)
    parser.add_argument("--warmup-ms", type=int, default=1100)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if args.browser == "webkit" and args.throttle != 1:
        parser.error("CPU throttling is only supported by Chromium")
    if min(args.runs,args.sample_ms,args.pause_ms,args.width,args.height,args.dpr) <= 0:
        parser.error("runs, sample times and viewport dimensions must be positive")
    files = ({"before": args.before.read_bytes(), "after": args.after.read_bytes()} if args.after
             else {"current": args.before.read_bytes()})
    with sync_playwright() as pw:
        browser = getattr(pw,args.browser).launch(executable_path=args.executable)
        report = {"browser":args.browser, "version":browser.version, "width":args.width, "height":args.height,
                  "dpr":args.dpr, "cpu_throttle":args.throttle, "sample_ms":args.sample_ms, "pause_ms":args.pause_ms,
                  "warmup_ms":args.warmup_ms,
                  "sha256":{k:hashlib.sha256(v).hexdigest() for k,v in files.items()}, "samples":[]}
        for run in range(args.runs):
            order = list(files) if run % 2 == 0 else list(reversed(files))
            for name in order:
                with serve_standalone(files[name]) as url:
                    scenes = exercise(browser, url, args)
                report["samples"].append({"run":run+1,"build":name,"scenes":scenes})
                print(name,run+1,{k:v["paint"] for k,v in scenes.items()},flush=True)
        browser.close()
    report["median"] = {}
    for build in files:
        summary = {}
        runs = [r["scenes"] for r in report["samples"] if r["build"]==build]
        for scene in runs[0]:
            summary[scene] = {}
            for surface in ('map','specimen'):
                values = [run[scene]["paint"][surface] for run in runs]
                intervals = [v["p95_ms"] for v in values if v["p95_ms"] is not None]
                summary[scene][surface] = {"fps":statistics.median(v["fps"] for v in values),
                    "p95_ms":statistics.median(intervals) if intervals else None}
        report["median"][build] = summary
    args.output.write_text(json.dumps(report,indent=2,ensure_ascii=False)+'\n',encoding='utf-8')


if __name__ == "__main__":
    main()
