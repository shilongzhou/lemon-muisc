/**
 * 慢挂载增量扫描：目录 mtime 快照缓存。
 *
 * 实测（OS20 WebDAV）：遍历时间的 99.6% 花在 readdir（每个目录约 0.5s 网络往返），
 * 而 stat 极快（50 个目录仅 15ms）、目录 mtime 稳定且能反映子树内容变化。
 *
 * 思路：
 * - 首次全量扫描后，把「所有目录路径 → mtime」+ 文件清单落盘成快照。
 * - 下次扫描前只 stat 快照里的目录（几秒），对比 mtime：
 *   - 全部未变 → 直接复用缓存的文件清单，零次 readdir（全库从十几分钟降到秒级）；
 *   - 有变化 → 返回 stale，调用方走正常全量 readdir，成功后刷新快照。
 *
 * 准确性：依赖目录 mtime 反映内容变化（WebDAV/rclone、本地 FS 均满足）；极端
 * 情况（只改文件内容但父目录 mtime 未更新）由 libraryAutoWatch 的周期性强制
 * 全量比对兜底，与本模块无关。
 *
 * 环境变量：LEMON_DIR_MTIME_CACHE=0 可关闭（默认开启）。
 */
import fs from 'fs'
import path from 'path'
import crypto from 'crypto'

const CACHE_VERSION = 1
const ENABLED = String(process.env.LEMON_DIR_MTIME_CACHE ?? '1') !== '0'
/** 快照最长寿命：到期强制全量重建一次，兜底「文件内容变了但目录 mtime 未更新」 */
const MAX_AGE_MS = (() => {
  const n = Number(process.env.LEMON_DIR_SNAPSHOT_TTL_MS)
  return Number.isFinite(n) && n > 0 ? n : 6 * 60 * 60 * 1000
})()

function snapshotPath() {
  const base = process.env.CONFIG_PATH || path.join(process.cwd(), 'config')
  return path.join(base, 'library-dir-mtime.json')
}

function rootsKey(roots) {
  return crypto.createHash('sha1').update((roots || []).slice().sort().join('\n')).digest('hex')
}

/**
 * 读快照；roots/config 变化或版本不符返回 null。
 * @returns {{dirs: Record<string,number>, files: Array<{filePath,mtime,size}>, rootsKey:string, capturedAt:number}|null}
 */
export function loadSnapshot(roots) {
  if (!ENABLED) return null
  try {
    const raw = fs.readFileSync(snapshotPath(), 'utf8')
    const obj = JSON.parse(raw)
    if (obj.version !== CACHE_VERSION) return null
    if (obj.rootsKey !== rootsKey(roots)) return null
    if (!obj.dirs || !Array.isArray(obj.files)) return null
    return obj
  } catch {
    return null
  }
}

/** 写快照（原子替换） */
export function saveSnapshot(roots, dirs, files) {
  if (!ENABLED) return false
  try {
    const obj = {
      version: CACHE_VERSION,
      rootsKey: rootsKey(roots),
      dirs,
      files,
      capturedAt: Date.now(),
    }
    const p = snapshotPath()
    const tmp = `${p}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(obj))
    fs.renameSync(tmp, p)
    return true
  } catch {
    return false
  }
}

/** 删除快照 */
export function clearSnapshot() {
  try { fs.unlinkSync(snapshotPath()) } catch {}
}

/**
 * 校验快照是否仍新鲜：只 stat 快照里的目录（极快），对比 mtime。
 * 返回 { fresh:boolean, changed:string[] }。任一目录缺失/mtime 变化即 stale。
 */
export function checkSnapshotFresh(snapshot) {
  if (!snapshot || !snapshot.dirs) return { fresh: false, changed: [] }
  if (Date.now() - (snapshot.capturedAt || 0) > MAX_AGE_MS) return { fresh: false, changed: ['__expired__'] }
  const changed = []
  for (const [dir, mtime] of Object.entries(snapshot.dirs)) {
    let st
    try { st = fs.statSync(dir) } catch { changed.push(dir); continue }
    if (!st.isDirectory() || Math.floor(st.mtimeMs) !== Math.floor(mtime)) changed.push(dir)
    if (changed.length > 64) break // 变化太多直接判 stale，不再细查
  }
  return { fresh: changed.length === 0, changed }
}

export function isDirMtimeCacheEnabled() {
  return ENABLED
}
