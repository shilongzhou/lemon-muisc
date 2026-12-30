/**
 * 后台监测音乐库目录（参考 Navidrome：定时比对，有变化才导入并热更新前端）。
 * - 先用「目录/文件名列表签名」快速判断，无变化则跳过全量 sync（不对每个音频 stat）
 * - 周期性强制全量比对，兜底 NAS 不刷新父目录 mtime 等边界情况
 * - 仅在 pending/removed 时启动扫标签任务并通知前端
 */
import {
  getLibraryAutoScanDirs,
  getLibraryWatchEnabled,
  getLibraryWatchIntervalMs,
  isPartialScan,
} from './libraryScanSettings.js'
import { syncLibraryIndexAsync } from './libraryCache.js'
import { getLibraryScanStatus, startLibraryScanJob } from './libraryScanJob.js'
import { notifyLibraryRemoved } from './libraryNotify.js'
import { markLibraryIndexDirty } from './libraryIndexState.js'
import { computeLibraryListingFingerprintAsync } from './libraryDirFingerprint.js'

let timer = null
let tickInFlight = false
let started = false
/** @type {string} */
let lastListingFp = ''
let ticksSinceFullSync = 0

/** 每 N 次监测强制全量 sync 一次（默认间隔 5min 时约 1 小时） */
const FORCE_FULL_EVERY_TICKS = 12

/**
 * 慢挂载自适应：网盘 WebDAV / FUSE 挂载的一次目录遍历可能要几十秒。
 * 若某次检测耗时超过阈值，就把后续检测间隔拉长到 SLOW_INTERVAL_MS，
 * 避免后台反复 walk 慢盘把整个应用拖垮；盘速恢复后会自动回到正常间隔。
 */
const SLOW_THRESHOLD_MS = (() => {
  const n = Number(process.env.LEMON_SLOW_MOUNT_THRESHOLD_MS)
  return Number.isFinite(n) && n >= 1000 ? Math.floor(n) : 5000
})()
const SLOW_INTERVAL_MS = (() => {
  const n = Number(process.env.LEMON_SLOW_MOUNT_INTERVAL_MS)
  return Number.isFinite(n) && n >= 60000 ? Math.floor(n) : 15 * 60 * 1000
})()
let lastTickDurationMs = 0
let slowMountDetected = false

export function getLibraryWatchHealth() {
  return {
    slowMountDetected,
    lastTickDurationMs,
    slowThresholdMs: SLOW_THRESHOLD_MS,
    slowIntervalMs: SLOW_INTERVAL_MS,
  }
}

async function tick({ forceFull = false } = {}) {
  if (tickInFlight) return
  if (!getLibraryWatchEnabled()) return
  if (getLibraryScanStatus().running) return

  const dirs = getLibraryAutoScanDirs().filter(Boolean)
  if (!dirs.length) return

  tickInFlight = true
  const tickStartedAt = Date.now()
  try {
    ticksSinceFullSync += 1

    // 冷启动：只建签名，不立刻对每个音频 stat（避免「一开机盘狂转」）
    if (!lastListingFp && !forceFull) {
      try {
        lastListingFp = await computeLibraryListingFingerprintAsync(dirs)
      } catch (e) {
        console.warn('[library-watch] 初始签名失败:', e?.message || e)
      }
      return
    }

    const needFull = forceFull || ticksSinceFullSync >= FORCE_FULL_EVERY_TICKS
    let fpBeforeSync = ''

    if (!needFull) {
      try {
        fpBeforeSync = await computeLibraryListingFingerprintAsync(dirs)
      } catch (e) {
        console.warn('[library-watch] 签名失败，回退全量比对:', e?.message || e)
      }
      if (fpBeforeSync && fpBeforeSync === lastListingFp) {
        return
      }
      if (fpBeforeSync) lastListingFp = fpBeforeSync
    }

    // 后台监测已用指纹确认「有变化」，强制真比对，绕过 TTL 缓存缓存短路
    const syncResult = await syncLibraryIndexAsync(dirs, { partial: isPartialScan(dirs), force: true })
    ticksSinceFullSync = 0
    // sync 不改磁盘：可复用比对前指纹，避免同轮再全量 walk（#59）
    try {
      lastListingFp = fpBeforeSync || await computeLibraryListingFingerprintAsync(dirs)
    } catch {
      /* keep previous */
    }

    const pending = syncResult.pending?.length || 0
    const removed = syncResult.removed?.length || 0
    if (!pending && !removed) return

    markLibraryIndexDirty()
    if (removed) notifyLibraryRemoved(syncResult.removed)
    startLibraryScanJob({ syncResult, dirs })
  } catch (e) {
    console.warn('[library-watch] 检测失败:', e?.message || e)
  } finally {
    lastTickDurationMs = Date.now() - tickStartedAt
    if (lastTickDurationMs >= SLOW_THRESHOLD_MS) {
      if (!slowMountDetected) {
        console.warn(
          `[library-watch] 检测到慢速挂载：本次检测耗时 ${lastTickDurationMs}ms，` +
          `后台间隔自动调整为 ${Math.round(SLOW_INTERVAL_MS / 1000)}s`,
        )
      }
      slowMountDetected = true
    } else if (slowMountDetected && lastTickDurationMs < SLOW_THRESHOLD_MS / 2) {
      // 盘速恢复：连续快速检测后回到正常间隔
      slowMountDetected = false
    }
    tickInFlight = false
  }
}

function clearTimer() {
  if (timer) {
    clearTimeout(timer)
    timer = null
  }
}

/** 用 setTimeout 串行调度：上一轮没结束时不会叠加新的检测任务 */
function scheduleNextTick() {
  if (!started || !getLibraryWatchEnabled()) return
  const baseMs = getLibraryWatchIntervalMs()
  const delay = slowMountDetected ? Math.max(baseMs, SLOW_INTERVAL_MS) : baseMs
  timer = setTimeout(() => {
    timer = null
    tick()
      .catch(() => {})
      .finally(() => scheduleNextTick())
  }, delay)
  if (typeof timer.unref === 'function') timer.unref()
}

/** 按当前设置重启定时器（保存设置后调用） */
export function restartLibraryAutoWatch() {
  clearTimer()
  if (!getLibraryWatchEnabled()) return
  scheduleNextTick()
}

export function startLibraryAutoWatch() {
  if (started) {
    restartLibraryAutoWatch()
    return
  }
  started = true
  restartLibraryAutoWatch()
  // 首次比对再延后，让页面先可交互；优先轻量签名，无变化则不砸盘
  setTimeout(() => {
    tick({ forceFull: false }).catch(() => {})
  }, 60000).unref?.()
}

export function stopLibraryAutoWatch() {
  started = false
  clearTimer()
}

/** 测试/手动：清空签名缓存，下次监测会重新比对 */
export function resetLibraryWatchFingerprint() {
  lastListingFp = ''
  ticksSinceFullSync = FORCE_FULL_EVERY_TICKS
}
