/**
 * 回归测试：WebDAV「新增文件但父目录 mtime 未刷新」时，
 *   - 非 force 扫描会误信目录 mtime 快照，漏掉新文件；
 *   - force 扫描（后台 watch 指纹发现变化后走的路）必须绕过快照、发现新文件。
 *
 * 对应用户故障：网盘曲目没扫进曲库 → 歌单「同步本地」匹配不到网盘歌。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

let deps = null
try {
  await import('better-sqlite3')
  deps = {
    db: await import('../db.js'),
    cache: await import('./libraryCache.js'),
    io: await import('./ioBridge.js'),
    state: await import('./libraryIndexState.js'),
    snap: await import('./dirMtimeCache.js'),
  }
} catch {
  deps = null
}

/** 把目录 mtime 强制改回给定时间，模拟 WebDAV 挂载「远端加文件但本地目录 mtime 不变」 */
function pinDirMtime(dir, ms) {
  fs.utimesSync(dir, ms / 1000, ms / 1000)
}

test('目录 mtime 未变时：非 force 复用旧快照漏扫，force 绕过快照发现新歌', { skip: !deps }, async () => {
  const configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lemon-force-snap-cfg-'))
  const musicDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lemon-force-snap-lib-'))
  try {
    const { initDB, getDB } = deps.db
    const { syncLibraryIndexAsync, scanBatchAndCache, countCachedTracks } = deps.cache
    const { markLibrarySynced } = deps.state

    initDB(configDir)
    getDB()
      .prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)')
      .run('music.paths', JSON.stringify([musicDir]))

    // 第一首 + 全量扫描，落快照
    fs.writeFileSync(path.join(musicDir, 'A - 第一首.mp3'), 'x')
    const first = await syncLibraryIndexAsync([musicDir], { force: true })
    assert.equal(first.pending.length, 1)
    await scanBatchAndCache(first.pending)
    assert.equal(countCachedTracks([musicDir]), 1)

    // 记录初始目录 mtime，清 TTL 短路时间戳（让非 force 也走到 buildDiskIndexAsync 快照层）
    const dirMtime = fs.statSync(musicDir).mtimeMs
    markLibrarySynced()

    // 模拟 WebDAV 远端新增文件：本地写入后把父目录 mtime 改回原值
    fs.writeFileSync(path.join(musicDir, 'B - 网盘新歌.mp3'), 'x')
    pinDirMtime(musicDir, dirMtime)

    // 非 force：目录 mtime 未变 → 快照判 fresh → 复用旧清单 → 漏掉新歌
    const stale = await syncLibraryIndexAsync([musicDir], { force: false })
    assert.equal(stale.pending.length, 0, '非 force 因 mtime 快照未更新应漏扫（复现故障）')

    // force：绕过快照快路径、真 readdir → 发现新歌（修复后行为）
    const forced = await syncLibraryIndexAsync([musicDir], { force: true })
    assert.equal(forced.fromCache, false)
    assert.equal(forced.pending.length, 1, 'force 应绕过 mtime 快照发现网盘新歌')
    await scanBatchAndCache(forced.pending)
    assert.equal(countCachedTracks([musicDir]), 2)
  } finally {
    deps?.io?.shutdownIoWorker()
    try { deps?.db?.getDB()?.close() } catch {}
    fs.rmSync(configDir, { recursive: true, force: true })
    fs.rmSync(musicDir, { recursive: true, force: true })
  }
})
