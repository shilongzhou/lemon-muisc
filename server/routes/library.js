import { Router } from 'express'
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import {
  getMusicPaths,
  getMusicPathsForUser,
  getAllMusicScanRoots,
  isAllowedMediaPath,
  isPathUnderMusicDirs,
  addMusicPath,
  addPersonalMusicPath,
  resolveReal,
  getDownloadSavePath,
  getEffectivePathsMode,
  getUserAccessibleRoots,
} from '../utils/filePaths.js'
import { listAudioFilesDbFirst } from '../utils/safeDirScan.js'
import {
  getAllCachedTracks,
  syncLibraryIndexAsync,
  scanBatchAndCache,
  removeCachePaths,
  renameCachePath,
  upsertCacheEntry,
  queryCachedTracks,
  queryArtists,
  queryArtistStatsByNames,
  queryAlbums,
  queryGenres,
  queryTracksByPaths,
  countCachedTracks,
  getTrackById,
  findIndexedExistingForDownload,
} from '../utils/libraryCache.js'
import { inspectFakeFlacFile } from '../utils/audioFormat.js'
import { parseFilename } from '../utils/filenameParse.js'
import {
  getLibraryScanStatus,
  startLibraryScanJob,
} from '../utils/libraryScanJob.js'
import { getLibraryIndexState, getLibraryIndexRevision, bumpLibraryIndexRevision } from '../utils/libraryIndexState.js'
import {
  getLibraryScanSettings,
  setLibraryScanSettings,
  resolveScanDirs,
  isPartialScan,
} from '../utils/libraryScanSettings.js'
import { restartLibraryAutoWatch } from '../utils/libraryAutoWatch.js'
import { getUserSettings } from '../utils/userSettings.js'
import {
  safeBaseName,
  resolveOrganizeDestSegments,
  resolveOrganizeGroupMode,
} from '../utils/organizePath.js'
import {
  notifyLibraryRemoved,
  notifyLibraryChanged,
  notifyLibraryUserDataChanged,
} from '../utils/libraryNotify.js'
import {
  getCustomPlaylists,
  setCustomPlaylists,
  getLibraryUserData,
  setLibraryUserData,
} from '../utils/libraryUserData.js'
import {
  getArtistMetaFromIndex,
  enqueueArtistMetaIndex,
} from '../utils/artistMetaIndex.js'
import {
  mostPlayedSongs,
  mostPlayedAlbums,
  mostPlayedArtists,
  recentSongs,
  recentArtists,
  listAlbums,
} from '../utils/subsonicCatalog.js'
import {
  isSameSongIdentity,
  dedupeSameSongs,
  findSameSongIndex,
  songDupKey,
} from '../utils/sameSong.js'

export const libraryRouter = Router()

