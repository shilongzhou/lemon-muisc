import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** 需要 better-sqlite3；纯前端/工具环境缺少依赖时自动跳过 */
let deps = null
try {
  await import('better-sqlite3')
  deps = {
    db: await import('../db.js'),
    cache: await import('./libraryCache.js'),
    io: await import('./ioBridge.js'),
    state: await import('./libraryIndexState.js'),
  }
} catch {
  deps = null
}

test('全量比对后 TTL 内复用缓存，force 时仍真比对', { skip: !deps }, async () => {
  const configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lemon-synccache-cfg-'))
  const musicDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lemon-synccache-lib-'))
  try {
    const { initDB, getDB } = deps.db
    const { syncLibraryIndexAsync, scanBatchAndCache, countCachedTracks } = deps.cache
    const { markLibrarySynced } = deps.state

    initDB(configDir)
    getDB()
      .prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)')
      .run('music.paths', JSON.stringify([musicDir]))

    fs.writeFileSync(path.join(musicDir, 'A - 第一首.mp3'), 'not-a-real-mp3')
    const first = await syncLibraryIndexAsync([musicDir])
    assert.equal(first.fromCache, false)
    assert.equal(first.pending.length, 1)
    await scanBatchAndCache(first.pending)
    assert.equal(countCachedTracks([musicDir]), 1)

    // 记录一次成功比对（时间戳），再新增一个文件
    markLibrarySynced()
    fs.writeFileSync(path.join(musicDir, 'B - 第二首.mp3'), 'not-a-real-mp3')

    // TTL 内未强制：直接复用索引，不发现新增文件、不 walk/stat
    const cached = await syncLibraryIndexAsync([musicDir])
    assert.equal(cached.fromCache, true)
    assert.equal(cached.pending.length, 0)
    assert.equal(cached.cachedCount, 1)

    // 强制：绕过缓存，真比对并能发现新文件
    const forced = await syncLibraryIndexAsync([musicDir], { force: true })
    assert.equal(forced.fromCache, false)
    assert.equal(forced.pending.length, 1)
    await scanBatchAndCache(forced.pending)
    assert.equal(countCachedTracks([musicDir]), 2)
  } finally {
    deps?.io?.shutdownIoWorker()
    try { deps?.db?.getDB()?.close() } catch {}
    fs.rmSync(configDir, { recursive: true, force: true })
    fs.rmSync(musicDir, { recursive: true, force: true })
  }
})
