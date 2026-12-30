/**
 * 慢挂载分块扫描：把「整库一次 readdir」拆成「按一级子目录逐块 readdir」。
 *
 * 背景（OS20 WebDAV 假死事故）：
 *   buildDiskIndexAsync 对整个音乐根跑一次 scanDirs，慢挂载上一次 readdir 可能
 *   几十分钟，超过 worker 超时后 ioBridge 回退主线程做同步 readdir，主线程卡在
 *   FUSE request_wait_answer，整个 API 假死（health 超时、端口不通）。
 *
 * 方案：
 *   1. 先浅层 readdir 每个音乐根，列出一级子目录（只列一层，极快）；
 *   2. 每个一级子目录作为一块，交给调用方逐块 scanDirs（每块 readdir 远小于超时，
 *      永不触发主线程回退），块间串行 + 让出事件循环；
 *   3. 合并所有块结果；某块失败时该块结果不计入（调用方决定是否整次放弃），避免
 *      把「读失败」误判成「文件已删除」而误删曲库。
 *
 * 本模块只负责「规划分块 + 合并结果」的纯逻辑，不碰具体 IO / DB，便于单测。
 */
import fs from 'fs'
import path from 'path'
import { isAudioName } from './audioScan.js'

/** 与 libraryDirFingerprint.js 保持一致：这些目录不作为扫描块 */
const SKIP_DIR = new Set([
  'node_modules', '.git', '@eaDir', '#recycle', '$recycle.bin',
  'cache', 'download-staging', 'cover-cache', 'discover-feed-cache',
])

function shouldIncludeEntry(name) {
  if (!name || name === '.' || name === '..') return false
  if (name.startsWith('.') && name !== '.music') return false
  return true
}

/**
 * 浅层枚举：列出 dirs 下每个根的一级子目录（作为扫描块），以及根直属的音频文件。
 * 只 readdir 一层，不做递归，慢挂载上也是毫秒~秒级。
 *
 * @param {string[]} dirs 音乐根列表
 * @param {{ readdir?: Function, stat?: Function }} [io] 可注入的 IO（测试用）
 * @returns {Promise<{ blocks: string[], rootFiles: Array<{filePath,mtime,size}>, missing: string[] }>}
 *   blocks 为一级子目录绝对路径数组；rootFiles 为根目录下直属音频文件；missing 为不可读的根。
 */
export async function planScanBlocksAsync(dirs, io = {}) {
  const readdir = io.readdir || ((d) => fs.promises.readdir(d, { withFileTypes: true }))
  const stat = io.stat || ((f) => fs.promises.stat(f))
  const blocks = []
  const rootFiles = []
  const missing = []

  for (const dir of (dirs || []).filter(Boolean)) {
    let entries
    try {
      entries = await readdir(dir)
    } catch {
      missing.push(dir)
      continue
    }
    for (const ent of entries || []) {
      const name = ent?.name
      if (!shouldIncludeEntry(name)) continue
      const full = path.join(dir, name)
      if (ent.isDirectory && ent.isDirectory()) {
        if (SKIP_DIR.has(String(name).toLowerCase())) continue
        blocks.push(full)
      } else if (ent.isFile && ent.isFile() && isAudioName(name)) {
        try {
          const st = await stat(full)
          rootFiles.push({ filePath: full, mtime: st.mtimeMs || 0, size: st.size || 0 })
        } catch {
          rootFiles.push({ filePath: full, mtime: 0, size: 0 })
        }
      }
    }
  }
  return { blocks, rootFiles, missing }
}

/**
 * 合并分块扫描结果。
 *
 * @param {{blocks: string[], rootFiles: Array, missing: string[]}} plan
 * @param {(dirs: string[]) => Promise<{rows:Array, dirMtimes:Object, errors:Array}>} scanBlock
 *        逐块扫描函数；每块只传单个一级子目录
 * @param {(dirs: string[]) => Promise<{rows:Array, dirMtimes:Object}>|{rows:Array,dirMtimes:Object}} [scanRootsFallback]
 *        对 plan.missing（浅层读失败的根）的兜底扫描；不传则跳过这些根
 * @param {{ onBlockDone?: Function }} [hooks]
 * @returns {Promise<{rows:Array, dirMtimes:Object, errors:Array, failedBlocks:string[]}>}
 */
