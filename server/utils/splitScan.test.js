/**
 * 回归测试：慢挂载分块扫描
 *  - planScanBlocksAsync 只列一级子目录 + 根直属音频，跳过隐藏/缓存目录
 *  - mergeBlockResultsAsync 逐块合并，单块失败被记录且不影响其他块
 *  - fallbackRowsFromSnapshot 用旧快照兜底失败块，避免把 IO 失败误判为删除
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import {
  planScanBlocksAsync,
  mergeBlockResultsAsync,
  fallbackRowsFromSnapshot,
  isPathUnderAnyPrefix,
} from './splitScan.js'

const dir = (name, isDir = true) => ({ name, isDirectory: () => isDir, isFile: () => !isDir })

test('planScanBlocksAsync：列出一级子目录与根直属音频，跳过隐藏/缓存目录', async () => {
  const listing = {
    '/music': [
      dir('A'), dir('B'), dir('.cache'), dir('node_modules'),
      { name: 'root-song.mp3', isDirectory: () => false, isFile: () => true },
      { name: 'notes.txt', isDirectory: () => false, isFile: () => true },
    ],
    '/music/A': [],
    '/music/B': [],
  }
  const plan = await planScanBlocksAsync(['/music'], {
    readdir: async (d) => {
      if (d === '/music') return listing[d]
      throw new Error('no deeper readdir expected')
    },
    stat: async (f) => ({ mtimeMs: 100, size: 5 }),
  })
  assert.deepEqual(plan.blocks.sort(), [path.join('/music', 'A'), path.join('/music', 'B')].sort())
  assert.equal(plan.rootFiles.length, 1)
  assert.equal(plan.rootFiles[0].filePath, path.join('/music', 'root-song.mp3'))
  assert.equal(plan.missing.length, 0)
})

test('planScanBlocksAsync：不可读的根记入 missing，不抛错', async () => {
  const plan = await planScanBlocksAsync(['/gone', '/music'], {
    readdir: async (d) => {
      if (d === '/gone') throw new Error('EACCES')
      return [dir('A')]
    },
    stat: async () => ({ mtimeMs: 0, size: 0 }),
  })
  assert.deepEqual(plan.missing, ['/gone'])
  assert.equal(plan.blocks.length, 1)
})

test('mergeBlockResultsAsync：逐块合并，单块失败只影响该块', async () => {
  const plan = {
    blocks: ['/music/A', '/music/B', '/music/C'],
    rootFiles: [{ filePath: '/music/root.mp3', mtime: 1, size: 1 }],
    missing: [],
  }
  const scanned = []
  const merged = await mergeBlockResultsAsync(plan, async (dirs) => {
    scanned.push(dirs[0])
    if (dirs[0] === '/music/B') throw new Error('read timeout')
    return {
      rows: [{ filePath: path.join(dirs[0], 'song.mp3'), mtime: 2, size: 10 }],
      dirMtimes: { [dirs[0]]: 99 },
      errors: [],
    }
  })
  assert.deepEqual(scanned, ['/music/A', '/music/B', '/music/C'])
  assert.deepEqual(merged.failedBlocks, ['/music/B'])
  const paths = merged.rows.map((r) => r.filePath)
  assert.ok(paths.includes('/music/root.mp3'))
  assert.ok(paths.includes(path.join('/music/A', 'song.mp3')))
  assert.ok(paths.includes(path.join('/music/C', 'song.mp3')))
  assert.ok(!paths.includes(path.join('/music/B', 'song.mp3')), '失败块不应产生数据')
  assert.equal(merged.dirMtimes['/music/A'], 99)
})

test('fallbackRowsFromSnapshot：只取失败前缀下的旧数据', () => {
  const snap = {
    files: [
      { filePath: '/music/A/a.mp3', mtime: 1, size: 1 },
      { filePath: '/music/B/b.mp3', mtime: 2, size: 2 },
      { filePath: '/music/C/c.mp3', mtime: 3, size: 3 },
    ],
    dirs: { '/music/A': 10, '/music/B': 20, '/music/C': 30 },
  }
  const fb = fallbackRowsFromSnapshot(snap, ['/music/B'])
  assert.deepEqual(fb.rows.map((r) => r.filePath), ['/music/B/b.mp3'])
  assert.deepEqual(fb.dirMtimes, { '/music/B': 20 })
})

test('fallbackRowsFromSnapshot：前缀按目录边界匹配，不误伤同名前缀目录', () => {
  const snap = {
    files: [
      { filePath: '/music/A/song.mp3', mtime: 1, size: 1 },
      { filePath: '/music/AB/song.mp3', mtime: 2, size: 2 },
    ],
    dirs: {},
  }
  const fb = fallbackRowsFromSnapshot(snap, ['/music/A'])
  assert.deepEqual(fb.rows.map((r) => r.filePath), ['/music/A/song.mp3'])
})

test('isPathUnderAnyPrefix：跳过 removed 的前缀判断按目录边界，且容忍空前缀', () => {
  assert.equal(isPathUnderAnyPrefix('/music/A/song.mp3', ['/music/A']), true)
  assert.equal(isPathUnderAnyPrefix('/music/AB/song.mp3', ['/music/A']), false)
  assert.equal(isPathUnderAnyPrefix('/music/A', ['/music/A']), true)
  assert.equal(isPathUnderAnyPrefix('/music/A/song.mp3', []), false)
  assert.equal(isPathUnderAnyPrefix('/music/A/song.mp3', null), false)
})
