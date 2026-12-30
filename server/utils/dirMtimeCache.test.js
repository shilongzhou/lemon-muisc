import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { listAudioFiles } from './audioScan.js'

function tmpRoot() {
  const p = fs.mkdtempSync(path.join(os.tmpdir(), 'dirmtime-'))
  fs.mkdirSync(path.join(p, '歌手A'), { recursive: true })
  fs.mkdirSync(path.join(p, '歌手B', '专辑1'), { recursive: true })
  fs.writeFileSync(path.join(p, '歌手A', 'a.flac'), 'x')
  fs.writeFileSync(path.join(p, '歌手B', '专辑1', 'b.mp3'), 'x')
  return p
}

function capture(root) {
  const dirs = {}
  fs.mkdirSync(root, { recursive: true })
  listAudioFiles(root, { onDir: (d, m) => { dirs[d] = m } })
  // listAudioFiles 不把 root 自身加入 onDir；补上
  dirs[root] = fs.statSync(root).mtimeMs
  return dirs
}

test('capture 通过 onDir 收集到目录 mtime', () => {
  const root = tmpRoot()
  try {
    const dirs = capture(root)
    assert.ok(Object.keys(dirs).length >= 3, '应收集到 root+2 个歌手目录+专辑目录')
    assert.ok(dirs[root] > 0)
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('目录未变化时 mtime 快照稳定', () => {
  const root = tmpRoot()
  try {
    const a = capture(root)
    const b = capture(root)
    for (const k of Object.keys(a)) assert.equal(Math.floor(a[k]), Math.floor(b[k]))
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('新增子目录后 mtime 快照出现差异', () => {
  const root = tmpRoot()
  try {
    const before = capture(root)
    // 确保父目录 mtime 更新（写入触发）
    fs.mkdirSync(path.join(root, '歌手C'))
    fs.writeFileSync(path.join(root, '歌手C', 'c.flac'), 'x')
    const after = capture(root)
    const added = Object.keys(after).filter((k) => !(k in before))
    assert.ok(added.some((k) => k.includes('歌手C')), '应检测到新增目录')
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})
