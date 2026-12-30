import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import os from 'os'
import path from 'path'

import { runIoJob, getIoWorkerStatus, shutdownIoWorker } from './ioBridge.js'
import {
  listAudioFilesAsync,
  listDirEntriesAsync,
  probeDirAsync,
} from './audioScan.js'

after(() => {
  shutdownIoWorker()
})

function makeMusicTree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lemon-slow-io-'))
  fs.mkdirSync(path.join(root, 'album A'), { recursive: true })
  fs.writeFileSync(path.join(root, 'album A', '01 - First.mp3'), 'fake')
  fs.writeFileSync(path.join(root, 'album A', '02 - Second.flac'), 'fake')
  fs.writeFileSync(path.join(root, 'root-song.m4a'), 'fake')
  fs.writeFileSync(path.join(root, 'not-audio.txt'), 'fake')
  return root
}

test('IO worker 可启动并完成基础任务', async () => {
  const result = await runIoJob('ping', {}, { fallback: async () => 'fallback' })
  assert.equal(result, 'pong')
  assert.equal(getIoWorkerStatus().enabled, true)
})

test('IO worker 在线程内完成目录枚举与 stat', async () => {
  const root = makeMusicTree()
  try {
    const { rows } = await runIoJob('scanDirs', { dirs: [root] }, {
      fallback: async () => ({ rows: [], errors: [] }),
    })
    const names = rows.map((r) => path.basename(r.filePath)).sort()
    assert.deepEqual(names, ['01 - First.mp3', '02 - Second.flac', 'root-song.m4a'])
    assert.ok(rows.every((r) => Number.isFinite(r.mtime) && Number.isFinite(r.size)))
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('任务超时后回退主线程且工作线程可重建', async () => {
  const started = Date.now()
  const result = await runIoJob('sleep', { ms: 3000 }, {
    timeoutMs: 100,
    fallback: async () => 'fallback-after-timeout',
  })
  assert.equal(result, 'fallback-after-timeout')
  assert.ok(Date.now() - started < 2000, '超时保护应及时返回')
  // 超时会终止 worker；下一次任务应能自动重建
  assert.equal(await runIoJob('ping', {}, { fallback: async () => 'fallback' }), 'pong')
})

test('未知任务类型会触发回退', async () => {
  const result = await runIoJob('does-not-exist', {}, {
    fallback: async () => 'fallback-called',
  })
  assert.equal(result, 'fallback-called')
})

test('异步目录枚举与探测能正确识别音频文件', async () => {
  const root = makeMusicTree()
  try {
    const files = await listAudioFilesAsync(root)
    assert.equal(files.length, 3)
    assert.ok(files.every((f) => /\.(mp3|flac|m4a)$/i.test(f)))

    const listed = await listDirEntriesAsync(path.join(root, 'album A'))
    assert.deepEqual(listed.audioFiles.map((p) => path.basename(p)).sort(), ['01 - First.mp3', '02 - Second.flac'])
    assert.equal(listed.error, '')

    const probe = await probeDirAsync(root)
    assert.equal(probe.exists, true)
    assert.equal(probe.isDirectory, true)
    assert.equal(probe.readable, true)
    assert.equal(probe.audioCount, 1)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
