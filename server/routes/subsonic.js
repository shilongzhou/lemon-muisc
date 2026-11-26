import { Router } from 'express'
import fs from 'fs'
import path from 'path'
import { authenticateSubsonic } from '../utils/subsonicAuth.js'
import {
  SUBSONIC_API_VERSION,
  SUBSONIC_OPEN_EXTENSIONS,
  sendSubsonicError,
  sendSubsonicOk,
} from '../utils/subsonicResponse.js'
import {
  coverPathForId,
  getAlbumDetail,
  getArtistDetail,
  getSongDetail,
  indexesForUser,
  listAlbums,
  listMusicFolders,
  randomSongs,
  resolveFolder,
  searchLibrary,
  toChildSong,
  userMusicDirs,
} from '../utils/subsonicCatalog.js'
import {
  getTrackById,
} from '../utils/libraryCache.js'
import { isAllowedMediaPath, mapToContainerPath } from '../utils/filePaths.js'
import { parseByteRange } from '../utils/range.js'
import { detectImageMime } from '../utils/fetchPic.js'
import {
  buildLocalCoverCacheKey,
  getCachedCover,
  setCachedCover,
} from '../utils/coverCache.js'
import { readEmbeddedCover } from '../meta.js'
import { getLibraryUserData, setLibraryUserData } from '../utils/libraryUserData.js'
import {
  parsePlaylistId,
  playlistIdOf,
  trackIdOf,
} from '../utils/subsonicIds.js'
import { findLyricsByArtistTitle, lyricsListForSongId } from '../utils/subsonicLyrics.js'
import { recordSubsonicClient } from '../utils/featureUsage.js'
import { getAppVersion } from '../utils/version.js'

export const subsonicRouter = Router()

function mergeParams(req) {
  return { ...req.query, ...req.body }
}

function actionName(req) {
  const raw = String(req.params.action || '').replace(/\.view$/i, '')
  return raw
}

function requireAuth(req, res) {
  const params = mergeParams(req)
  req.subsonicFormat = String(params.f || 'xml').toLowerCase()
  if (!params.v) {
    sendSubsonicError(res, req, 10, 'Required parameter is missing: v')
    return null
  }
  if (!params.c) {
    sendSubsonicError(res, req, 10, 'Required parameter is missing: c')
    return null
  }
  const auth = authenticateSubsonic(params)
  if (!auth.ok) {
    sendSubsonicError(res, req, auth.code, auth.message)
    return null
  }
  req.user = auth.user
  req.authUser = auth.authUser
  try {
    recordSubsonicClient(auth.user?.id)
  } catch {
    // 统计失败不影响业务
  }
  return auth
}

function pipeLocalFile(res, filePath, { start = 0, end } = {}) {
  const options = end != null
    ? { start, end, highWaterMark: 256 * 1024 }
    : { highWaterMark: 256 * 1024 }
  const stream = fs.createReadStream(filePath, options)
  stream.on('error', () => {
    if (!res.headersSent) res.status(500).end()
    else try { res.destroy() } catch {}
  })
  res.on('close', () => {
    if (!stream.destroyed) stream.destroy()
  })
  stream.pipe(res)
}

