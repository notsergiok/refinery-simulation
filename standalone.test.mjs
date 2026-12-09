import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { Script } from 'node:vm'
import { fileURLToPath } from 'node:url'

test('standalone starts with a classic script after the controls and needs no module loader', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'refinery-standalone-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const output = path.join(directory, 'index.html')
  execFileSync(process.execPath, [fileURLToPath(new URL('./scripts/standalone.mjs', import.meta.url)), output])
  const html = await readFile(output, 'utf8')
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
  assert.equal(scripts.length, 1)
  assert.equal(scripts[0][1].trim(), '')
  assert.ok(html.indexOf('id="plant"') < scripts[0].index)
  assert.doesNotThrow(() => new Script(scripts[0][2]))
})
