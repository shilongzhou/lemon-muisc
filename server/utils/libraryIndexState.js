import { getDB } from '../db.js'

const REVISION_KEY = 'library.indexRevision'
const DIRTY_KEY = 'library.indexDirty'
const LAST_SYNC_KEY = 'library.lastSyncAt'

/** 比对结果缓存有效期（ms）：TTL 内「同步本地」直接复用索引，不再逐文件 walk/stat 慢挂载盘 */
const SYNC_CACHE_TTL_MS = (() => {
  const v = Number(process.env.LEMON_SYNC_CACHE_TTL_MS)
  return Number.isFinite(v) && v >= 0 ? Math.floor(v) : 30 * 60 * 1000
})()

export function getSyncCacheTtlMs() {
  return SYNC_CACHE_TTL_MS
}

function getSetting(key) {
  try {
    return getDB().prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value
  } catch {
    return null
  }
}

function setSetting(key, value) {
  getDB().prepare(`
    INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(key, value)
}

function countIndexedTracks() {
  try {
    return getDB().prepare('SELECT COUNT(*) AS n FROM library_index').get()?.n || 0
  } catch {
    return 0
  }
}

export function getLibraryIndexRevision() {
  const n = Number(getSetting(REVISION_KEY) || 0)
  if (Number.isFinite(n) && n > 0) return n
  if (countIndexedTracks() > 0) {
    setSetting(REVISION_KEY, '1')
    setSetting(DIRTY_KEY, '0')
    return 1
  }
  return 0
}

/** 0 = 索引无待同步变更；1 = 磁盘有新文件/删除，需后台扫描或前端拉取 */
export function getLibraryIndexDirty() {
  return getSetting(DIRTY_KEY) === '1' ? 1 : 0
}

export function markLibraryIndexDirty() {
  setSetting(DIRTY_KEY, '1')
}

export function clearLibraryIndexDirty() {
  setSetting(DIRTY_KEY, '0')
}

/** 记录一次成功全量比对的时间，供「同步本地」TTL 缓存短路使用 */
export function markLibrarySynced() {
  setSetting(LAST_SYNC_KEY, String(Date.now()))
}

/** 索引缓存是否仍在有效期内（未扫过返回 false） */
export function isSyncCacheFresh() {
  if (SYNC_CACHE_TTL_MS <= 0) return false
  const raw = getSetting(LAST_SYNC_KEY)
  const at = Number(raw || 0)
  if (!Number.isFinite(at) || at <= 0) return false
  return Date.now() - at < SYNC_CACHE_TTL_MS
}

export function bumpLibraryIndexRevision() {
  const next = getLibraryIndexRevision() + 1
  setSetting(REVISION_KEY, String(next))
  setSetting(DIRTY_KEY, '0')
  // 丢弃全量物化缓存，避免 revision 切换前仍占大块堆
  import('./libraryCache.js')
    .then((m) => m.clearAllCachedTracksMemo?.())
    .catch(() => {})
  // 延迟 import，避免与 libraryNotify 循环依赖
  import('./libraryNotify.js')
    .then(({ notifyLibraryIndexChanged }) => notifyLibraryIndexChanged({ reason: 'revision-bump' }))
    .catch(() => {})
  return next
}

export function getLibraryIndexState() {
  return {
    revision: getLibraryIndexRevision(),
    dirty: getLibraryIndexDirty(),
    updated: getLibraryIndexDirty(),
  }
}

export function finalizeLibraryIndexUpdate({ changed = false } = {}) {
  if (changed) return bumpLibraryIndexRevision()
  clearLibraryIndexDirty()
  return getLibraryIndexRevision()
}
