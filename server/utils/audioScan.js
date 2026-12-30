import fs from 'fs'
import path from 'path'
import { isUnderAppCachePath } from './appPaths.js'

export const AUDIO_EXTS = ['.mp3', '.flac', '.wav', '.ape', '.ogg', '.m4a', '.aac', '.wma', '.dsf', '.dff']

/** 目录名命中则跳过（应用半成品 / NAS 垃圾目录；真实路径另用 isUnderAppCachePath） */
const SKIP_DIR_NAMES = new Set([
  'cover-cache',
  'discover-feed-cache',
  'download-staging',
  '柠檬音乐更新',
  'fpk-updates',
  'lemon-smooth-play-cache',
  'lemon-ape-play-cache',
  'lemon-dlna-mp3-cache',
  'lemon-originals',
  '.git',
  'node_modules',
  '@eaDir',
  '#recycle',
  '$RECYCLE.BIN',
  'System Volume Information',
])

export function isAudioName(name) {
  return AUDIO_EXTS.includes(path.extname(name).toLowerCase())
}

function isTransientOrCacheName(name) {
  const n = String(name || '')
  if (!n) return true
  // 下载/转码半成品；隐藏文件一般不是曲库音频
  if (n.endsWith('.part') || n.endsWith('.partial')) return true
  if (n.startsWith('.')) return true
  return false
}

function shouldSkipDirectory(name, fullPath) {
  if (SKIP_DIR_NAMES.has(name)) return true
  try {
    if (isUnderAppCachePath(fullPath)) return true
  } catch {}
  return false
}

function entryLooksLikeFile(entry, fullPath) {
  if (entry.isFile()) return true
  // 符号链接 / 部分 NAS 挂载点上 isFile() 可能为 false，改用 stat 判定
  if (entry.isSymbolicLink() || entry.isDirectory() === false) {
    try {
      return fs.statSync(fullPath).isFile()
    } catch {
      return false
    }
  }
  return false
}

/**
 * 快速递归列出音频文件（迭代扫描，避免深层目录栈溢出）
 * maxFiles 默认 30 万：旧默认 5 万会截断大曲库入库（实测可超 14 万）
 */
export function listAudioFiles(rootDir, { maxDepth = Infinity, maxFiles = 300000, onDir = null } = {}) {
  const files = []
  const errors = []
  if (!rootDir) {
    listAudioFiles.lastErrors = errors
    return files
  }
  try {
    if (isUnderAppCachePath(rootDir)) {
      listAudioFiles.lastErrors = errors
      return files
    }
  } catch {}

  const stack = [{ dir: rootDir, depth: 0 }]

  while (stack.length && files.length < maxFiles) {
    const { dir, depth } = stack.pop()
    if (depth > maxDepth) continue

    // 记录目录 mtime 供增量快照使用（stat 极快，不增加 readdir 负担）
    if (typeof onDir === 'function') {
      try { onDir(dir, fs.statSync(dir).mtimeMs || 0) } catch {}
    }

    let entries
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch (e) {
      errors.push({ dir, error: e.message })
      continue
    }

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name)
      if (entry.isDirectory() && !entry.isSymbolicLink()) {
        if (!shouldSkipDirectory(entry.name, fullPath)) {
          stack.push({ dir: fullPath, depth: depth + 1 })
        }
        continue
      }
      if (entry.isSymbolicLink()) {
        try {
          const st = fs.statSync(fullPath)
          if (st.isDirectory()) {
            if (!shouldSkipDirectory(entry.name, fullPath)) {
              stack.push({ dir: fullPath, depth: depth + 1 })
            }
            continue
          }
          if (st.isFile() && isAudioName(entry.name) && !isTransientOrCacheName(entry.name)) {
            files.push(fullPath)
            if (files.length >= maxFiles) return files
          }
        } catch (e) {
          errors.push({ dir: fullPath, error: e.message })
        }
        continue
      }
      if (
        entryLooksLikeFile(entry, fullPath) &&
        isAudioName(entry.name) &&
        !isTransientOrCacheName(entry.name)
      ) {
        files.push(fullPath)
        if (files.length >= maxFiles) return files
      }
    }
  }

  files.sort((a, b) => a.localeCompare(b, 'zh-CN'))
  listAudioFiles.lastErrors = errors
  return files
}

listAudioFiles.lastErrors = []