export async function mergeBlockResultsAsync(plan, scanBlock, scanRootsFallback = null, hooks = {}) {
  const rows = []
  const rootFiles = Array.isArray(plan?.rootFiles) ? plan.rootFiles.slice() : []
  const dirMtimes = {}
  const errors = []
  const failedBlocks = []
  const blocks = Array.isArray(plan?.blocks) ? plan.blocks : []

  // missing 根：浅层都读不了，退回调用方兜底（通常是用旧快照保留，不进这里）
  if (plan?.missing?.length && scanRootsFallback) {
    try {
      const fb = await scanRootsFallback(plan.missing)
      if (fb?.rows) rows.push(...fb.rows)
      if (fb?.dirMtimes) Object.assign(dirMtimes, fb.dirMtimes)
    } catch (e) {
      errors.push({ dir: plan.missing.join(','), error: e?.message || String(e) })
    }
  }

  // 逐块串行扫描：块间让出事件循环，避免连续 readdir 长时间占住主线程
  for (const block of blocks) {
    try {
      const res = await scanBlock([block])
      if (!res || !Array.isArray(res.rows)) {
        failedBlocks.push(block)
        errors.push({ dir: block, error: '空结果' })
        continue
      }
      rows.push(...res.rows)
      if (res.dirMtimes) Object.assign(dirMtimes, res.dirMtimes)
      if (Array.isArray(res.errors)) errors.push(...res.errors)
      if (typeof hooks.onBlockDone === 'function') hooks.onBlockDone(block, res.rows.length)
    } catch (e) {
      failedBlocks.push(block)
      errors.push({ dir: block, error: e?.message || String(e) })
    }
    await new Promise((resolve) => setImmediate(resolve))
  }

  // 未落入任何块、也未落入 rootFiles 的重复去重交给调用方 map.set，这里保序即可
  return { rows: rootFiles.concat(rows), dirMtimes, errors, failedBlocks }
}

/**
 * 判断缓存文件是否落在「读失败块」前缀下——这些路径要跳过 removed 判定，
 * 避免 IO 失败被误判为删除。前缀按目录边界匹配（/music/A 不匹配 /music/AB）。
 * @param {string} filePath
 * @param {string[]} prefixes
 */
export function isPathUnderAnyPrefix(filePath, prefixes) {
  if (!filePath || !Array.isArray(prefixes) || !prefixes.length) return false
  return prefixes.some((p) => p && (filePath === p || filePath.startsWith(p + path.sep)))
}

/**
 * 从旧快照里提取属于失败块/不可读根的文件与目录 mtime，作为兜底数据。
 * 目的：某块读失败时「保留旧数据、不新增、不删除」，绝不把 IO 失败误判成文件已删除。
 *
 * @param {{files?:Array, dirs?:Object}|null} snapshot loadSnapshot 的返回值
 * @param {string[]} prefixes 失败块 / missing 根的路径前缀
 * @returns {{rows:Array, dirMtimes:Object}}
 */
export function fallbackRowsFromSnapshot(snapshot, prefixes) {
  const out = { rows: [], dirMtimes: {} }
  const pre = (prefixes || []).filter(Boolean)
  if (!pre.length || !snapshot) return out
  const under = (p) => isPathUnderAnyPrefix(p, pre)
  for (const row of (snapshot.files || [])) {
    if (row?.filePath && under(row.filePath)) out.rows.push(row)
  }
  for (const [dir, mtime] of Object.entries(snapshot.dirs || {})) {
    if (under(dir)) out.dirMtimes[dir] = mtime
  }
  return out
}

/**
 * 判断是否值得分块：只有一个根、且一级子目录很少时，分块没有意义，直接走原整库路径。
 * @param {{blocks: string[], rootFiles: Array, missing: string[]}} plan
 * @param {string[]} dirs 原始根列表
 */
export function shouldSplit(plan, dirs) {
  if (!plan || !Array.isArray(plan.blocks)) return false
  // 多个块（跨根或同一根多子目录）才拆；单块维持原逻辑避免额外往返
  if (plan.blocks.length >= 2) return true
  if (plan.blocks.length === 1 && plan.rootFiles.length === 0 && (dirs || []).length <= 1) return false
  return plan.blocks.length >= 1
}
