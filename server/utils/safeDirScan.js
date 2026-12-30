/**
 * 交互式目录列表的「安全磁盘枚举」。
 *
 * 病根（OS20 WebDAV 事故残留）：
 *   /tag/scan、/tag/list-dir 在 force=true（或 DB 未覆盖）时会跳过 library_index
 *   快路径，直接调用主线程的 listAudioFilesAsync / listDirEntriesAsync。前者内部用
 *   同步 fs.readdirSync 递归整棵子树——WebDAV/FUSE 慢挂载上单次 readdir 卡住数秒，
 *   就会阻塞 Node.js 唯一事件循环，导致全站 HTTP 假死（连播放/下载一起卡）。
 *
 * 修法：
 *   真实磁盘枚举一律丢进 I/O worker 线程（runIoJob），主线程永不递归 readdir；
 *   worker 超时/失败/禁用时用 library_index 兜底，保证接口一定返回、绝不假死。
 *   曲库扫描层 syncLibraryIndexAsync(force) 的分块逻辑不变（那是发现网盘新歌的路）。
 */
import { runIoJob } from './ioBridge.js'
import { listAudioFilesFromDb, listDirFromDb } from './libraryCache.js'

/**
 * 交互接口专用超时：远小于曲库全量扫描的 120 分钟。
 * 交互式点一次目录不可能等十分钟；超时即降级到 DB 索引并给出提示。
 */
const TAG_IO_TIMEOUT_MS = (() => {
  const n = Number(process.env.LEMON_TAG_IO_TIMEOUT_MS)
  return Number.isFinite(n) && n >= 5000 ? Math.floor(n) : 60 * 1000
})()

export const SAFE_SCAN_TIMEOUT_MS = TAG_IO_TIMEOUT_MS

/**
 * 递归列出目录音频：worker 线程真 readdir，主线程零递归、零 stat。
 * @returns {Promise<{filePaths: string[], fromDb: boolean, timedOut: boolean, errors: any[]}>}
 */
export async function safeListAudioFilesAsync(dirPath, { timeoutMs = TAG_IO_TIMEOUT_MS } = {}) {
  let degraded = false
  const filePaths = await runIoJob('listAudioFiles', { dirPath }, {
    timeoutMs,
    fallback: async () => {
      // worker 超时/失败/禁用：用库索引兜底，绝不在主线程递归 readdir（假死元凶）
      degraded = true
      const db = listAudioFilesFromDb(dirPath)
      return db.filePaths || []
    },
  })
  return {
    filePaths: Array.isArray(filePaths) ? filePaths : [],
    fromDb: degraded,
    timedOut: degraded,
    errors: [],
  }
}

/**
 * 文件管理「读取列表」统一入口：DB 索引优先（零 readdir），未覆盖/force 才走 worker 真扫描。
 *
 * 这是 tag.js 两个交互接口之外的统一快路径，供 library.js 的整理目录递归、
 * 假 FLAC 检测、小文件补扫等复用。DB 覆盖时直接返回库内路径（秒开、零阻塞）；
 * DB 未覆盖（新目录/新文件）才进 worker 真 readdir，超时用 DB 兜底，主线程永不递归。
 *
 * @returns {Promise<{filePaths: string[], fromDb: boolean, timedOut: boolean, errors: any[]}>}
 */
export async function listAudioFilesDbFirst(dirPath, { force = false, timeoutMs = TAG_IO_TIMEOUT_MS } = {}) {
  if (!force) {
    const db = listAudioFilesFromDb(dirPath)
    if (db.covered) {
      return { filePaths: db.filePaths || [], fromDb: true, timedOut: false, errors: [] }
    }
  }
  return safeListAudioFilesAsync(dirPath, { timeoutMs })
}

/**
 * 单层列出子目录 + 音频：worker 线程真 readdir，主线程零阻塞。
 * @returns {Promise<{dirs: Array, audioFiles: string[], error: string, fromDb: boolean, timedOut: boolean}>}
 */
export async function safeListDirEntriesAsync(dirPath, { timeoutMs = TAG_IO_TIMEOUT_MS } = {}) {
  let degraded = false
  const result = await runIoJob('listDirEntries', { dirPath }, {
    timeoutMs,
    fallback: async () => {
      degraded = true
      const db = listDirFromDb(dirPath)
      return {
        dirs: db.dirs || [],
        audioFiles: db.audioFiles || [],
        error: '',
      }
    },
  })
  return {
    dirs: result?.dirs || [],
    audioFiles: result?.audioFiles || [],
    error: result?.error || '',
    fromDb: degraded,
    timedOut: degraded,
  }
}