/**
 * 异步版枚举：规则与 listAudioFiles 一致；目录仍用同步 readdir（NAS 小文件并发 promise 更慢），
 * 每处理约 32 个目录让出一次事件循环，避免大库堵死 HTTP（#60）。
 *
 * 关键教训（OS20 WebDAV 慢挂载实测）：对网盘/FUSE 挂载做并发 readdir/stat，会让多个
 * 请求同时打到同一个 WebDAV 后端，反而把它打满——所有目录列举一起变慢甚至超时，
 * 顶层 ls 都要数秒。串行 + 定期让出才是上游验证过的方案。
 */
export async function listAudioFilesAsync(rootDir, { maxDepth = Infinity, maxFiles = 300000, onDir = null } = {}) {
  const files = []
  const errors = []
  const yieldNow = () => new Promise((resolve) => setImmediate(resolve))
  if (!rootDir) {
    listAudioFilesAsync.lastErrors = errors
    return files
  }
  try {
    if (isUnderAppCachePath(rootDir)) {
      listAudioFilesAsync.lastErrors = errors
      return files
    }
  } catch {}

  const stack = [{ dir: rootDir, depth: 0 }]
  let dirsSinceYield = 0

  while (stack.length && files.length < maxFiles) {
    const { dir, depth } = stack.pop()
    if (depth > maxDepth) continue

    // 记录目录 mtime 供增量快照使用（stat 极快，不增加 readdir 负担）
    if (typeof onDir === 'function') {
      try { onDir(dir, fs.statSync(dir).mtimeMs || 0) } catch {}
    }

    let entries
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch (e) {
      errors.push({ dir, error: e.message })
      continue
    }

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name)
      if (entry.isDirectory() && !entry.isSymbolicLink()) {
        if (!shouldSkipDirectory(entry.name, fullPath)) {
          stack.push({ dir: fullPath, depth: depth + 1 })
        }
        continue
      }
      if (entry.isSymbolicLink()) {
        try {
          const st = fs.statSync(fullPath)
          if (st.isDirectory()) {
            if (!shouldSkipDirectory(entry.name, fullPath)) {
              stack.push({ dir: fullPath, depth: depth + 1 })
            }
            continue
          }
          if (st.isFile() && isAudioName(entry.name) && !isTransientOrCacheName(entry.name)) {
            files.push(fullPath)
            if (files.length >= maxFiles) break
          }
        } catch (e) {
          errors.push({ dir: fullPath, error: e.message })
        }
        continue
      }
      if (
        entryLooksLikeFile(entry, fullPath) &&
        isAudioName(entry.name) &&
        !isTransientOrCacheName(entry.name)
      ) {
        files.push(fullPath)
        if (files.length >= maxFiles) break
      }
    }

    dirsSinceYield += 1
    if (dirsSinceYield >= 32) {
      dirsSinceYield = 0
      await yieldNow()
    }
  }

  files.sort((x, y) => x.localeCompare(y, 'zh-CN'))
  listAudioFilesAsync.lastErrors = errors
  return files
}

listAudioFilesAsync.lastErrors = []

/**
 * 列出目录下一层内容（不递归），用于标签编辑目录树
 */
export function listDirEntries(dirPath) {
  const dirs = []
  const audioFiles = []
  let error = ''

  if (!dirPath) {
    return { dirs, audioFiles, error: '路径为空' }
  }

  let entries
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true })
  } catch (e) {
    return { dirs, audioFiles, error: e.message }
  }

  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name)
    if (entry.isDirectory() && !entry.isSymbolicLink()) {
      if (!shouldSkipDirectory(entry.name, fullPath)) {
        dirs.push({ name: entry.name, path: fullPath })
      }
      continue
    }
    if (entry.isSymbolicLink()) {
      try {
        const st = fs.statSync(fullPath)
        if (st.isDirectory()) {
          if (!shouldSkipDirectory(entry.name, fullPath)) {
            dirs.push({ name: entry.name, path: fullPath })
          }
          continue
        }
        if (st.isFile() && isAudioName(entry.name) && !isTransientOrCacheName(entry.name)) {
          audioFiles.push(fullPath)
        }
      } catch (e) {
        error = error || e.message
      }
      continue
    }
    if (
      entryLooksLikeFile(entry, fullPath) &&
      isAudioName(entry.name) &&
      !isTransientOrCacheName(entry.name)
    ) {
      audioFiles.push(fullPath)
    }
  }

  dirs.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
  audioFiles.sort((a, b) => a.localeCompare(b, 'zh-CN'))
  return { dirs, audioFiles, error }
}