/** 读取音乐库曲目：默认分页；?all=1 仍返回全量（兼容整理等内部用途，前端勿用） */
libraryRouter.get('/tracks', (req, res) => {
  try {
    const userDirs = getMusicPathsForUser(req.user?.id)
    const wantAll = String(req.query.all || '') === '1'
    if (wantAll) {
      // 全量曲库响应可达数十 MB。用曲库 revision + 用户可见目录 + 曲目总数生成
      // ETag，命中 If-None-Match 时直接 304，避免每次都序列化全量数据计算默认 ETag。
      const revision = getLibraryIndexRevision()
      const dirsSig = createHash('sha1').update(JSON.stringify(userDirs)).digest('hex').slice(0, 16)
      const etag = `"lib-${revision}-${countCachedTracks(userDirs)}-${dirsSig}"`
      res.set('ETag', etag)
      res.set('Cache-Control', 'no-cache')
      if (req.fresh) return res.status(304).end()
      const data = getAllCachedTracks(userDirs)
      return res.json({ ok: true, data, total: data.length })
    }
    const result = queryCachedTracks({
      page: req.query.page,
      limit: req.query.limit,
      q: req.query.q,
      sort: req.query.sort,
      artist: req.query.artist,
      album: req.query.album,
      albumArtist: req.query.albumArtist,
      genre: req.query.genre,
      dirs: userDirs,
    })
    res.json({
      ok: true,
      data: result.items,
      total: result.total,
      page: result.page,
      limit: result.limit,
    })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

/** 曲库总数 */
libraryRouter.get('/tracks/count', (req, res) => {
  try {
    const userDirs = getMusicPathsForUser(req.user?.id)
    res.json({ ok: true, total: countCachedTracks(userDirs) })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

/** 按稳定 trackId 取单曲 */
libraryRouter.get('/tracks/:trackId', (req, res) => {
  try {
    const trackId = String(req.params.trackId || '').trim()
    if (!trackId || trackId === 'count') {
      return res.status(400).json({ error: '无效的 trackId' })
    }
    const userDirs = getMusicPathsForUser(req.user?.id)
    const track = getTrackById(trackId, userDirs)
    if (!track) return res.status(404).json({ error: '未找到曲目', code: 'TRACK_NOT_FOUND' })
    res.json({ ok: true, data: track })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

/** 按路径批量取曲（歌单 / 收藏解析） */
libraryRouter.post('/tracks/by-paths', (req, res) => {
  try {
    const paths = Array.isArray(req.body?.paths) ? req.body.paths : []
    if (paths.length > 2000) {
      return res.status(400).json({ error: '单次最多 2000 条路径' })
    }
    const userDirs = getMusicPathsForUser(req.user?.id)
    const data = queryTracksByPaths(paths, { limit: paths.length || 500 })
      .filter((t) => isPathUnderMusicDirs(t.filePath || t.localPath, userDirs))
    res.json({ ok: true, data })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

/** 歌手聚合分页 */
libraryRouter.get('/artists', (req, res) => {
  try {
    const userDirs = getMusicPathsForUser(req.user?.id)
    const result = queryArtists({
      page: req.query.page,
      limit: req.query.limit,
      q: req.query.q,
      sort: req.query.sort,
      dirs: userDirs,
    })
    res.json({
      ok: true,
      data: result.items,
      total: result.total,
      page: result.page,
      limit: result.limit,
    })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

/** 按歌手名批量取本地曲数（一次扫库） */
libraryRouter.get('/artists/stats', (req, res) => {
  try {
    const raw = String(req.query.names || req.query.name || '').trim()
    const names = raw
      ? raw.split(/[,|]/).map((s) => s.trim()).filter(Boolean).slice(0, 80)
      : []
    if (!names.length) return res.status(400).json({ error: '缺少歌手名' })
    const userDirs = getMusicPathsForUser(req.user?.id)
    const data = queryArtistStatsByNames(names, { dirs: userDirs })
    res.json({ ok: true, data })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

/** 按艺人名补全简介 / 头像（网络音源，供音乐库歌手页） */
libraryRouter.get('/artist-info', async (req, res) => {
  try {
    const name = String(req.query.name || req.query.artist || '').trim()
    if (!name) return res.status(400).json({ error: '缺少歌手名' })
    const { lookupArtistBioByName } = await import('../utils/artistBio.js')
    const info = await lookupArtistBioByName(req.user?.id, name)
    res.json({
      ok: true,
      data: info || { name, desc: '', img: '' },
    })
  } catch (e) {
    res.status(500).json({ error: e.message || '获取歌手简介失败' })
  }
})

/**
 * 收藏艺人元数据索引（只读）：专辑数 / 头像。
 * 缺项可 ?ensure=1 后台补齐，响应仍只返回当前索引快照。
 */
libraryRouter.get('/artist-meta', (req, res) => {
  try {
    const raw = String(req.query.names || req.query.name || '').trim()
    const names = raw
      ? raw.split(/[,|]/).map((s) => s.trim()).filter(Boolean).slice(0, 80)
      : []
    if (!names.length) return res.status(400).json({ error: '缺少歌手名' })
    const data = getArtistMetaFromIndex(names)
    const ensure = String(req.query.ensure || '') === '1' || String(req.query.ensure || '') === 'true'
    if (ensure) {
      const missing = names.filter((n) => !(Number(data[n]?.albumCount) > 0))
      if (missing.length) enqueueArtistMetaIndex(req.user?.id, missing)
    }
    res.json({ ok: true, data })
  } catch (e) {
    res.status(500).json({ error: e.message || '读取艺人索引失败' })
  }
})

/**
 * 听歌排行：播放最多的歌曲 / 专辑 / 歌手（与 Subsonic getMostPlayed* 同源）
 * query: range=all|week, limit, offset
 */
libraryRouter.get('/play-rank/songs', (req, res) => {
  try {
    const range = String(req.query.range || 'all').trim() === 'week' ? 'week' : 'all'
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 50))
    const offset = Math.max(0, Number(req.query.offset) || 0)
    const data = mostPlayedSongs(req.user.id, { size: limit, offset, range })
    res.json({ ok: true, data, total: data.length, range, offset, limit })
  } catch (e) {
    res.status(500).json({ error: e.message || '读取听歌排行失败' })
  }
})

libraryRouter.get('/play-rank/albums', (req, res) => {
  try {
    const range = String(req.query.range || 'all').trim() === 'week' ? 'week' : 'all'
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 50))
    const offset = Math.max(0, Number(req.query.offset) || 0)
    const data = mostPlayedAlbums(req.user.id, { size: limit, offset, range })
    res.json({ ok: true, data, total: data.length, range, offset, limit })
  } catch (e) {
    res.status(500).json({ error: e.message || '读取专辑排行失败' })
  }
})

libraryRouter.get('/play-rank/artists', (req, res) => {
  try {
    const range = String(req.query.range || 'all').trim() === 'week' ? 'week' : 'all'
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 50))
    const offset = Math.max(0, Number(req.query.offset) || 0)
    const data = mostPlayedArtists(req.user.id, { size: limit, offset, range })
    res.json({ ok: true, data, total: data.length, range, offset, limit })
  } catch (e) {
    res.status(500).json({ error: e.message || '读取歌手排行失败' })
  }
})

/**
 * 最近播放：歌曲 / 专辑 / 歌手（与 Subsonic 同源）
 * 专辑对齐 OpenSubsonic getAlbumList2?type=recent；歌曲/歌手为自定义扩展
 */
libraryRouter.get('/play-history/songs', (req, res) => {
  try {
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 50))
    const offset = Math.max(0, Number(req.query.offset) || 0)
    const data = recentSongs(req.user.id, { size: limit, offset })
    res.json({ ok: true, data, total: data.length, offset, limit })
  } catch (e) {
    res.status(500).json({ error: e.message || '读取最近播放歌曲失败' })
  }
})

libraryRouter.get('/play-history/albums', (req, res) => {
  try {
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 50))
    const offset = Math.max(0, Number(req.query.offset) || 0)
    const data = listAlbums(req.user.id, { type: 'recent', size: limit, offset })
    res.json({ ok: true, data, total: data.length, offset, limit })
  } catch (e) {
    res.status(500).json({ error: e.message || '读取最近播放专辑失败' })
  }
})

libraryRouter.get('/play-history/artists', (req, res) => {
  try {
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 50))
    const offset = Math.max(0, Number(req.query.offset) || 0)
    const data = recentArtists(req.user.id, { size: limit, offset })
    res.json({ ok: true, data, total: data.length, offset, limit })
  } catch (e) {
    res.status(500).json({ error: e.message || '读取最近播放歌手失败' })
  }
})

/** 主动触发：收藏艺人后把搜索歌手的专辑数/歌曲数写入索引 */
libraryRouter.post('/artist-meta/ensure', (req, res) => {
  try {
    const bodyNames = Array.isArray(req.body?.names) ? req.body.names : []
    const single = String(req.body?.name || '').trim()
    const names = [...bodyNames, single]
      .map((s) => String(s || '').trim())
      .filter(Boolean)
      .slice(0, 80)
    const seed = req.body?.seed && typeof req.body.seed === 'object' ? req.body.seed : null
    const seedByName = {}
    if (seed) {
      const n = String(seed.name || single || names[0] || '').trim()
      if (n) {
        seedByName[n] = {
          name: n,
          albumCount: Number(seed.albumCount) || 0,
          songCount: Number(seed.songCount) || 0,
          img: seed.img || seed.cover || '',
          source: seed.source || '',
          artistId: seed.artistId || seed.id || '',
        }
        if (!names.includes(n)) names.push(n)
      }
    }
    if (!names.length) return res.status(400).json({ error: '缺少歌手名' })
    enqueueArtistMetaIndex(req.user?.id, names, {
      force: !!req.body?.force,
      seedByName,
    })
    res.json({ ok: true, queued: names.length })
  } catch (e) {
    res.status(500).json({ error: e.message || '入队失败' })
  }
})

/** 专辑聚合分页 */
libraryRouter.get('/albums', (req, res) => {
  try {
    const userDirs = getMusicPathsForUser(req.user?.id)
    const result = queryAlbums({
      page: req.query.page,
      limit: req.query.limit,
      q: req.query.q,
      sort: req.query.sort,
      artist: req.query.artist,
      album: req.query.album,
      albumArtist: req.query.albumArtist,
      dirs: userDirs,
    })
    res.json({
      ok: true,
      data: result.items,
      total: result.total,
      page: result.page,
      limit: result.limit,
    })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

/** 风格聚合分页 */
libraryRouter.get('/genres', (req, res) => {
  try {
    const userDirs = getMusicPathsForUser(req.user?.id)
    const result = queryGenres({
      page: req.query.page,
      limit: req.query.limit,
      q: req.query.q,
      sort: req.query.sort,
      dirs: userDirs,
    })
    res.json({
      ok: true,
      data: result.items,
      total: result.total,
      page: result.page,
      limit: result.limit,
    })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

/** 比对磁盘与缓存，返回已缓存、待扫描、已删除列表 */
libraryRouter.post('/sync', async (req, res) => {
  try {
    const userId = req.user?.id
    const dirs = resolveScanDirs(req.body?.dirs, userId)
    const partial = isPartialScan(dirs, userId)
    const result = await syncLibraryIndexAsync(dirs, { partial })
    if (result.removed.length) {
      notifyLibraryRemoved(result.removed)
    }
    res.json({
      ok: true,
      data: {
        cached: [],
        pending: [],
        removed: result.removed || [],
        cachedCount: result.cachedCount || 0,
        pendingCount: result.pending?.length || 0,
        total: result.total || 0,
      },
      scan: getLibraryScanStatus(),
      dirs,
    })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

/** 音乐库扫描配置：自动扫描哪些目录 */
libraryRouter.get('/scan-settings', (_req, res) => {
  try {
    res.json({ ok: true, data: getLibraryScanSettings() })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

libraryRouter.put('/scan-settings', (req, res) => {
  try {
    const { autoMode, autoDirs, watchEnabled, watchIntervalSec } = req.body || {}
    const data = setLibraryScanSettings({ autoMode, autoDirs, watchEnabled, watchIntervalSec })
    restartLibraryAutoWatch()
    res.json({ ok: true, data })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

/** 曲库版本：updated 0=无新文件 1=有更新。打开页面只读此接口，勿走扫盘 */
libraryRouter.get('/sync-state', (req, res) => {
  try {
    const userDirs = getMusicPathsForUser(req.user?.id)
    const state = getLibraryIndexState()
    res.json({
      ok: true,
      revision: state.revision,
      updated: state.dirty,
      dirty: state.dirty,
      trackCount: countCachedTracks(userDirs),
      scan: getLibraryScanStatus(),
    })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

/** 启动服务端后台扫描（关闭页面后仍会继续） */
libraryRouter.post('/scan-start', async (req, res) => {
  try {
    const force = Boolean(req.body?.force)
    const scanAll = Boolean(req.body?.scanAll)
    const userId = req.user?.id
    const userDirs = getMusicPathsForUser(userId)
    // 全库扫描仅管理员扫全部租户根；普通/专属用户只扫自己的生效路径
    const dirs = scanAll
      ? (req.user?.role === 'admin' ? getAllMusicScanRoots().filter(Boolean) : userDirs)
      : resolveScanDirs(req.body?.dirs, userId)
    const scanNow = getLibraryScanStatus()
    const state = getLibraryIndexState()
    const indexed = countCachedTracks(userDirs)
    const needsBootstrap = indexed === 0 && (dirs || []).length > 0
    if (!force && (scanNow.running || (state.dirty !== 1 && !needsBootstrap))) {
      return res.json({
        ok: true,
        skipped: true,
        data: {
          cached: [],
          pending: [],
          removed: [],
          cachedCount: indexed,
          pendingCount: 0,
          total: indexed,
        },
        scan: scanNow,
        state: { ...state, updated: state.dirty, trackCount: indexed },
        dirs,
      })
    }
    // 立刻返回、把「比对文件 + 读标签」都放到服务端后台任务里。
    // 慢挂载（WebDAV/FUSE）的一次串行 walk 可能要十几分钟，若在这里 await
    // syncLibraryIndexAsync，HTTP 会被客户端 120s 超时掐断，前端误以为扫描失败；
    // 后台任务（runScanJob）在没有 precomputed 时会自己 force 真比对，完成后再
    // 通过 scan-status / WebSocket 通知前端进度。startLibraryScanJob 明确设计为
    // 「关闭页面后仍继续」，这里直接用它即可，无需内联等待。
    const scan = startLibraryScanJob({ force, dirs })
    res.json({
      ok: true,
      data: {
        // 不再下发全量 cached/pending，避免前端持有整库；实时数量看 scan-status
        cached: [],
        pending: [],
        removed: [],
        cachedCount: indexed,
        pendingCount: 0,
        total: indexed,
      },
      scan,
      state: getLibraryIndexState(),
      dirs,
    })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

/** 查询后台扫描状态 */
libraryRouter.get('/scan-status', (_req, res) => {
  try {
    const state = getLibraryIndexState()
    res.json({
      ok: true,
      scan: getLibraryScanStatus(),
      revision: state.revision,
      updated: state.dirty,
      dirty: state.dirty,
    })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

/** 批量读取标签并写入缓存 */
libraryRouter.post('/scan-batch', async (req, res) => {
  try {
    const { files } = req.body
    if (!Array.isArray(files) || !files.length) {
      return res.status(400).json({ error: '请提供文件列表' })
    }
    if (files.length > 100) {
      return res.status(400).json({ error: '单次最多扫描 100 个文件' })
    }
    const data = await scanBatchAndCache(files)
    if (data?.length) bumpLibraryIndexRevision()
    res.json({ ok: true, data })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

/**
 * 查重身份：优先文件名解析的标题/歌手。
 * 内嵌标签常被批量写错（多首共用同一 title），会导致不同文件名被误判为重复。
 * 统一走 shared/songIdentity（繁简、尾部杂文、Live 等），与搜索/下载同口径。
 */
function resolveDupIdentity(track) {
  const title = String(track.parsedTitle || track.title || '').trim()
  const artist = String(track.parsedArtist || track.artist || '').trim()
  return {
    title,
    artist,
    dupKey: songDupKey(title, artist),
    displayTitle: track.parsedTitle || track.title || '',
    displayArtist: track.parsedArtist || track.artist || '',
  }
}

function fileSizeOrZero(filePath) {
  try {
    if (!filePath) return 0
    return fs.statSync(filePath).size || 0
  } catch {
    return 0
  }
}

/** 检测重复曲目（同基名歌名+歌手；繁简/杂文/Live 归组；优先文件名解析） */
libraryRouter.get('/duplicates', (req, res) => {
  try {
    // 读 library_index（音乐库 + 下载目录），不整盘扫
    const userDirs = getUserAccessibleRoots(req.user?.id)
    const tracks = getAllCachedTracks(userDirs) || []
    const groups = new Map()
    for (const t of tracks) {
      const id = resolveDupIdentity(t)
      if (!id.dupKey) continue
      if (!groups.has(id.dupKey)) groups.set(id.dupKey, [])
      groups.get(id.dupKey).push({
        filePath: t.filePath,
        fileName: t.fileName,
        title: id.displayTitle || t.title || '',
        artist: id.displayArtist || t.artist || '',
        album: t.album || '',
        duration: t.duration || 0,
        bitrate: t.bitrate || 0,
        size: Number(t.size) || fileSizeOrZero(t.filePath),
      })
    }
    const duplicates = [...groups.values()]
      .filter((g) => g.length > 1)
      .map((files) => {
        // 组标题优先展示较短的基名形态，便于识别「晴天 / 晴天 (Live)」这类组合
        const titles = files.map((f) => String(f.title || '').trim()).filter(Boolean)
        const groupTitle = titles.sort((a, b) => a.length - b.length)[0] || files[0].title
        return {
          title: groupTitle,
          artist: files[0].artist,
          count: files.length,
          files,
        }
      })
      .sort((a, b) => b.count - a.count)
    res.json({
      ok: true,
      data: {
        groupCount: duplicates.length,
        fileCount: duplicates.reduce((n, g) => n + g.count, 0),
        groups: duplicates.slice(0, 200),
      },
    })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

/** 扫描小于阈值的音频（常为试听片段）；maxBytes 默认 1MB，上限 50MB */
libraryRouter.post('/scan-small-files', async (req, res) => {
  try {
    const raw = Number(req.body?.maxBytes)
    const maxBytes = Math.min(
      50 * 1024 * 1024,
      Math.max(1024, Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 1024 * 1024),
    )
    const userDirs = getMusicPathsForUser(req.user?.id)
    const tracks = getAllCachedTracks(userDirs) || []
    const byPath = new Map()

    for (const t of tracks) {
      const filePath = String(t.filePath || '').trim()
      if (!filePath) continue
      const size = Number(t.size) || fileSizeOrZero(filePath)
      if (size <= 0 || size > maxBytes) continue
      const resolved = path.resolve(filePath)
      byPath.set(resolved, {
        filePath: resolved,
        fileName: t.fileName || path.basename(resolved),
        title: t.title || '',
        artist: t.artist || '',
        album: t.album || '',
        duration: Number(t.duration) || 0,
        size,
      })
    }

    // 下载目录可能尚未入索引：补扫小文件
    try {
      const dl = getDownloadSavePath(req.user?.id)
      if (dl && fs.existsSync(dl)) {
        for (const fp of (await listAudioFilesDbFirst(dl)).filePaths) {
          const resolved = path.resolve(fp)
          if (byPath.has(resolved)) continue
          const size = fileSizeOrZero(resolved)
          if (size <= 0 || size > maxBytes) continue
          byPath.set(resolved, {
            filePath: resolved,
            fileName: path.basename(resolved),
            title: '',
            artist: '',
            album: '',
            duration: 0,
            size,
          })
        }
      }
    } catch {}

    const files = [...byPath.values()].sort((a, b) => a.size - b.size || String(a.fileName).localeCompare(String(b.fileName), 'zh-CN'))
    const truncated = files.length > 1000
    res.json({
      ok: true,
      data: {
        maxBytes,
        count: files.length,
        truncated,
        files: files.slice(0, 1000),
      },
    })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

/** 物理删除音乐库内文件（仅允许音乐库/下载目录下的文件） */
libraryRouter.post('/delete-files', (req, res) => {
  try {
    const raw = req.body?.filePaths ?? req.body?.paths ?? req.body?.filePath
    const list = Array.isArray(raw) ? raw : (raw ? [raw] : [])
    const filePaths = [...new Set(list.map((p) => String(p || '').trim()).filter(Boolean))]
    if (!filePaths.length) return res.status(400).json({ error: '请指定要删除的文件' })

    const deleted = []
    const failed = []
    for (const filePath of filePaths) {
      try {
        // allowMissing：文件可能已被移走（整理/外部删除）但缓存仍残留。
        // 这种"幽灵记录"只要路径仍归属音乐库/下载目录，就按已删除处理并清理缓存。
        if (!isAllowedMediaPath(filePath, { allowMissing: true, userId: req.user?.id })) {
          failed.push({ filePath, error: '路径不在允许的音乐库/下载目录内' })
          continue
        }
        const resolved = path.resolve(filePath)
        if (fs.existsSync(resolved)) {
          fs.unlinkSync(resolved)
        }
        deleted.push(resolved)
      } catch (e) {
        failed.push({ filePath, error: e.message || '删除失败' })
      }
    }

    if (deleted.length) {
      removeCachePaths(deleted)
      notifyLibraryRemoved(deleted, { reason: 'manual-delete' })
    }

    res.json({
      ok: true,
      deleted: deleted.length,
      failed: failed.length,
      data: { deleted, failed },
    })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

function collectFakeFlacScanRoots(userId = null) {
  const roots = []
  for (const p of (userId ? getMusicPathsForUser(userId) : getMusicPaths()) || []) {
    if (p) roots.push(path.resolve(p))
  }
  try {
    const dl = getDownloadSavePath(userId)
    if (dl) roots.push(path.resolve(dl))
  } catch {}
  const seen = new Set()
  const out = []
  for (const r of roots) {
    const key = r.replace(/\\/g, '/').toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(r)
  }
  return out
}

/** 扫描音乐库 / 下载目录中扩展名为 .flac、但文件头不符（或过小）的伪无损 */
libraryRouter.post('/scan-fake-flac', async (req, res) => {
  try {
    const dirRaw = String(req.body?.dirPath || '').trim()
    let roots = collectFakeFlacScanRoots(req.user?.id)
    if (dirRaw) {
      const resolved = path.resolve(dirRaw)
      if (!fs.existsSync(resolved)) {
        return res.status(400).json({ error: `目录不存在：${dirRaw}` })
      }
      const under = roots.some((root) => {
        const a = resolved.replace(/\\/g, '/').toLowerCase()
        const b = root.replace(/\\/g, '/').toLowerCase()
        return a === b || a.startsWith(`${b}/`)
      })
      if (!under) {
        return res.status(400).json({ error: '目录不在已配置的音乐库/下载路径内' })
      }
      roots = [resolved]
    }
    if (!roots.length) {
      return res.status(400).json({ error: '请先在设置中配置音乐库路径' })
    }

    let scanned = 0
    const fakes = []
    for (const root of roots) {
      if (!fs.existsSync(root)) continue
      const files = (await listAudioFilesDbFirst(root)).filePaths
      for (const fp of files) {
        if (path.extname(fp).toLowerCase() !== '.flac') continue
        scanned += 1
        const info = inspectFakeFlacFile(fp)
        if (!info.fake) continue
        fakes.push({
          filePath: fp,
          fileName: path.basename(fp),
          kind: info.kind,
          size: info.size,
          reason: info.reason,
          suggestedExt: info.suggestedExt,
          issue: info.issue,
        })
        if (fakes.length >= 500) break
      }
      if (fakes.length >= 500) break
    }

    res.json({
      ok: true,
      data: {
        scanned,
        fakeCount: fakes.length,
        truncated: fakes.length >= 500,
        files: fakes,
      },
    })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

const AUDIO_RENAME_EXTS = new Set(['.mp3', '.flac', '.wav', '.ape', '.ogg', '.m4a', '.aac', '.wma', '.dsf', '.dff'])

function sanitizeAudioFileName(raw, fallbackExt = '.mp3') {
  let name = String(raw || '').trim()
  name = path.basename(name.replace(/\\/g, '/'))
  name = name
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/[. ]+$/g, '')
    .trim()
  if (!name) return null
  let ext = path.extname(name).toLowerCase()
  let base = ext ? name.slice(0, -ext.length) : name
  base = base.replace(/[. ]+$/g, '').trim()
  if (!base) return null
  if (!ext || !AUDIO_RENAME_EXTS.has(ext)) {
    const fb = String(fallbackExt || '.mp3').toLowerCase()
    ext = AUDIO_RENAME_EXTS.has(fb) ? fb : '.mp3'
  }
  return `${base}${ext}`.slice(0, 200)
}

/** 重命名音乐库/下载目录内的音频文件（仅改文件名，不移动目录） */
libraryRouter.post('/rename-file', (req, res) => {
  try {
    const filePath = String(req.body?.filePath || '').trim()
    const newNameRaw = String(req.body?.newName || req.body?.fileName || '').trim()
    if (!filePath) return res.status(400).json({ error: '请指定文件' })
    if (!newNameRaw) return res.status(400).json({ error: '请输入新文件名' })
    if (!isAllowedMediaPath(filePath, { userId: req.user?.id })) {
      return res.status(403).json({ error: '路径不在允许的音乐库/下载目录内' })
    }

    const resolved = path.resolve(filePath)
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
      return res.status(404).json({ error: '文件不存在' })
    }

    const oldExt = path.extname(resolved).toLowerCase() || '.mp3'
    const safeName = sanitizeAudioFileName(newNameRaw, oldExt)
    if (!safeName) return res.status(400).json({ error: '文件名无效' })

    const dir = path.dirname(resolved)
    const dest = path.resolve(dir, safeName)
    if (path.dirname(dest) !== dir) {
      return res.status(400).json({ error: '不允许改变文件所在目录' })
    }
    if (!isAllowedMediaPath(dest, { allowMissing: true, userId: req.user?.id })) {
      return res.status(403).json({ error: '目标路径不在允许的音乐库/下载目录内' })
    }

    const samePath = dest.replace(/\\/g, '/').toLowerCase() === resolved.replace(/\\/g, '/').toLowerCase()
    if (samePath) {
      return res.json({
        ok: true,
        data: {
          from: resolved,
          to: resolved,
          fileName: path.basename(resolved),
          unchanged: true,
        },
      })
    }
    if (fs.existsSync(dest)) {
      return res.status(409).json({ error: `目标已存在：${safeName}` })
    }

    fs.renameSync(resolved, dest)
    const renamedInCache = renameCachePath(resolved, dest)
    if (!renamedInCache) {
      removeCachePaths([resolved])
      try {
        const st = fs.statSync(dest)
        const parsed = parseFilename(path.basename(dest))
        upsertCacheEntry(dest, st.mtimeMs || 0, st.size || 0, {
          fileName: path.basename(dest),
          parsedTitle: parsed.title,
          parsedArtist: parsed.artist,
          title: parsed.title,
          artist: parsed.artist,
          format: path.extname(dest).replace(/^\./, '').toLowerCase(),
        })
      } catch {}
    }
    notifyLibraryRemoved([resolved], { reason: 'rename' })
    notifyLibraryChanged([dest], { reason: 'rename' })

    res.json({
      ok: true,
      data: {
        from: resolved,
        to: dest,
        fileName: path.basename(dest),
        unchanged: false,
      },
    })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

/** 读取用户库数据：歌单、收藏、最近播放
 *  ?sinceRevision=N — 若服务端 revision 未变，返回 unchanged:true（省流量）
 *  If-None-Match / ETag 同理
 */
libraryRouter.get('/user-data', (req, res) => {
  try {
    const data = getLibraryUserData(req.user.id)
    const rev = Number(data.revision) || 0
    const etag = `W/"user-data-${rev}"`
    res.setHeader('ETag', etag)
    res.setHeader('Cache-Control', 'private, no-cache')

    const sinceRaw = req.query.sinceRevision
    const since = sinceRaw !== undefined && sinceRaw !== '' ? Number(sinceRaw) : NaN
    const inm = String(req.headers['if-none-match'] || '').trim()
    if ((Number.isFinite(since) && since === rev) || (inm && inm === etag)) {
      if (inm && inm === etag) return res.status(304).end()
      return res.json({ ok: true, unchanged: true, revision: rev })
    }

    res.json({ ok: true, data, unchanged: false })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

/** 保存用户库数据（可部分更新）
 *  冲突检测（任选其一）：
 *  - baseRevision：必须等于服务端当前 revision，否则 409
 *  - revision：作为「期望写入的新版本」；若 ≤ 服务端当前 revision 则 409
 *  409 响应带上服务端当前 data，便于客户端三路合并
 */
libraryRouter.put('/user-data', (req, res) => {
  try {
    const {
      playlists,
      favorites,
      favoriteAlbums,
      favoriteArtists,
      recentPlays,
      playStats,
      revision,
      baseRevision,
    } = req.body || {}
    if (playlists !== undefined && !Array.isArray(playlists)) {
      return res.status(400).json({ error: 'playlists 必须是数组' })
    }
    if (favorites !== undefined && !Array.isArray(favorites)) {
      return res.status(400).json({ error: 'favorites 必须是数组' })
    }
    if (favoriteAlbums !== undefined && !Array.isArray(favoriteAlbums)) {
      return res.status(400).json({ error: 'favoriteAlbums 必须是数组' })
    }
    if (favoriteArtists !== undefined && !Array.isArray(favoriteArtists)) {
      return res.status(400).json({ error: 'favoriteArtists 必须是数组' })
    }
    if (recentPlays !== undefined && !Array.isArray(recentPlays)) {
      return res.status(400).json({ error: 'recentPlays 必须是数组' })
    }
    if (playStats !== undefined && !Array.isArray(playStats)) {
      return res.status(400).json({ error: 'playStats 必须是数组' })
    }

    const current = getLibraryUserData(req.user.id)
    const serverRev = Number(current.revision) || 0
    const hasBase = baseRevision !== undefined && baseRevision !== null && baseRevision !== ''
    const hasRev = revision !== undefined && revision !== null && revision !== ''

    if (hasBase) {
      const base = Number(baseRevision)
      if (!Number.isFinite(base) || base !== serverRev) {
        return res.status(409).json({
          ok: false,
          error: 'user-data revision 冲突',
          code: 'REVISION_CONFLICT',
          serverRevision: serverRev,
          baseRevision: Number.isFinite(base) ? base : baseRevision,
          data: current,
        })
      }
    } else if (hasRev) {
      const nextRev = Number(revision)
      if (!Number.isFinite(nextRev) || nextRev <= serverRev) {
        return res.status(409).json({
          ok: false,
          error: 'user-data revision 冲突（需大于服务端当前 revision）',
          code: 'REVISION_CONFLICT',
          serverRevision: serverRev,
          clientRevision: Number.isFinite(nextRev) ? nextRev : revision,
          data: current,
        })
      }
    }

    const nextRevision = hasRev
      ? Number(revision)
      : (hasBase ? serverRev + 1 : serverRev)

    setLibraryUserData(req.user.id, {
      playlists,
      favorites,
      favoriteAlbums,
      favoriteArtists,
      recentPlays,
      playStats,
      revision: (hasRev || hasBase) ? nextRevision : undefined,
    })
    notifyLibraryUserDataChanged(req.user.id, { revision: (hasRev || hasBase) ? nextRevision : serverRev })
    const saved = getLibraryUserData(req.user.id)
    res.json({ ok: true, revision: saved.revision, data: saved })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

/**
 * 在线搜索结果对照本地库：只读 library_index（不整盘扫）。
 * body: { songs: [{ key?, id?, name, singer }] }
 * 返回: { matches: { [key]: { paths, path } } }
 */
libraryRouter.post('/match-online', (req, res) => {
  try {
    const raw = Array.isArray(req.body?.songs) ? req.body.songs : []
    const songs = raw.slice(0, 120)
    const userId = req.user?.id || null
    const roots = getUserAccessibleRoots(userId)
    const matches = {}
    for (let i = 0; i < songs.length; i++) {
      const song = songs[i] || {}
      const name = String(song.name || song.title || '').trim()
      const singer = String(song.singer || song.artist || '').trim()
      if (!name) continue
      const key = String(song.key || song.id || `${name}::${singer}::${i}`)
      const paths = findIndexedExistingForDownload(
        { name, singer },
        // 在线匹配是只读预览：library_index 已在扫描时 stat 确认存在，无需再次
        // 对网盘慢挂载逐个 stat（否则 120 首 × N 路径的 FUSE stat 会卡死主线程）。
        { userId, roots, verifyOnDisk: false },
      )
      if (!paths.length) continue
      matches[key] = {
        paths,
        path: paths[0],
        count: paths.length,
      }
    }
    res.json({ ok: true, matches, checked: songs.length })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

/** 同曲判定工具：供客户端校验/合并跨平台同曲 */
libraryRouter.post('/match-same-song', (req, res) => {
  try {
    const { a, b, tracks } = req.body || {}
    if (Array.isArray(tracks)) {
      const deduped = dedupeSameSongs(tracks)
      return res.json({
        ok: true,
        count: tracks.length,
        dedupedCount: deduped.length,
        tracks: deduped,
      })
    }
    if (!a || !b) {
      return res.status(400).json({ error: '请提供 a/b 两首曲目，或 tracks 数组' })
    }
    const same = isSameSongIdentity(a, b)
    res.json({
      ok: true,
      same,
      indexInA: findSameSongIndex([a], b),
    })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

/** 读取用户自定义歌单（兼容旧接口） */
libraryRouter.get('/playlists', (req, res) => {
  try {
    const data = getCustomPlaylists(req.user.id)
    res.json({ ok: true, data })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

/** 保存用户自定义歌单（兼容旧接口） */
libraryRouter.put('/playlists', (req, res) => {
  try {
    const { playlists } = req.body
    if (!Array.isArray(playlists)) {
      return res.status(400).json({ error: '请提供歌单数组' })
    }
    setCustomPlaylists(req.user.id, playlists)
    notifyLibraryUserDataChanged(req.user.id)
    res.json({ ok: true })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

/** 目录目标：允许音乐库根的子目录或外部目录；禁止根目录/音乐库根/音乐库根的上层目录 */
function assertOrganizeTargetAllowed(targetDir, userId = null) {
  if (!targetDir || typeof targetDir !== 'string') {
    throw new Error('请填写整理的目标目录')
  }
  const resolved = path.resolve(String(targetDir).trim())
  const fsRoot = path.parse(resolved).root
  if (resolved === fsRoot) {
    throw new Error('目标目录不能是文件系统根目录')
  }
  const musicDirs = (userId ? getMusicPathsForUser(userId) : getMusicPaths()).filter(Boolean)
  for (const dir of musicDirs) {
    const base = path.resolve(dir)
    // 目标是音乐库根的上层目录 → 会把全部文件视为"已在目录内"，且可能越权扫全盘
    if (base.startsWith(resolved + path.sep)) {
      throw new Error('目标目录不能是音乐库目录的上层目录')
    }
  }
  // 目标目录等于某音乐库根（含整理成功后自动加入音乐库的目标目录）是允许的：
  // 整理是文件级移动，已在目标目录内的文件由 resolveOrganizeFiles/skip 单独判断（"已在目标目录内"），不会误整。
  return resolved
}

/** 移动文件：同文件系统用 rename；跨文件系统(EXDEV)时退化为复制+删除 */
function moveFile(src, dest) {
  try {
    fs.renameSync(src, dest)
  } catch (e) {
    if (e?.code === 'EXDEV') {
      fs.copyFileSync(src, dest)
      fs.unlinkSync(src)
    } else {
      throw e
    }
  }
}

/** 整理后清理空源目录：向上删除空文件夹，但不碰音乐库根 / 下载根 / 目标目录 */
function pruneEmptyDirsAfterOrganize(movedFromPaths, targetDir, userId = null) {
  const stopRoots = new Set()
  for (const p of (userId ? getMusicPathsForUser(userId) : getMusicPaths())) {
    try { if (p) stopRoots.add(resolveReal(p)) } catch {}
  }
  try {
    const dl = getDownloadSavePath(userId)
    if (dl) stopRoots.add(resolveReal(dl))
  } catch {}
  try {
    if (targetDir) stopRoots.add(resolveReal(targetDir))
  } catch {}

  const candidates = [...new Set(
    (movedFromPaths || [])
      .map((p) => {
        try { return path.dirname(path.resolve(String(p))) } catch { return '' }
      })
      .filter(Boolean),
  )].sort((a, b) => b.length - a.length)

  let removed = 0
  for (const start of candidates) {
    let dir = start
    while (dir) {
      let real = ''
      try { real = resolveReal(dir) } catch { break }
      if (!real || stopRoots.has(real)) break
      if (!isAllowedMediaPath(dir, { userId, allowMissing: true })) break
      try {
        if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) break
        const entries = fs.readdirSync(dir)
        if (entries.length > 0) break
        fs.rmdirSync(dir)
        removed += 1
        const parent = path.dirname(dir)
        if (!parent || parent === dir) break
        dir = parent
      } catch {
        break
      }
    }
  }
  return removed
}

/** 解析整理范围，返回待整理的文件路径数组 */
async function resolveOrganizeFiles(body = {}, userId = null) {
  const mode = body.scope || 'all' // all | files | dir
  const input = body.filePaths || body.files
  const userDirs = userId ? getMusicPathsForUser(userId) : getMusicPaths()

  if (mode === 'files') {
    const list = Array.isArray(input) ? input : []
    if (!list.length) throw new Error('请选择要整理的文件')
    const seen = new Set()
    const out = []
    for (const p of list) {
      if (!p) continue
      const full = path.resolve(String(p))
      if (seen.has(full)) continue
      seen.add(full)
      if (!isAllowedMediaPath(full, { userId })) continue
      if (fs.existsSync(full) && fs.statSync(full).isFile()) out.push(full)
    }
    if (!out.length) throw new Error('所选文件均不存在或不在你的音乐库路径内')
    return out
  }

  if (mode === 'dir') {
    const dir = String(body.dir || body.dirPath || '').trim()
    if (!dir) throw new Error('请选择要整理的文件夹')
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
      throw new Error(`文件夹不存在：${dir}`)
    }
    if (!isPathUnderMusicDirs(dir, userDirs) && !isAllowedMediaPath(dir, { userId, allowMissing: true })) {
      throw new Error('该文件夹不在你的音乐库路径内')
    }
    // 统一走 DB 优先快路径：库内目录零 readdir，未覆盖才进 worker 真扫描
    return (await listAudioFilesDbFirst(dir)).filePaths
  }

  // all / 默认：当前用户生效音乐库
  const tracks = getAllCachedTracks(userDirs) || []
  const out = []
  const seen = new Set()
  for (const t of tracks) {
    const p = t?.filePath
    if (!p || seen.has(p)) continue
    seen.add(p)
    out.push(p)
  }
  return out
}

/** 整理音乐库：迁移到 目标目录/专辑艺术家(或歌手)/专辑/文件 */
libraryRouter.post('/organize', async (req, res) => {
  try {
    const userId = req.user?.id
    const rawDir = req.body?.targetDir
    const targetDir = assertOrganizeTargetAllowed(rawDir, userId)

    const artistMode = String(req.body?.artistMode || '').trim() === 'various' ? 'various' : 'primary'
    // 归类结构：auto=跟随下载设置（pinyin 时按 A-Z/歌手/专辑），fixed=歌手/专辑，pinyin=强制拼音归类
    const groupModeRaw = String(req.body?.groupMode || 'auto').trim()
    const groupMode = ['fixed', 'pinyin'].includes(groupModeRaw) ? groupModeRaw : 'auto'
    const userSettings = getUserSettings(userId)

    const srcPaths = await resolveOrganizeFiles(req.body || {}, userId)
    if (!srcPaths.length) {
      return res.status(400).json({ error: '音乐库为空，无可整理的歌曲' })
    }

    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true })
    }

    // 是否已位于目标目录下（跳过重复整理）
    const targetReal = resolveReal(targetDir).replace(/[\\/]+$/, '')

    // 路径 → 缓存曲目（含 albumArtist/artist/album）；未命中则按文件名兜底
    const userDirs = getMusicPathsForUser(userId)
    const tracksByPath = new Map(
      (getAllCachedTracks(userDirs) || []).map((t) => [path.resolve(t.filePath || ''), t]),
    )

    const moved = []
    const failed = []
    const skipped = []

    for (const src of srcPaths) {
      if (!src || !fs.existsSync(src)) {
        skipped.push({ filePath: src, reason: '文件不存在' })
        continue
      }
      const srcReal = resolveReal(src)
      if (srcReal.startsWith(targetReal + path.sep)) {
        skipped.push({ filePath: src, reason: '已在目标目录内' })
        continue
      }
      if (!isAllowedMediaPath(src, { userId })) {
        failed.push({ filePath: src, error: '路径不在允许的音乐库/下载目录内' })
        continue
      }

      const cached = tracksByPath.get(path.resolve(src)) || {}
      const { segments, initialDir, artistDir, albumDir, groupMode: resolvedMode } =
        resolveOrganizeDestSegments(cached, { artistMode, groupMode }, userSettings)
      const albumFolder = path.join(targetDir, ...segments)
      const srcExt = path.extname(src).toLowerCase()
      const fileName = safeBaseName(path.basename(src, srcExt)) + srcExt
      let dest = path.join(albumFolder, fileName)

      // 处理文件名冲突：与源相同则跳过；已存在则追加序号
      if (resolveReal(src) === resolveReal(dest) && path.dirname(srcReal) === albumFolder) {
        skipped.push({ filePath: src, reason: '已在对应专辑目录' })
        continue
      }

      let n = 1
      while (fs.existsSync(dest) && resolveReal(dest) !== resolveReal(src)) {
        dest = path.join(albumFolder, `${safeBaseName(path.basename(src, srcExt))} (${n})${srcExt}`)
        n++
      }

      try {
        fs.mkdirSync(albumFolder, { recursive: true })
        moveFile(src, dest)
        moved.push({ from: src, to: dest, artist: artistDir, album: albumDir, initial: initialDir })
      } catch (e) {
        failed.push({ filePath: src, error: e.message || '迁移失败' })
      }
    }

    // 更新缓存：旧路径移除，新路径加入待扫描
    let cleanedDirs = 0
    if (moved.length) {
      removeCachePaths(moved.map((m) => m.from))
      const pending = moved
        .filter((m) => fs.existsSync(m.to))
        .map((m) => ({ filePath: m.to, mtime: 0, size: 0 }))
      if (pending.length) {
        try {
          await scanBatchAndCache(pending)
        } catch {}
      }
      // 目标目录不在已配置音乐库内时，自动加入当前用户的扫描列表
      try {
        const roots = getMusicPathsForUser(userId)
        if (!roots.some((p) => resolveReal(p) === resolveReal(targetDir))) {
          if (getEffectivePathsMode(userId) === 'personal') {
            addPersonalMusicPath(userId, targetDir)
          } else if (req.user?.role === 'admin') {
            addMusicPath(targetDir)
          }
        }
      } catch {}
      try {
        cleanedDirs = pruneEmptyDirsAfterOrganize(moved.map((m) => m.from), targetDir, userId)
      } catch {}
      notifyLibraryRemoved(moved.map((m) => m.from), { reason: 'organize' })
      notifyLibraryChanged(moved.map((m) => m.to), { reason: 'organize' })
    }

    res.json({
      ok: true,
      data: {
        targetDir,
        groupMode: resolveOrganizeGroupMode(groupMode, userSettings),
        moved: moved.length,
        failed: failed.length,
        skipped: skipped.length,
        cleanedDirs,
        movedList: moved,
        failedList: failed,
        skippedList: skipped,
        artists: [...new Set(moved.map((m) => m.artist))].length,
        albums: [...new Set(moved.map((m) => `${m.artist}/${m.album}`))].length,
      },
    })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})