function streamLocalFile(req, res, filePath) {
  const resolved = path.resolve(mapToContainerPath(filePath) || filePath)
  const exists = fs.existsSync(resolved) ? resolved : path.resolve(filePath)
  if (!fs.existsSync(exists)) {
    return sendSubsonicError(res, req, 70, 'File not found')
  }
  const ext = path.extname(exists).toLowerCase()
  const mimeMap = {
    '.mp3': 'audio/mpeg',
    '.flac': 'audio/flac',
    '.m4a': 'audio/mp4',
    '.aac': 'audio/aac',
    '.ogg': 'audio/ogg',
    '.opus': 'audio/ogg',
    '.wav': 'audio/wav',
  }
  const mime = mimeMap[ext] || 'application/octet-stream'
  const stat = fs.statSync(exists)
  const total = stat.size
  const range = req.headers.range
  res.setHeader('Accept-Ranges', 'bytes')
  res.setHeader('Content-Type', mime)
  res.setHeader('Cache-Control', 'private, max-age=3600')
  if (req.method === 'HEAD') {
    res.setHeader('Content-Length', total)
    return res.status(200).end()
  }
  if (range) {
    const parsed = parseByteRange(range, total)
    if (!parsed) {
      res.setHeader('Content-Range', `bytes */${total}`)
      return res.status(416).end()
    }
    const { start, end } = parsed
    res.status(206)
    res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`)
    res.setHeader('Content-Length', end - start + 1)
    return pipeLocalFile(res, exists, { start, end })
  }
  res.setHeader('Content-Length', total)
  return pipeLocalFile(res, exists)
}

function playlistSongs(userId, playlist) {
  const dirs = userMusicDirs(userId)
  const tracks = []
  for (const item of playlist?.tracks || playlist?.songs || []) {
    const id = item?.trackId || item?.id || item?.songId
    if (!id) continue
    const track = getTrackById(id, dirs)
    if (track) tracks.push(toChildSong(track))
  }
  return tracks
}

function toSubsonicPlaylist(userId, pl, { includeSongs = false } = {}) {
  const songs = includeSongs ? playlistSongs(userId, pl) : []
  return {
    id: playlistIdOf(pl.id),
    name: pl.name || '未命名歌单',
    comment: pl.comment || '',
    owner: '',
    public: false,
    songCount: includeSongs ? songs.length : (pl.tracks?.length || pl.songs?.length || 0),
    duration: songs.reduce((n, s) => n + (Number(s.duration) || 0), 0) || undefined,
    created: pl.createdAt ? new Date(pl.createdAt).toISOString() : undefined,
    changed: pl.updatedAt ? new Date(pl.updatedAt).toISOString() : undefined,
    coverArt: songs[0]?.coverArt,
    entry: includeSongs ? songs : undefined,
  }
}

const handlers = {
  ping(req, res) {
    return sendSubsonicOk(res, req, {})
  },

  getLicense(req, res) {
    return sendSubsonicOk(res, req, {
      license: {
        valid: true,
        email: 'lemon@local',
        licenseExpires: '2099-12-31T23:59:59Z',
      },
    })
  },

  getOpenSubsonicExtensions(req, res) {
    // JSON 客户端期望数组；XML 也用同结构由构建器展开
    return sendSubsonicOk(res, req, {
      openSubsonicExtensions: SUBSONIC_OPEN_EXTENSIONS.map((ext) => ({
        name: ext.name,
        versions: ext.versions,
      })),
    })
  },

  getMusicFolders(req, res) {
    const folders = listMusicFolders(req.user.id)
    return sendSubsonicOk(res, req, {
      musicFolders: {
        musicFolder: folders,
      },
    })
  },

  getIndexes(req, res) {
    const params = mergeParams(req)
    const indexes = indexesForUser(req.user.id, { musicFolderId: params.musicFolderId })
    return sendSubsonicOk(res, req, {
      indexes: {
        lastModified: indexes.lastModified,
        ignoredArticles: indexes.ignoredArticles,
        index: indexes.index,
      },
    })
  },

  getArtists(req, res) {
    const indexes = indexesForUser(req.user.id)
    return sendSubsonicOk(res, req, {
      artists: {
        ignoredArticles: indexes.ignoredArticles,
        index: indexes.index,
      },
    })
  },

  getArtist(req, res) {
    const id = String(mergeParams(req).id || '')
    const artist = getArtistDetail(req.user.id, id)
    if (!artist) return sendSubsonicError(res, req, 70, 'Artist not found')
    return sendSubsonicOk(res, req, { artist })
  },

  getAlbum(req, res) {
    const id = String(mergeParams(req).id || '')
    const album = getAlbumDetail(req.user.id, id)
    if (!album) return sendSubsonicError(res, req, 70, 'Album not found')
    return sendSubsonicOk(res, req, { album })
  },

  getSong(req, res) {
    const id = String(mergeParams(req).id || '')
    const song = getSongDetail(req.user.id, id)
    if (!song) return sendSubsonicError(res, req, 70, 'Song not found')
    return sendSubsonicOk(res, req, { song })
  },

  getAlbumList(req, res) {
    return handlers.getAlbumList2(req, res, 'albumList')
  },

  getAlbumList2(req, res, rootKey = 'albumList2') {
    const params = mergeParams(req)
    const albums = listAlbums(req.user.id, {
      type: params.type || 'newest',
      size: params.size,
      offset: params.offset,
      fromYear: params.fromYear,
      toYear: params.toYear,
      genre: params.genre,
    })
    return sendSubsonicOk(res, req, {
      [rootKey]: { album: albums },
    })
  },

  getMusicDirectory(req, res) {
    const id = String(mergeParams(req).id || '')
    if (id.startsWith('fo-')) {
      const folder = resolveFolder(req.user.id, id)
      if (!folder) return sendSubsonicError(res, req, 70, 'Directory not found')
      const indexes = indexesForUser(req.user.id, { musicFolderId: id })
      const children = indexes.index.flatMap((idx) => (idx.artist || []).map((a) => ({
        id: a.id,
        parent: id,
        isDir: true,
        title: a.name,
        artist: a.name,
        coverArt: a.coverArt,
        mediaType: 'artist',
      })))
      return sendSubsonicOk(res, req, {
        directory: {
          id,
          name: folder.name,
          child: children,
        },
      })
    }
    if (id.startsWith('ar-')) {
      const artist = getArtistDetail(req.user.id, id)
      if (!artist) return sendSubsonicError(res, req, 70, 'Directory not found')
      return sendSubsonicOk(res, req, {
        directory: {
          id,
          name: artist.name,
          child: (artist.album || []).map((a) => ({
            id: a.id,
            parent: id,
            isDir: true,
            title: a.name,
            album: a.name,
            artist: a.artist,
            coverArt: a.coverArt,
            mediaType: 'album',
          })),
        },
      })
    }
    if (id.startsWith('al-')) {
      const album = getAlbumDetail(req.user.id, id)
      if (!album) return sendSubsonicError(res, req, 70, 'Directory not found')
      return sendSubsonicOk(res, req, {
        directory: {
          id,
          parent: album.artistId,
          name: album.name,
          child: album.song || [],
        },
      })
    }
    // treat as song parent album fallback
    const song = getSongDetail(req.user.id, id)
    if (song?.albumId) {
      const album = getAlbumDetail(req.user.id, song.albumId)
      if (album) {
        return sendSubsonicOk(res, req, {
          directory: {
            id: album.id,
            parent: album.artistId,
            name: album.name,
            child: album.song || [],
          },
        })
      }
    }
    return sendSubsonicError(res, req, 70, 'Directory not found')
  },

  search2(req, res) {
    return handlers.search3(req, res, 'searchResult2')
  },

  search3(req, res, rootKey = 'searchResult3') {
    const params = mergeParams(req)
    // OpenSubsonic：空 query 须返回全库，客户端用此实现「全部歌曲」/离线同步
    const result = searchLibrary(req.user.id, {
      query: params.query ?? params.q ?? '',
      artistCount: params.artistCount != null ? Number(params.artistCount) : 20,
      albumCount: params.albumCount != null ? Number(params.albumCount) : 20,
      songCount: params.songCount != null ? Number(params.songCount) : 20,
      artistOffset: Number(params.artistOffset) || 0,
      albumOffset: Number(params.albumOffset) || 0,
      songOffset: Number(params.songOffset) || 0,
      musicFolderId: params.musicFolderId,
    })
    return sendSubsonicOk(res, req, {
      [rootKey]: result,
    })
  },

  getRandomSongs(req, res) {
    const params = mergeParams(req)
    const songs = randomSongs(req.user.id, {
      size: params.size,
      genre: params.genre,
      fromYear: params.fromYear,
      toYear: params.toYear,
    })
    return sendSubsonicOk(res, req, {
      randomSongs: { song: songs },
    })
  },

  stream(req, res) {
    const id = String(mergeParams(req).id || '')
    const track = getTrackById(id, userMusicDirs(req.user.id))
    if (!track?.filePath) return sendSubsonicError(res, req, 70, 'Song not found')
    if (!isAllowedMediaPath(track.filePath, { userId: req.user.id, allowMissing: true })) {
      return sendSubsonicError(res, req, 50, 'Permission denied')
    }
    return streamLocalFile(req, res, track.filePath)
  },

  download(req, res) {
    return handlers.stream(req, res)
  },

  async getCoverArt(req, res) {
    const id = String(mergeParams(req).id || '')
    const filePath = coverPathForId(req.user.id, id)
    if (!filePath || !isAllowedMediaPath(filePath, { userId: req.user.id })) {
      return res.status(404).end()
    }
    try {
      const cacheKey = buildLocalCoverCacheKey(filePath)
      const cached = getCachedCover(cacheKey)
      if (cached?.buffer?.length) {
        res.set('Cache-Control', 'private, max-age=604800')
        res.type(cached.mime || detectImageMime(cached.buffer))
        return res.send(cached.buffer)
      }
      let mtimeMs = 0
      try { mtimeMs = fs.statSync(filePath).mtimeMs || 0 } catch {}
      const cover = await readEmbeddedCover(filePath)
      if (!cover?.buffer?.length) return res.status(404).end()
      const mime = cover.mime || detectImageMime(cover.buffer)
      setCachedCover(cacheKey, cover.buffer, mime, undefined, { sourceMtime: mtimeMs })
      res.set('Cache-Control', 'private, max-age=604800')
      res.type(mime)
      return res.send(cover.buffer)
    } catch {
      return res.status(404).end()
    }
  },

  getPlaylists(req, res) {
    const data = getLibraryUserData(req.user.id)
    const list = (data.playlists || []).map((pl) => toSubsonicPlaylist(req.user.id, pl, { includeSongs: false }))
    // 虚拟收藏歌单
    list.unshift({
      id: playlistIdOf('favorites'),
      name: '收藏',
      comment: 'Lemon favorites',
      owner: req.user.username,
      public: false,
      songCount: (data.favorites || []).length,
    })
    return sendSubsonicOk(res, req, {
      playlists: { playlist: list },
    })
  },

  getPlaylist(req, res) {
    const id = parsePlaylistId(mergeParams(req).id)
    const data = getLibraryUserData(req.user.id)
    if (id === 'favorites') {
      const dirs = userMusicDirs(req.user.id)
      const songs = []
      for (const fav of data.favorites || []) {
        const tid = fav.trackId || fav.id
        if (!tid) continue
        const track = getTrackById(tid, dirs)
        if (track) songs.push(toChildSong(track))
      }
      return sendSubsonicOk(res, req, {
        playlist: {
          id: playlistIdOf('favorites'),
          name: '收藏',
          songCount: songs.length,
          entry: songs,
        },
      })
    }
    const pl = (data.playlists || []).find((p) => String(p.id) === String(id))
    if (!pl) return sendSubsonicError(res, req, 70, 'Playlist not found')
    return sendSubsonicOk(res, req, {
      playlist: toSubsonicPlaylist(req.user.id, pl, { includeSongs: true }),
    })
  },

  createPlaylist(req, res) {
    const params = mergeParams(req)
    const name = String(params.name || '').trim() || '新歌单'
    const data = getLibraryUserData(req.user.id)
    const playlists = [...(data.playlists || [])]
    const songIds = [].concat(params.songId || []).filter(Boolean).map(String)
    const id = `pl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
    const pl = {
      id,
      name,
      tracks: songIds.map((trackId) => ({ trackId, id: trackId })),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }
    playlists.push(pl)
    setLibraryUserData(req.user.id, { playlists, revision: (data.revision || 0) + 1 })
    return sendSubsonicOk(res, req, {
      playlist: toSubsonicPlaylist(req.user.id, pl, { includeSongs: true }),
    })
  },

  updatePlaylist(req, res) {
    const params = mergeParams(req)
    const id = parsePlaylistId(params.playlistId || params.id)
    if (id === 'favorites') return sendSubsonicError(res, req, 50, 'Cannot modify favorites playlist this way')
    const data = getLibraryUserData(req.user.id)
    const playlists = [...(data.playlists || [])]
    const idx = playlists.findIndex((p) => String(p.id) === String(id))
    if (idx < 0) return sendSubsonicError(res, req, 70, 'Playlist not found')
    const pl = { ...playlists[idx] }
    if (params.name) pl.name = String(params.name)
    if (params.comment != null) pl.comment = String(params.comment)
    let tracks = [...(pl.tracks || [])]
    const toAdd = [].concat(params.songIdToAdd || []).filter(Boolean).map(String)
    for (const songId of toAdd) {
      if (!tracks.some((t) => String(t.trackId || t.id) === songId)) {
        tracks.push({ trackId: songId, id: songId })
      }
    }
    const toRemove = new Set(
      [].concat(params.songIndexToRemove || [])
        .map((n) => Number.parseInt(n, 10))
        .filter((n) => Number.isFinite(n)),
    )
    if (toRemove.size) {
      tracks = tracks.filter((_, i) => !toRemove.has(i))
    }
    pl.tracks = tracks
    pl.updatedAt = Date.now()
    playlists[idx] = pl
    setLibraryUserData(req.user.id, { playlists, revision: (data.revision || 0) + 1 })
    return sendSubsonicOk(res, req, {})
  },

  deletePlaylist(req, res) {
    const id = parsePlaylistId(mergeParams(req).id)
    if (id === 'favorites') return sendSubsonicError(res, req, 50, 'Cannot delete favorites playlist')
    const data = getLibraryUserData(req.user.id)
    const playlists = (data.playlists || []).filter((p) => String(p.id) !== String(id))
    setLibraryUserData(req.user.id, { playlists, revision: (data.revision || 0) + 1 })
    return sendSubsonicOk(res, req, {})
  },

  star(req, res) {
    const params = mergeParams(req)
    const ids = [].concat(params.id || []).filter(Boolean).map(String)
    if (!ids.length) return sendSubsonicOk(res, req, {})
    const data = getLibraryUserData(req.user.id)
    const favorites = [...(data.favorites || [])]
    const dirs = userMusicDirs(req.user.id)
    for (const id of ids) {
      if (favorites.some((f) => String(f.trackId || f.id) === id)) continue
      const track = getTrackById(id, dirs)
      favorites.unshift({
        trackId: id,
        id,
        name: track?.title || '',
        artist: track?.artist || '',
        album: track?.album || '',
        key: `local:${id}`,
        starredAt: Date.now(),
      })
    }
    setLibraryUserData(req.user.id, { favorites, revision: (data.revision || 0) + 1 })
    return sendSubsonicOk(res, req, {})
  },

  unstar(req, res) {
    const ids = new Set([].concat(mergeParams(req).id || []).filter(Boolean).map(String))
    if (!ids.size) return sendSubsonicOk(res, req, {})
    const data = getLibraryUserData(req.user.id)
    const favorites = (data.favorites || []).filter((f) => !ids.has(String(f.trackId || f.id)))
    setLibraryUserData(req.user.id, { favorites, revision: (data.revision || 0) + 1 })
    return sendSubsonicOk(res, req, {})
  },

  getStarred(req, res) {
    return handlers.getStarred2(req, res, 'starred')
  },

  getStarred2(req, res, rootKey = 'starred2') {
    const data = getLibraryUserData(req.user.id)
    const dirs = userMusicDirs(req.user.id)
    const songs = []
    for (const fav of data.favorites || []) {
      const id = fav.trackId || fav.id
      const track = id ? getTrackById(id, dirs) : null
      if (track) songs.push(toChildSong(track))
    }
    return sendSubsonicOk(res, req, {
      [rootKey]: { song: songs },
    })
  },

  scrobble(req, res) {
    const params = mergeParams(req)
    const id = String(params.id || '')
    if (!id) return sendSubsonicOk(res, req, {})
    const dirs = userMusicDirs(req.user.id)
    const track = getTrackById(id, dirs)
    if (!track) return sendSubsonicOk(res, req, {})
    const data = getLibraryUserData(req.user.id)
    const entry = {
      trackId: trackIdOf(track),
      id: trackIdOf(track),
      name: track.title || '',
      artist: track.artist || '',
      album: track.album || '',
      key: `local:${trackIdOf(track)}`,
      playedAt: Date.now(),
    }
    const recentPlays = [entry, ...(data.recentPlays || []).filter((x) => String(x.trackId || x.id) !== entry.trackId)].slice(0, 200)
    const playStats = [...(data.playStats || [])]
    const idx = playStats.findIndex((x) => String(x.trackId || x.id) === entry.trackId)
    if (idx >= 0) {
      playStats[idx] = {
        ...playStats[idx],
        playCount: (Number(playStats[idx].playCount) || 0) + 1,
        lastPlayedAt: Date.now(),
      }
    } else {
      playStats.unshift({ ...entry, playCount: 1, lastPlayedAt: Date.now() })
    }
    setLibraryUserData(req.user.id, {
      recentPlays,
      playStats: playStats.slice(0, 500),
      revision: (data.revision || 0) + 1,
    })
    return sendSubsonicOk(res, req, {})
  },

  getUser(req, res) {
    const u = req.user
    return sendSubsonicOk(res, req, {
      user: {
        username: u.username,
        email: u.email || '',
        adminRole: u.role === 'admin',
        settingsRole: true,
        downloadRole: true,
        uploadRole: false,
        playlistRole: true,
        coverArtRole: true,
        commentRole: false,
        podcastRole: false,
        streamRole: true,
        jukeboxRole: false,
        shareRole: false,
        videoConversionRole: false,
        folder: listMusicFolders(u.id).map((f) => f.id),
      },
    })
  },

  tokenInfo(req, res) {
    return sendSubsonicOk(res, req, {
      tokenInfo: {
        username: req.user.username,
      },
    })
  },

  /** 旧版按歌手+歌名取词（纯文本） */
  async getLyrics(req, res) {
    const params = mergeParams(req)
    const artist = String(params.artist || '').trim()
    const title = String(params.title || '').trim()
    const found = await findLyricsByArtistTitle(req.user.id, artist, title)
    return sendSubsonicOk(res, req, {
      lyrics: {
        artist: found?.artist || artist,
        title: found?.title || title,
        value: found?.value || '',
      },
    })
  },

  /**
   * OpenSubsonic：按曲目 ID 返回结构化歌词（内嵌 USLT/LYRICS + 同名 .lrc）
   * 流媒体不会改磁盘文件；客户端通过本接口拿到歌词，而不是从音频流里拆标签
   */
  async getLyricsBySongId(req, res) {
    const id = String(mergeParams(req).id || '').trim()
    if (!id) return sendSubsonicError(res, req, 10, 'Required parameter is missing: id')
    const result = await lyricsListForSongId(req.user.id, id)
    if (!result) return sendSubsonicError(res, req, 70, 'Song not found')
    return sendSubsonicOk(res, req, {
      lyricsList: {
        structuredLyrics: result.structuredLyrics,
      },
    })
  },
}

