// Bundle local ES modules, styles and HTML for offline play without a build dependency.
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const output = process.argv[2]
if (!output) throw new Error('Укажите путь к выходному HTML-файлу.')
const imports = {}
const key = name => 'refinery/' + name

async function collect(name) {
  if (Object.hasOwn(imports, key(name))) return
  imports[key(name)] = null
  const dependencies = []
  const source = await readFile(path.join(root, name), 'utf8')
  if (name.endsWith('.json')) {
    JSON.parse(source)
    imports[key(name)] = 'data:application/json;base64,' + Buffer.from(source).toString('base64')
    return
  }
  const rewritten = source.replace(/(\bfrom\s+|\bimport\s*)(['"])(\.\.?\/[^'"]+\.(?:mjs|json))\2/g,
    (match, prefix, quote, relative) => {
      const file = path.posix.normalize(path.posix.join(path.posix.dirname(name), relative))
      if (file.startsWith('../')) throw new Error('Импорт за пределами проекта: ' + relative)
      dependencies.push(file)
      return prefix + quote + key(file) + quote
    })
  for (const dep of dependencies) await collect(dep)
  imports[key(name)] = 'data:text/javascript;base64,' + Buffer.from(rewritten).toString('base64')
}

await collect('app.mjs')
const html = await readFile(path.join(root, 'index.html'), 'utf8')
const style = await readFile(path.join(root, 'style.css'), 'utf8')
const moduleTag = '<script type="module" src="app.mjs"></script>'
const styleTag = '<link rel="stylesheet" href="style.css">'
if (!html.includes(moduleTag) || !html.includes(styleTag)) throw new Error('Проверьте точки входа HTML.')
const result = html.replace(styleTag, () => '<style>' + style + '</style>')
  .replace(moduleTag, () => '<script type="importmap">' + JSON.stringify({imports}) +
    '</script><script type="module">import "refinery/app.mjs"</script>')
await writeFile(output, result)
