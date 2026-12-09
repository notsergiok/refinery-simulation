import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { createWorld } from '../engine.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const output = process.argv[2]
if (!output) throw new Error('Укажите путь к выходному HTML-файлу.')

const worker = await build({
  absWorkingDir: root, entryPoints: ['scheme-layout-worker.mjs'], bundle: true,
  format: 'iife', target: 'safari14', charset: 'utf8', write: false,
})

const [html, css, bundle] = await Promise.all([
  readFile(path.join(root, 'index.html'), 'utf8'),
  readFile(path.join(root, 'style.css'), 'utf8'),
  build({
    absWorkingDir: root,
    entryPoints: ['app.mjs'],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'safari14',
    // Prime the default plant's pipes once at build time. Browsers can open
    // directly on the same flowing plant, without simulating its startup.
    define: {
      __REFINERY_START_JSON__: JSON.stringify(JSON.stringify(createWorld())),
      __REFINERY_LAYOUT_WORKER__: JSON.stringify(worker.outputFiles[0].text),
    },
    supported: { 'inline-script': true },
    charset: 'utf8',
    write: false,
  }),
])
const moduleTag = '<script type="module" src="app.mjs"></script>'
const styleTag = '<link rel="stylesheet" href="style.css">'
if (!html.includes(moduleTag) || !html.includes(styleTag) || !html.includes('</body>')) {
  throw new Error('Проверьте точки входа HTML.')
}

// The classic script needs the controls and canvas to exist before it runs.
const result = html.replace(moduleTag, '')
  .replace(styleTag, () => '<style>' + css + '</style>')
  .replace('</body>', () => '<script>' + bundle.outputFiles[0].text + '</script>\n</body>')
await mkdir(path.dirname(output), { recursive: true })
await writeFile(output, result)
