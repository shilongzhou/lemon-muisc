import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { initDB, getDB } from '../db.js'
import { createUser } from './auth.js'
import { buildSourcesExportPayload } from './backupExport.js'

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lemon-export-test-'))
const configDir = path.join(tmpRoot, 'config')
test.before(() => {
  initDB(configDir)

  const insert = getDB().prepare(`
    INSERT INTO user_apis (id, name, description, script, author, version, homepage, sources, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)
  insert.run(
    'src_one', '音源一', 'desc', '// script one', '作者一', '1.0.0', 'https://one.example', '{"kw":{"name":"酷我"}}', 1,
  )
  insert.run(
    'src_two', '音源二', '', '// script two', '', '2.0.0', '', 'not-json', 2,
  )
  insert.run(
    'src_empty', '空脚本音源', '', '   ', '', '', '', '{}', 3,
  )
})

test.after(() => {
  try {
    getDB()?.close?.()
  } catch {}
  fs.rmSync(tmpRoot, { recursive: true, force: true })
})

test('buildSourcesExportPayload 只导出有脚本的音源并解析 sources', () => {
  const { payload } = buildSourcesExportPayload()
  const sources = payload.data.sources
  assert.equal(sources.length, 2)
  assert.deepEqual(sources.map((s) => s.id), ['src_one', 'src_two'])

  const one = sources.find((s) => s.id === 'src_one')
  assert.equal(one.name, '音源一')
  assert.equal(one.description, 'desc')
  assert.equal(one.author, '作者一')
  assert.equal(one.version, '1.0.0')
  assert.equal(one.homepage, 'https://one.example')
  assert.equal(one.script, '// script one')
  assert.deepEqual(one.sources, { kw: { name: '酷我' } })

  // sources 字段不是合法 JSON 时降级为空对象，避免导出失败
  const two = sources.find((s) => s.id === 'src_two')
  assert.deepEqual(two.sources, {})
  assert.equal(two.script, '// script two')
})

test('buildSourcesExportPayload 文件名与备份标识正确', () => {
  const { filename, payload } = buildSourcesExportPayload()
  assert.match(filename, /^lemon-sources-\d{4}-\d{2}-\d{2}\.json$/)
  assert.equal(payload.app, 'lemon-music')
  assert.equal(payload.type, 'sources-backup')
  assert.equal(payload.version, 1)
  assert.ok(Array.isArray(payload.data.sources))
  assert.ok(payload.exportedAt)
})

test('导出结果 JSON 序列化后仍可被导入识别', () => {
  const sourcesExport = buildSourcesExportPayload().payload
  const roundTripSources = JSON.parse(JSON.stringify(sourcesExport))

  // backup/import 的 v1 分支读取 data.sources
  assert.ok(Array.isArray(roundTripSources.data.sources))
  assert.ok(roundTripSources.data.sources.length > 0)
  assert.equal(roundTripSources.data.sources[0].script, '// script one')
})
