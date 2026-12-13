import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { calculateStudy, studyReport } from '../annual-study.mjs'
import { packHistory } from '../game-history-archive.mjs'
import { createWorld } from '../engine.mjs'
import { withSitePolicy } from '../site-policy-view.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const output = process.argv[2]
if (!output) throw new Error('Укажите путь к выходному HTML-файлу.')

// Compute the unchanged example once with the exact same study engine.
const initialJSON = JSON.stringify(withSitePolicy(createWorld()))
function demoStudy() {
  const states = new Map(), frames = []
  const example = JSON.parse(initialJSON)
  for (const batch of calculateStudy(example)) {
    for (const frame of batch.frames) {
      if (!states.has(frame.state)) states.set(frame.state, states.size)
      frames.push({ ...frame, state: states.get(frame.state) })
    }
  }
  return packHistory({
    states: Array.from(states.keys(), s => ({ ...s, values: Array.from(s.values) })),
    frames, world: studyReport(example),
  })
}

const studyWorker = await build({
  absWorkingDir: root, entryPoints: ['study-worker.mjs'], bundle: true,
  format: 'iife', minify: true, target: 'safari14', charset: 'utf8', write: false,
})

const worker = await build({
  absWorkingDir: root, entryPoints: ['scheme-layout-worker.mjs'], bundle: true,
  format: 'iife', minify: true, target: 'safari14', charset: 'utf8', write: false,
})

const styles = ['style.css','ledger.css','engineering.css','blend-planner.css','investment.css','prices.css','sankey.css','planning.css','source-review.css','site-policy.css']
const [html, css, bundle] = await Promise.all([
  readFile(path.join(root, 'index.html'), 'utf8'),
  Promise.all(styles.map(name => readFile(path.join(root, name), 'utf8'))),
  build({
    absWorkingDir: root,
    entryPoints: ['app.mjs'],
    bundle: true,
    format: 'iife', minify: true,
    platform: 'browser',
    target: 'safari14',
    // Prime the default plant's pipes once at build time. Browsers can open
    // directly on the same flowing plant, without simulating its startup.
    define: {
      __REFINERY_START_JSON__: JSON.stringify(initialJSON),
      __REFINERY_DEMO_STUDY__: JSON.stringify(JSON.stringify(demoStudy())),
      __REFINERY_STUDY_WORKER__: JSON.stringify(studyWorker.outputFiles[0].text),
      __REFINERY_LAYOUT_WORKER__: JSON.stringify(worker.outputFiles[0].text),
    },
    supported: { 'inline-script': true },
    charset: 'utf8',
    write: false,
  }),
])
const moduleTag = '<script type="module" src="app.mjs"></script>'
const styleTag = name => '<link rel="stylesheet" href="' + name + '">'
if (!html.includes(moduleTag) || !styles.every(name => html.includes(styleTag(name))) || !html.includes('</body>')) {
  throw new Error('Проверьте точки входа HTML.')
}

// The classic script needs the controls and canvas to exist before it runs.
let result = html.replace(moduleTag, '')
for (const [i,name] of styles.entries()) {
  result = result.replace(styleTag(name), () => '<style>' + css[i] + '</style>')
}
result = result.replace('</body>', () => '<script>' + bundle.outputFiles[0].text + '</script>\n</body>')
await mkdir(path.dirname(output), { recursive: true })
await writeFile(output, result)
