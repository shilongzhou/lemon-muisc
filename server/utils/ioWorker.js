/**
 * 慢速 I/O 工作线程。
 *
 * 音乐库目录挂在网盘 WebDAV / 远程 NAS / FUSE 挂载时，单次 readdir / stat /
 * 读文件头可能耗时数百毫秒到数秒。主线程是 Node.js 唯一的事件循环，
 * 任何一个同步 fs 调用都会让整个 Web / WebSocket 停止响应（表现为「卡死」）。
 *
 * 这里把所有「必须同步、但很慢」的文件操作集中到独立线程执行：
 * 即便某个挂载点卡住，阻塞的也只是这个 worker，主线程仍可继续服务页面、
 * 播放控制、下载队列等请求。超时后主线程会终止并重建 worker。
 *
 * 注意：worker 内不要 import db.js / better-sqlite3，数据库读写留在主线程。
 */
import { parentPort } from 'worker_threads'
import fs from 'fs'
import path from 'path'

// audioScan 无第三方依赖，可安全在 worker 内加载
import { listAudioFiles, listDirEntries, probeDir } from './audioScan.js'

// meta.js 依赖 node-id3 等第三方包，按需动态加载：
// 这样即使只做目录枚举，worker 也能立即启动，不必等标签模块初始化。
async function loadReadMetaLite() {
  const { readMetaLite } = await import('../meta.js')
  return readMetaLite
}

const RETRY_DELAY_MS = 120

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * 串行目录枚举 + stat：返回可结构化克隆的普通数组。
 *
 * 关键教训（OS20 WebDAV 慢挂载实测）：并发 readdir/stat 会把请求同时打到同一个
 * WebDAV 后端，反而打满挂载点——顶层 ls 都要数秒，递归遍历彻底卡死。上游 jia070310
 * 明确用串行 readdir（"NAS 小文件并发 promise 更慢"）。这里在 worker 线程内串行执行：
 * 慢挂载卡住的只是 worker，主线程仍可服务 Web / 播放；readdir 在 worker 内同步进行，
 * 不需要 fs.promises 并发，也避免把慢 I/O 堆到 libuv 线程池。
 */
const STAT_BATCH = 400
const yieldInWorker = () => new Promise((resolve) => setImmediate(resolve))

async function scanDirs(dirs) {
  const rows = []
  const errors = []
  const dirMtimes = {}
  for (const dir of Array.isArray(dirs) ? dirs : []) {
    if (!dir) continue
    try {
      if (!fs.existsSync(dir)) continue
    } catch {
      continue
    }
    const paths = listAudioFiles(dir, {
      onDir: (d, mtime) => { dirMtimes[d] = mtime },
    })
    const dirErrors = listAudioFiles.lastErrors
    if (Array.isArray(dirErrors) && dirErrors.length) errors.push(...dirErrors.slice(0, 20))
    for (let i = 0; i < paths.length; i += STAT_BATCH) {
      const end = Math.min(i + STAT_BATCH, paths.length)
      for (let j = i; j < end; j += 1) {
        const fp = paths[j]
        try {
          const st = fs.statSync(fp)
          rows.push({ filePath: fp, mtime: st.mtimeMs || 0, size: st.size || 0 })
        } catch {
          rows.push({ filePath: fp, mtime: 0, size: 0 })
        }
      }
      if (end < paths.length) await yieldInWorker()
    }
  }
  return { rows, errors, dirMtimes }
}

/**
 * 批量读标签：重 I/O（exists/stat/读文件头）全部在 worker 内完成。
 * 串行处理：与目录枚举同理，网盘上并发读多个文件头会打满 WebDAV 后端。
 * 每批之间让出一次事件循环，便于信号处理；批大小固定，不依赖并发配置。
 */
const META_CONCURRENCY = 2
async function scanMetaFiles(files) {
  const entries = Array.isArray(files) ? files : []
  if (!entries.length) return []
  const readMetaLite = await loadReadMetaLite()
  const results = new Array(entries.length)
  let next = 0

  async function processOne(entry) {
    const fp = entry?.filePath
    if (!fp) return { filePath: fp || '', ok: false, error: '文件不存在' }
    let mtime = Number(entry.mtime) || 0
    let size = Number(entry.size) || 0
    let exists = false
    try {
      exists = fs.existsSync(fp)
    } catch {
      exists = false
    }
    if (!exists) return { filePath: fp, ok: false, error: '文件不存在' }
    try {
      const st = fs.statSync(fp)
      mtime = st.mtimeMs || mtime
      size = st.size || size
    } catch {
      // stat 失败不致命，仍尝试读标签
    }

    let lastErr = null
    let meta = null
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        meta = await readMetaLite(fp)
        lastErr = null
        break
      } catch (e) {
        lastErr = e
        if (attempt === 0) await sleep(RETRY_DELAY_MS)
      }
    }
    if (lastErr || !meta) {
      return { filePath: fp, ok: false, mtime, size, error: String(lastErr?.message || lastErr || '读取标签失败') }
    }
    return { filePath: fp, ok: true, mtime, size, meta }
  }

  async function workerLoop() {
    while (next < entries.length) {
      const index = next++
      results[index] = await processOne(entries[index])
    }
  }

  await Promise.all(Array.from({ length: META_CONCURRENCY }, workerLoop))
  return results
}

async function handle(message) {
  const { id, kind, payload = {} } = message || {}
  try {
    let data
    switch (kind) {
      case 'scanDirs':
        data = await scanDirs(payload.dirs)
        break
      case 'scanMetaFiles':
        data = await scanMetaFiles(payload.files)
        break
      case 'listAudioFiles':
        data = listAudioFiles(payload.dirPath, payload.options || {})
        break
      case 'listDirEntries':
        data = listDirEntries(payload.dirPath)
        break
      case 'probeDir':
        data = probeDir(payload.dirPath)
        break
      case 'ping':
        data = 'pong'
        break
      case 'sleep':
        // 用于验证超时保护与工作线程重建，也可用于诊断慢挂载行为
        await sleep(Math.min(Number(payload.ms) || 100, 60000))
        data = 'slept'
        break
      default:
        throw new Error(`未知的 IO 任务: ${kind}`)
    }
    parentPort.postMessage({ id, ok: true, data })
  } catch (e) {
    parentPort.postMessage({ id, ok: false, error: String(e?.message || e) })
  }
}

parentPort.on('message', (message) => {
  handle(message)
})