/** 探测目录是否真的可读、是否有内容（用于区分「挂载失败」和「没有音频」） */
export function probeDir(dirPath) {
  const result = {
    path: dirPath,
    exists: false,
    readable: false,
    isDirectory: false,
    entryCount: 0,
    audioCount: 0,
    sampleNames: [],
    error: '',
  }

  if (!dirPath) {
    result.error = '路径为空'
    return result
  }

  try {
    const st = fs.statSync(dirPath)
    result.exists = true
    result.isDirectory = st.isDirectory()
    if (!st.isDirectory()) {
      result.error = '不是目录'
      return result
    }
  } catch (e) {
    result.error = e.message
    return result
  }

  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true })
    result.readable = true
    result.entryCount = entries.length
    result.sampleNames = entries.slice(0, 8).map((e) => e.name + (e.isDirectory() ? '/' : ''))
    const listed = listDirEntries(dirPath)
    result.audioCount = listed.audioFiles.length
  } catch (e) {
    result.error = e.message
  }

  return result
}

/**
 * listDirEntries 的异步版本：全部使用 fs.promises，避免慢挂载阻塞主线程。
 * 供标签编辑目录树、单次目录扫描等交互式接口使用。
 */
export async function listDirEntriesAsync(dirPath) {
  const dirs = []
  const audioFiles = []
  let error = ''

  if (!dirPath) return { dirs, audioFiles, error: '路径为空' }

  let entries
  try {
    entries = await fs.promises.readdir(dirPath, { withFileTypes: true })
  } catch (e) {
    return { dirs, audioFiles, error: e.message }
  }

  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name)
    if (entry.isDirectory() && !entry.isSymbolicLink()) {
      if (!shouldSkipDirectory(entry.name, fullPath)) {
        dirs.push({ name: entry.name, path: fullPath })
      }
      continue
    }
    if (entry.isSymbolicLink()) {
      try {
        const st = await fs.promises.stat(fullPath)
        if (st.isDirectory()) {
          if (!shouldSkipDirectory(entry.name, fullPath)) {
            dirs.push({ name: entry.name, path: fullPath })
          }
          continue
        }
        if (st.isFile() && isAudioName(entry.name) && !isTransientOrCacheName(entry.name)) {
          audioFiles.push(fullPath)
        }
      } catch (e) {
        error = error || e.message
      }
      continue
    }
    let looksLikeFile = entry.isFile()
    if (!looksLikeFile && entry.isDirectory() === false) {
      try {
        looksLikeFile = (await fs.promises.stat(fullPath)).isFile()
      } catch {}
    }
    if (looksLikeFile && isAudioName(entry.name) && !isTransientOrCacheName(entry.name)) {
      audioFiles.push(fullPath)
    }
  }

  dirs.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
  audioFiles.sort((a, b) => a.localeCompare(b, 'zh-CN'))
  return { dirs, audioFiles, error }
}

/** probeDir 的异步版本：用于路径探测类接口，慢挂载不会卡住整个服务 */
export async function probeDirAsync(dirPath, { countAudio = true } = {}) {
  const result = {
    path: dirPath,
    exists: false,
    readable: false,
    isDirectory: false,
    entryCount: 0,
    audioCount: 0,
    sampleNames: [],
    error: '',
  }

  if (!dirPath) {
    result.error = '路径为空'
    return result
  }

  try {
    const st = await fs.promises.stat(dirPath)
    result.exists = true
    result.isDirectory = st.isDirectory()
    if (!st.isDirectory()) {
      result.error = '不是目录'
      return result
    }
  } catch (e) {
    result.error = e.message
    return result
  }

  try {
    const entries = await fs.promises.readdir(dirPath, { withFileTypes: true })
    result.readable = true
    result.entryCount = entries.length
    result.sampleNames = entries.slice(0, 8).map((e) => e.name + (e.isDirectory() ? '/' : ''))
    // countAudio=false 时跳过第二次完整 readdir：网盘慢挂载上这一步会拖垮列表接口
    if (countAudio) {
      const listed = await listDirEntriesAsync(dirPath)
      result.audioCount = listed.audioFiles.length
    }
  } catch (e) {
    result.error = e.message
  }

  return result
}