// 别名
handlers.getAlbumInfo = (req, res) => sendSubsonicOk(res, req, { albumInfo: {} })
handlers.getAlbumInfo2 = handlers.getAlbumInfo
handlers.getArtistInfo = (req, res) => sendSubsonicOk(res, req, { artistInfo: {} })
handlers.getArtistInfo2 = handlers.getArtistInfo
handlers.getGenres = (req, res) => sendSubsonicOk(res, req, { genres: { genre: [] } })
handlers.getScanStatus = (req, res) => sendSubsonicOk(res, req, {
  scanStatus: { scanning: false, count: 0 },
})

async function dispatch(req, res) {
  const action = actionName(req)
  req.subsonicFormat = String(mergeParams(req).f || 'xml').toLowerCase()

  // ping / getOpenSubsonicExtensions 也需要鉴权（Subsonic 惯例）
  if (!requireAuth(req, res)) return

  const handler = handlers[action]
  if (!handler) {
    return sendSubsonicError(res, req, 70, `Unknown action: ${action}`)
  }
  try {
    return await handler(req, res)
  } catch (e) {
    console.warn('[subsonic]', action, e?.message || e)
    return sendSubsonicError(res, req, 0, e?.message || 'Internal error')
  }
}

subsonicRouter.use((req, res, next) => {
  // 让客户端探测服务能力时看到版本头
  res.setHeader('X-Lemon-Subsonic', SUBSONIC_API_VERSION)
  res.setHeader('X-Lemon-Version', getAppVersion())
  next()
})

subsonicRouter.get('/:action', dispatch)
subsonicRouter.post('/:action', dispatch)
subsonicRouter.head('/:action', dispatch)
