/**
 * 回归：交互式目录列表「假死病根」修复。
 *
 * 病根：旧 /tag/scan、/tag/list-dir 的 force 回退直接调主线程 listAudioFilesAsync
 * （内部同步 readdirSync 递归整棵子树），WebDAV/FUSE 慢挂载上一次 readdir 卡住
 * 就会阻塞 Node 唯一事件循环 → 全站 HTTP 假死。
 * 修复：真实枚举走 I/O worker；worker 不可用/超时用 library_index 兜底。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

let deps = null
try {
  await import('better-sqlite3')
  deps = {
    db: await import('../db.js'),
    cache: await import('./libraryCache.js'),
    io: await import('./ioBridge.js'),
    safe: await import('./safeDirScan.js'),
  }
} catch {
  deps = null
}

test('worker 可用时：safeListAudioFilesAsync 走真实枚举，返回磁盘文件', { skip: !deps }, async () => {
  const cfg = fs.mkdtempSync(path.join(os.tmpdir(), 'safe-scan-cfg-'))
  const music = fs.mkdtempSync(path.join(os.tmpdir(), 'safe-scan-lib-'))
  const nested = path.join(music, '歌手', '专辑')
  fs.mkdirSync(nested, { recursive: true })
  fs.writeFileSync(path.join(nested, '真实磁盘歌曲.flac'), 'x')
  deps.db.initDB(cfg)
  try {
    const res = await deps.safe.safeListAudioFilesAsync(music)
    assert.equal(res.fromDb, false, 'worker 正常时不应降级到 DB')
    assert.equal(res.timedOut, false)
    assert.ok(res.filePaths.some((p) => p.endsWith('真实磁盘歌曲.flac')), '递归枚举到子目录中的文件')
  } finally {
    deps.io.shutdownIoWorker()
    try { deps.db.getDB()?.close() } catch {}
    fs.rmSync(cfg, { recursive: true, force: true })
    fs.rmSync(music, { recursive: true, force: true })
  }
})

test('真实枚举走 worker 磁盘结果，不被 library_index 记录污染（病根路径已隔离到 worker）', { skip: !deps }, async () => {
  const cfg = fs.mkdtempSync(path.join(os.tmpdir(), 'safe-scan-fb-cfg-'))
  const music = fs.mkdtempSync(path.join(os.tmpdir(), 'safe-scan-fb-lib-'))
  deps.db.initDB(cfg)
  try {
    deps.cache.ensureLibraryCacheTable()
    const ghost = path.join(music, 'DB里残留但磁盘已删.mp3')
    deps.db.getDB().prepare(
      'INSERT INTO library_index (file_path, mtime, size, meta_json) VALUES (?, ?, ?, ?)',
    ).run(ghost, 1700000000000, 100, '{}')

    // 磁盘为空：worker 真 readdir 返回 []，证明没有走 DB 快路径（否则会返回那条幽灵记录）。
    // 这条路径过去在主线程同步递归 → 假死；现在在 worker 内完成，主线程零阻塞。
    const res = await deps.safe.safeListAudioFilesAsync(music)
    assert.equal(res.fromDb, false, 'worker 正常时不降级')
    assert.deepEqual(res.filePaths, [], '以磁盘真实结果为准，不被 DB 幽灵记录污染')
  } finally {
    deps.io.shutdownIoWorker()
    try { deps.db.getDB()?.close() } catch {}
    fs.rmSync(cfg, { recursive: true, force: true })
    fs.rmSync(music, { recursive: true, force: true })
  }
})

test('listAudioFilesDbFirst：DB 覆盖时零 readdir 直接返回库内路径（全量 DB 模式）', { skip: !deps }, async () => {
  const cfg = fs.mkdtempSync(path.join(os.tmpdir(), 'dbfirst-cfg-'))
  const music = fs.mkdtempSync(path.join(os.tmpdir(), 'dbfirst-lib-'))
  deps.db.initDB(cfg)
  try {
    deps.cache.ensureLibraryCacheTable()
    const song = path.join(music, '库内歌曲.mp3')
    deps.db.getDB().prepare(
      'INSERT INTO library_index (file_path, mtime, size, meta_json) VALUES (?, ?, ?, ?)',
    ).run(song, 1700000000000, 100, '{}')

    // 磁盘上不放任何文件：若走 worker 真 readdir 会返回 []，
    // 只有走 DB 快路径才能拿 song → 证明 covered 时零 readdir。
    const res = await deps.safe.listAudioFilesDbFirst(music)
    assert.equal(res.fromDb, true, 'DB 覆盖应标记 fromDb')
    assert.equal(res.timedOut, false)
    assert.ok(res.filePaths.includes(song), '返回库内路径，未触发磁盘枚举')
  } finally {
    deps.io.shutdownIoWorker()
    try { deps.db.getDB()?.close() } catch {}
    fs.rmSync(cfg, { recursive: true, force: true })
    fs.rmSync(music, { recursive: true, force: true })
  }
})

test('listAudioFilesDbFirst：force 时绕过 DB 走磁盘真实结果', { skip: !deps }, async () => {
  const cfg = fs.mkdtempSync(path.join(os.tmpdir(), 'dbfirst-f-cfg-'))
  const music = fs.mkdtempSync(path.join(os.tmpdir(), 'dbfirst-f-lib-'))
  fs.writeFileSync(path.join(music, '磁盘真实.flac'), 'x')
  deps.db.initDB(cfg)
  try {
    deps.cache.ensureLibraryCacheTable()
    const ghost = path.join(music, 'DB幽灵但磁盘不存在.mp3')
    deps.db.getDB().prepare(
      'INSERT INTO library_index (file_path, mtime, size, meta_json) VALUES (?, ?, ?, ?)',
    ).run(ghost, 1700000000000, 100, '{}')

    const res = await deps.safe.listAudioFilesDbFirst(music, { force: true })
    assert.equal(res.fromDb, false, 'force 应走磁盘，不降级')
    assert.ok(res.filePaths.some((p) => p.endsWith('磁盘真实.flac')))
    assert.ok(!res.filePaths.includes(ghost), 'force 不被 DB 幽灵记录污染')
  } finally {
    deps.io.shutdownIoWorker()
    try { deps.db.getDB()?.close() } catch {}
    fs.rmSync(cfg, { recursive: true, force: true })
    fs.rmSync(music, { recursive: true, force: true })
  }
})

test('safeListDirEntriesAsync 单层返回子目录与音频，结构与旧接口一致', { skip: !deps }, async () => {
  const cfg = fs.mkdtempSync(path.join(os.tmpdir(), 'safe-dir-cfg-'))
  const music = fs.mkdtempSync(path.join(os.tmpdir(), 'safe-dir-lib-'))
  fs.mkdirSync(path.join(music, '子目录'))
  fs.writeFileSync(path.join(music, '根目录歌曲.mp3'), 'x')
  deps.db.initDB(cfg)
  try {
    const res = await deps.safe.safeListDirEntriesAsync(music)
    assert.ok(res.dirs.some((d) => d.name === '子目录'))
    assert.ok(res.audioFiles.some((p) => p.endsWith('根目录歌曲.mp3')))
    assert.equal(res.error, '')
  } finally {
    deps.io.shutdownIoWorker()
    try { deps.db.getDB()?.close() } catch {}
    fs.rmSync(cfg, { recursive: true, force: true })
    fs.rmSync(music, { recursive: true, force: true })
  }
})
