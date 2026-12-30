/**
 * 集成测试：buildDiskIndexAsync 在 force + 多子目录时走分块路径，
 * 能发现各子目录的音频，等价于整库扫描结果（不漏歌）。
 * 用真实的本地临时目录 + 真实 worker（小规模，快）。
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
  }
} catch {
  deps = null
}

test('force 分块扫描发现多个一级子目录的音频，结果覆盖全库', { skip: !deps }, async () => {
  const configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lemon-split-cfg-'))
  const musicDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lemon-split-lib-'))
  try {
    const { initDB, getDB } = deps.db
    initDB(configDir)
    getDB()
      .prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)')
      .run('music.paths', JSON.stringify([musicDir]))

    for (const sub of ['A', 'B', 'C']) {
      const d = path.join(musicDir, sub)
      fs.mkdirSync(d)
      fs.writeFileSync(path.join(d, `${sub}-song.mp3`), 'x')
    }
    fs.writeFileSync(path.join(musicDir, 'root-song.flac'), 'x')

    const { buildDiskIndexAsync } = deps.cache
    const disk = await buildDiskIndexAsync([musicDir], { force: true })

    assert.equal(disk.size, 4, '应发现 3 个子目录歌 + 1 个根目录歌')
    const names = [...disk.values()].map((r) => path.basename(r.filePath)).sort()
    assert.deepEqual(names, ['A-song.mp3', 'B-song.mp3', 'C-song.mp3', 'root-song.flac'])
  } finally {
    deps?.io?.shutdownIoWorker()
    try { deps?.db?.getDB()?.close() } catch {}
    fs.rmSync(configDir, { recursive: true, force: true })
    fs.rmSync(musicDir, { recursive: true, force: true })
  }
})
