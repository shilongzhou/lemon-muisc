/**
 * 回归：文件管理列表提速（方案B）——mtime/元数据从 library_index 批量取，
 * 库内文件零磁盘 stat；库外文件不在批量结果中（由调用方 stat 兜底）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { initDB, getDB } from '../db.js'
import { ensureLibraryCacheTable, getCacheMetaBatch, enrichFilesFromDbMeta, listDirFromDb, listAudioFilesFromDb } from './libraryCache.js'
import { probeDirAsync } from './audioScan.js'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fm-fast-list-'))
initDB(tmp)
ensureLibraryCacheTable()

const A = path.join(tmp, 'A', '歌手一 - 歌曲一.flac')
const B = path.join(tmp, 'B', '歌手二 - 歌曲二.mp3')
const MISSING = path.join(tmp, 'C', '库外新歌.flac')

// 插入两条库内记录：一条完整元数据 + 封面标记，一条仅基础字段
getDB().prepare(`
  INSERT INTO library_index (file_path, mtime, size, meta_json, has_picture, has_lyrics, track_id)
  VALUES (?, ?, ?, ?, ?, ?, ?)
`).run(A, 1700000000123, 12345678, JSON.stringify({
  title: '歌曲一', artist: '歌手一', album: '专辑一', duration: 245.5, format: 'flac', year: '2024',
}), 1, 1, 'track-a')
getDB().prepare(`
  INSERT INTO library_index (file_path, mtime, size, meta_json, track_id)
  VALUES (?, ?, ?, ?, ?)
`).run(B, 1700000000456, 9876543, JSON.stringify({ title: '歌曲二', artist: '歌手二' }), 'track-b')

test('批量查库返回库内文件的 mtime/size/元数据', () => {
  const map = getCacheMetaBatch([A, B, MISSING])
  assert.equal(map.size, 2, '只返回库内 2 条，库外文件不混入')
  const a = map.get(A)
  assert.equal(a.mtime, 1700000000123)
  assert.equal(a.size, 12345678)
  assert.equal(a.title, '歌曲一')
  assert.equal(a.artist, '歌手一')
  assert.equal(a.hasPicture, true)
  const b = map.get(B)
  assert.equal(b.mtime, 1700000000456)
  assert.equal(b.title, '歌曲二')
  assert.equal(map.has(MISSING), false, '库外新歌不在批量结果中')
})

test('带 ./ 的相对写法也能命中同一条库记录', () => {
  const rel = './' + path.relative(process.cwd(), A)
  const map = getCacheMetaBatch([rel])
  assert.equal(map.size, 1)
  assert.equal(map.get(rel).title, '歌曲一')
})

test('enrichFilesFromDbMeta 用库数据补 mtime/元数据，全程零 stat', () => {
  // mock statSync：一旦被调用即抛错，证明富化链路不碰磁盘
  const realStat = fs.statSync
  let statCalls = 0
  fs.statSync = () => { statCalls++; throw new Error('不应调用 statSync') }
  try {
    const map = getCacheMetaBatch([A, B, MISSING])
    const stubs = [A, MISSING].map((fp) => ({
      filePath: fp,
      fileName: path.basename(fp),
      mtime: 0,
      title: '',
      artist: '',
    }))
    const enriched = enrichFilesFromDbMeta(stubs, map)
    assert.equal(statCalls, 0, '批量查库+富化过程中 statSync 调用次数必须为 0')
    assert.equal(enriched[0].mtime, 1700000000123, '库内文件 mtime 由库补齐')
    assert.equal(enriched[0].title, '歌曲一', '库内文件元数据由库补齐')
    assert.equal(enriched[0].hasPicture, true)
    assert.equal(enriched[1].mtime, 0, '库外文件保持原样（由调用方 stat 兜底）')
    assert.equal(enriched[1].title, '')
  } finally {
    fs.statSync = realStat
  }
})

// === 方案A：DB 目录列举 ===
const ROOT = path.join(tmp, 'music')
const A1 = path.join(ROOT, 'A', '歌手一', '歌曲1.flac')
const A2 = path.join(ROOT, 'A', '歌手一', '歌曲2.flac')
const B1 = path.join(ROOT, 'A', '歌手二', '歌曲3.mp3')
const ROOTFILE = path.join(ROOT, '根目录歌曲.flac')
const SPECIAL = path.join(ROOT, 'C_特殊%目录', '歌手_四', '歌曲4.flac')
for (const fp of [A1, A2, B1, ROOTFILE, SPECIAL]) {
  getDB().prepare('INSERT OR IGNORE INTO library_index (file_path, mtime, size, meta_json) VALUES (?, ?, ?, ?)')
    .run(fp, 1700000000000, 1000, '{}')
}

test('listDirFromDb 单层推导子目录与当前层文件', () => {
  const res = listDirFromDb(path.join(ROOT, 'A'))
  assert.equal(res.covered, true)
  assert.equal(res.audioFiles.length, 0, 'A 层没有直属文件')
  const dirNames = res.dirs.map((d) => d.name).sort()
  assert.deepEqual(dirNames, ['歌手一', '歌手二'])
  assert.equal(res.dirs.find((d) => d.name === '歌手一').path, path.join(ROOT, 'A', '歌手一'))
})

test('listDirFromDb 根目录层：子目录 + 直属文件都返回', () => {
  const res = listDirFromDb(ROOT)
  assert.equal(res.covered, true)
  assert.equal(res.audioFiles.length, 1)
  assert.equal(res.audioFiles[0], ROOTFILE)
  const dirNames = res.dirs.map((d) => d.name).sort()
  assert.equal(dirNames.includes('A'), true)
  assert.equal(dirNames.includes('C_特殊%目录'), true, '含 % 的路径不应被 LIKE 通配符误处理')
})

test('listDirFromDb 库里无记录时 covered=false（回退真实扫描）', () => {
  const res = listDirFromDb(path.join(tmp, '不存在的目录'))
  assert.equal(res.covered, false)
  assert.equal(res.dirs.length, 0)
  assert.equal(res.audioFiles.length, 0)
})

test('listAudioFilesFromDb 递归返回全部子目录文件', () => {
  const res = listAudioFilesFromDb(path.join(ROOT, 'A'))
  assert.equal(res.covered, true)
  assert.equal(res.filePaths.length, 3, '歌手一/二下共 3 首')
  assert.equal(res.filePaths.includes(A1), true)
  assert.equal(res.filePaths.includes(B1), true)
})

test('listAudioFilesFromDb 特殊字符路径前缀也能精确命中', () => {
  const res = listAudioFilesFromDb(path.join(ROOT, 'C_特殊%目录'))
  assert.equal(res.covered, true)
  assert.equal(res.filePaths.length, 1)
  assert.equal(res.filePaths[0], SPECIAL)
})

// === probeDirAsync countAudio 开关：跳过第二次完整 readdir ===
const PROBE_DIR = path.join(tmp, 'probe')
fs.mkdirSync(path.join(PROBE_DIR, '子目录'), { recursive: true })
fs.writeFileSync(path.join(PROBE_DIR, '一首歌.flac'), 'x')

test('probeDirAsync countAudio=false 时 audioCount=0 但可读性/entryCount 正常', async () => {
  const full = await probeDirAsync(PROBE_DIR)
  const lite = await probeDirAsync(PROBE_DIR, { countAudio: false })
  assert.equal(full.readable, true)
  assert.equal(lite.readable, true, '跳过 audioCount 不影响可读性判断')
  assert.equal(lite.entryCount, full.entryCount, 'entryCount 一致')
  assert.ok(full.audioCount >= 1, '完整模式统计到音频')
  assert.equal(lite.audioCount, 0, '轻量模式不统计音频（跳过第二次 readdir）')
})

test.after(() => {
  try { fs.rmSync(tmp, { recursive: true, force: true }) } catch {}
})
