import path from 'path'
import {
  getTrackById,
  lookupLibraryTrackByPath,
  queryAlbums,
  queryArtists,
  queryCachedTracks,
  queryGenres,
} from './libraryCache.js'
import { getMusicPathsForUser } from './filePaths.js'
import { getLibraryUserData, getRatingsMap } from './libraryUserData.js'
import {
  albumIdOf,
  artistIdOf,
  favoriteCoverUrl,
  folderIdOf,
  isOnlineArtistId,
  parseAlbumId,
  parseArtistId,
  parseFolderId,
  parseOnlineArtistId,
  resolveFavoriteNetworkAlbum,
  trackIdOf,
} from './subsonicIds.js'
import {
  findOnlineAlbumSnapshot,
  rememberOnlineAlbumSnapshotFromFav,
  toOnlineAlbum,
} from './subsonicOnline.js'
import { lookupArtistBioByName } from './artistBio.js'

export function userMusicDirs(userId) {
  return getMusicPathsForUser(userId).filter(Boolean)
}

function mimeOfFormat(format, filePath = '') {
  const ext = String(format || path.extname(filePath || '').slice(1) || '').toLowerCase()
  const map = {
    mp3: 'audio/mpeg',
    flac: 'audio/flac',
    m4a: 'audio/mp4',
    aac: 'audio/aac',
    ogg: 'audio/ogg',
    opus: 'audio/ogg',
    wav: 'audio/wav',
    aiff: 'audio/aiff',
    ape: 'audio/x-ape',
    dsf: 'audio/x-dsf',
    dff: 'audio/x-dff',
    wma: 'audio/x-ms-wma',
  }
  return map[ext] || 'application/octet-stream'
}

function suffixOf(track) {
  return String(track.format || path.extname(track.filePath || '').slice(1) || 'mp3').toLowerCase()
}

function libraryPath(filePath = '') {
  // 客户端更认正斜杠；绝对盘符路径保留，仅规范化分隔符
  return String(filePath || '').replace(/\\/g, '/')
}

export function toChildSong(track, { isDir = false } = {}) {
  const id = trackIdOf(track)
  const artist = track.artist || track.albumArtist || '未知艺术家'
  const album = track.album || '未知专辑'
  const title = track.title || track.fileName || path.basename(track.filePath || '') || '未知歌曲'
  const duration = Math.max(0, Math.round(Number(track.duration) || 0))
  const year = Number.parseInt(String(track.year || ''), 10)
  const trackNum = Number.parseInt(String(track.track || track.track_no || ''), 10)
  return {
    id,
    parent: albumIdOf(track.albumArtist || artist, album),
    // JSON 必须是 boolean；字符串 "false" 会被部分客户端当成目录 / 反序列化失败
    isDir: Boolean(isDir),
    title,
    album,
    artist,
    track: Number.isFinite(trackNum) ? trackNum : undefined,
    year: Number.isFinite(year) ? year : undefined,
    genre: track.genre || undefined,
    coverArt: id,
    size: Number(track.size) || undefined,
    contentType: mimeOfFormat(track.format, track.filePath),
    suffix: suffixOf(track),
    duration: duration || undefined,
    bitRate: undefined,
    path: libraryPath(track.filePath),
    isVideo: false,
    created: track.mtime ? new Date(track.mtime).toISOString() : undefined,
    albumId: albumIdOf(track.albumArtist || artist, album),
    artistId: artistIdOf(artist),
    type: 'music',
    mediaType: 'song',
  }
}

export function toArtist(item) {
  return {
    id: artistIdOf(item.name),
    name: item.name,
    coverArt: artistIdOf(item.name),
    albumCount: item.albumCount || 0,
    artistImageUrl: undefined,
  }
}

export function toAlbum(item) {
  const id = albumIdOf(item.artist, item.name)
  return {
    id,
    name: item.name,
    artist: item.artist,
    artistId: artistIdOf(item.artist),
    coverArt: id,
    songCount: item.trackCount || 0,
    duration: undefined,
    created: item.latestMtime ? new Date(item.latestMtime).toISOString() : undefined,
    year: Number.parseInt(String(item.year || ''), 10) || undefined,
    genre: item.genre || undefined,
  }
}

export function listAllArtists(userId) {
  const dirs = userMusicDirs(userId)
  const items = []
  let page = 1
  while (page < 100) {
    const chunk = queryArtists({ dirs, page, limit: 200, sort: 'name' })
    items.push(...chunk.items)
    if (items.length >= chunk.total || !chunk.items.length) break
    page += 1
  }
  return items
}

/** 给 Child / Album / Artist 挂上 userRating（有评分才写） */
export function withUserRatings(userId, items = []) {
  const ratings = getRatingsMap(userId)
  if (!items?.length || !Object.keys(ratings).length) return items || []
  return items.map((item) => {
    if (!item?.id) return item
    const rating = ratings[String(item.id)]
    if (!(rating >= 1 && rating <= 5)) return item
    return { ...item, userRating: rating }
  })
}

export function listGenres(userId) {
  const dirs = userMusicDirs(userId)
  const chunk = queryGenres({ dirs, page: 1, limit: 200, sort: 'name' })
  return (chunk.items || []).map((g) => ({
    value: g.name,
    songCount: g.trackCount || 0,
    albumCount: 0,
  }))
}

function starredAlbumsFromUser(userId) {
  const data = getLibraryUserData(userId)
  const out = []
  const seen = new Set()
  for (const fav of data.favoriteAlbums || []) {
    const id = String(fav?.id || '').trim()
    if (!id) continue
    let album = null

    // Web 收藏多为 net:source:albumId；Subsonic 必须输出 oa-，否则客户端当成本地专辑 → 无封面/无曲目
    const online = resolveFavoriteNetworkAlbum(fav)
    if (online) {
      const snap = findOnlineAlbumSnapshot(userId, online.subsonicId) || findOnlineAlbumSnapshot(userId, online.key) || {}
      const source = snap.source || online.source || ''
      const albumId = snap.albumId || online.albumId || ''
      const pickName = (...cands) => {
        for (const c of cands) {
          const s = String(c || '').trim()
          if (s && !s.startsWith('oa-') && !s.startsWith('net:') && s !== id && s !== online.subsonicId) return s
        }
        return ''
      }
      const name = pickName(snap.name, fav.name, fav.title, fav.albumName) || albumId || '网络专辑'
      const artist = pickName(snap.artist, fav.artist) || '未知艺术家'
      const cover = favoriteCoverUrl(snap) || favoriteCoverUrl(fav)
      album = toOnlineAlbum({
        source,
        albumId,
        name,
        artist,
        songCount: snap.songCount || fav.trackCount || fav.songCount || 0,
        year: snap.year || fav.year,
        img: cover,
        picUrl: cover,
      })
      if (!album) {
        album = {
          id: online.subsonicId,
          name,
          artist,
          coverArt: online.subsonicId,
          songCount: Number(fav.trackCount) || 0,
        }
      }
      rememberOnlineAlbumSnapshotFromFav(userId, {
        key: online.key,
        source,
        albumId,
        name,
        artist,
        img: cover,
        picUrl: cover,
        songCount: album.songCount || 0,
      })
    } else {
      const name = String(fav?.name || '').trim()
      const artist = String(fav?.artist || '').trim() || '未知艺术家'
      if (!name) continue
      album = id.startsWith('al-')
        ? (getAlbumDetail(userId, id) || toAlbum({ name, artist, trackCount: fav.trackCount || 0 }))
        : (getAlbumDetail(userId, albumIdOf(artist, name)) || toAlbum({ name, artist, trackCount: fav.trackCount || 0 }))
    }

    if (!album?.id || seen.has(album.id)) continue
    seen.add(album.id)
    out.push({
      ...album,
      starred: fav.addedAt || fav.starredAt
        ? new Date(fav.addedAt || fav.starredAt).toISOString()
        : undefined,
    })
  }
  return out
}

function frequentAlbumsFromPlays(userId, { size = 20, offset = 0 } = {}) {
  const data = getLibraryUserData(userId)
  const dirs = userMusicDirs(userId)
  const albumScore = new Map()
  for (const row of data.playStats || []) {
    const track = getTrackById(row.trackId || row.id, dirs) || getTrackById(row.trackId || row.id, null)
    const playCount = Number(row.playCount || row.count) || 0
    if (!track || playCount <= 0) continue
    const artist = track.albumArtist || track.artist || '未知艺术家'
    const album = track.album || '未知专辑'
    const id = albumIdOf(artist, album)
    const prev = albumScore.get(id) || { artist, album, score: 0, latest: 0 }
    prev.score += playCount
    prev.latest = Math.max(prev.latest, Number(row.lastPlayedAt || row.updatedAt) || 0)
    albumScore.set(id, prev)
  }
  const ranked = [...albumScore.values()]
    .sort((a, b) => b.score - a.score || b.latest - a.latest)
  const start = Math.max(0, Number(offset) || 0)
  const count = Math.min(500, Math.max(1, Number(size) || 20))
  return ranked.slice(start, start + count).map((a) => toAlbum({
    name: a.album,
    artist: a.artist,
    trackCount: 0,
    latestMtime: a.latest,
  }))
}

/** 从 recentPlays / favorites 条目解析本地曲（支持 trackId、local:路径、localPath） */
function resolvePlayRowTrack(row, dirs) {
  if (!row) return null
  const tid = String(row.trackId || row.id || '').trim()
  if (tid && !tid.includes(':') && !tid.startsWith('local')) {
    const byId = getTrackById(tid, dirs) || getTrackById(tid, null)
    if (byId) return byId
  }
  const key = String(row.key || '').trim()
  const pathHint = key.startsWith('local:')
    ? key.slice(6)
    : (row.localPath || row.filePath || (tid.startsWith('local:') ? tid.slice(6) : ''))
  if (pathHint) {
    const byPath = lookupLibraryTrackByPath(pathHint, dirs) || lookupLibraryTrackByPath(pathHint, null)
    if (byPath) return byPath
  }
  return null
}

/** 最近播放专辑：按 recentPlays 时间序去重，对齐 Subsonic type=recent */
function recentAlbumsFromPlays(userId, { size = 20, offset = 0 } = {}) {
  const data = getLibraryUserData(userId)
  const dirs = userMusicDirs(userId)
  const seen = new Set()
  const albums = []
  for (const row of data.recentPlays || []) {
    const track = resolvePlayRowTrack(row, dirs)
    const artist = track?.albumArtist || track?.artist || row?.artist || row?.singer || '未知艺术家'
    const album = track?.album || row?.album || '未知专辑'
    if (!album || (album === '未知专辑' && !track)) continue
    const id = albumIdOf(artist, album)
    if (seen.has(id)) continue
    seen.add(id)
    albums.push(toAlbum({
      name: album,
      artist,
      trackCount: 0,
      latestMtime: Number(row?.playedAt || row?.lastPlayedAt || row?.updatedAt) || Date.now(),
    }))
  }
  const start = Math.max(0, Number(offset) || 0)
  const count = Math.min(500, Math.max(1, Number(size) || 20))
  return albums.slice(start, start + count)
}

export function listAlbums(userId, { type = 'newest', size = 20, offset = 0, fromYear, toYear, genre } = {}) {
  const t = String(type || 'newest')
  if (t === 'starred') {
    const all = starredAlbumsFromUser(userId)
    const start = Math.max(0, Number(offset) || 0)
    const count = Math.min(500, Math.max(1, Number(size) || 20))
    return withUserRatings(userId, all.slice(start, start + count))
  }
  if (t === 'frequent') {
    return withUserRatings(userId, frequentAlbumsFromPlays(userId, { size, offset }))
  }
  if (t === 'recent') {
    return withUserRatings(userId, recentAlbumsFromPlays(userId, { size, offset }))
  }

  const dirs = userMusicDirs(userId)
  // newest / byYear / byGenre / random / 字母序：newest 用文件 mtime（最近添加）
  const sort =
    t === 'alphabeticalByName' ? 'name'
      : t === 'alphabeticalByArtist' ? 'artist'
        : t === 'highest' ? 'count'
          : 'recent'
  // 多取再切片，兼容 offset
  const need = Math.min(500, Math.max(1, Number(size) || 20) + Math.max(0, Number(offset) || 0))
  const pages = Math.ceil(need / 200)
  const items = []
  for (let page = 1; page <= pages; page++) {
    const chunk = queryAlbums({
      dirs,
      page,
      limit: 200,
      sort,
      genre: genre || undefined,
    })
    items.push(...chunk.items)
    if (items.length >= chunk.total || !chunk.items.length) break
  }
  let filtered = items
  const fy = Number(fromYear)
  const ty = Number(toYear)
  if (Number.isFinite(fy) || Number.isFinite(ty)) {
    filtered = items.filter((a) => {
      const y = Number.parseInt(String(a.year || ''), 10)
      if (!Number.isFinite(y)) return false
      if (Number.isFinite(fy) && y < fy) return false
      if (Number.isFinite(ty) && y > ty) return false
      return true
    })
  }
  if (t === 'highest') {
    const ratings = getRatingsMap(userId)
    filtered = [...filtered].sort((a, b) => {
      const ra = ratings[albumIdOf(a.artist, a.name)] || 0
      const rb = ratings[albumIdOf(b.artist, b.name)] || 0
      return rb - ra || (b.trackCount || 0) - (a.trackCount || 0)
    })
  }
  if (t === 'random') {
    for (let i = filtered.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[filtered[i], filtered[j]] = [filtered[j], filtered[i]]
    }
  }
  const start = Math.max(0, Number(offset) || 0)
  const count = Math.min(500, Math.max(1, Number(size) || 20))
  return withUserRatings(userId, filtered.slice(start, start + count).map(toAlbum))
}

export function getAlbumDetail(userId, albumId) {
  const parsed = parseAlbumId(albumId)
  if (!parsed) return null
  const dirs = userMusicDirs(userId)
  const tracks = []
  let page = 1
  while (page < 50) {
    const chunk = queryCachedTracks({
      dirs,
      page,
      limit: 200,
      album: parsed.album,
      albumArtist: parsed.artist,
      sort: 'album',
    })
    tracks.push(...chunk.items)
    if (tracks.length >= chunk.total || !chunk.items.length) break
    page += 1
  }
  if (!tracks.length) {
    // 兼容仅 album 匹配
    page = 1
    while (page < 50) {
      const chunk = queryCachedTracks({
        dirs,
        page,
        limit: 200,
        album: parsed.album,
        sort: 'album',
      })
      const matched = chunk.items.filter((t) => {
        const aa = t.albumArtist || t.artist || '未知艺术家'
        return aa === parsed.artist || t.artist === parsed.artist
      })
      tracks.push(...matched)
      if (chunk.items.length < 200) break
      page += 1
    }
  }
  if (!tracks.length) return null
  const album = toAlbum({
    name: parsed.album,
    artist: parsed.artist,
    trackCount: tracks.length,
    latestMtime: Math.max(...tracks.map((t) => t.mtime || 0)),
    year: tracks.find((t) => t.year)?.year || '',
    genre: tracks.find((t) => t.genre)?.genre || '',
  })
  return {
    ...album,
    song: tracks.map((t) => toChildSong(t)),
  }
}

export function getArtistDetail(userId, artistId) {
  const name = parseArtistId(artistId)
  if (!name) return null
  const dirs = userMusicDirs(userId)
  const albums = []
  let page = 1
  while (page < 50) {
    const chunk = queryAlbums({ dirs, page, limit: 200, artist: name, sort: 'name' })
    albums.push(...chunk.items)
    if (albums.length >= chunk.total || !chunk.items.length) break
    page += 1
  }
  return {
    ...toArtist({ name, albumCount: albums.length, trackCount: 0 }),
    album: albums.map(toAlbum),
  }
}

export function getSongDetail(userId, id) {
  const dirs = userMusicDirs(userId)
  const track = getTrackById(id, dirs)
  if (!track) return null
  return toChildSong(track)
}

/**
 * OpenSubsonic：空 query / "*" / "%" 必须返回全部媒体，供「全部歌曲」与离线同步。
 */
function normalizeSearchQuery(query) {
  const q = String(query ?? '').trim()
  if (!q || q === '*' || q === '%' || q === '""' || q === "''") return ''
  return q
}

function pageFromOffset(offset, size) {
  const off = Math.max(0, Number(offset) || 0)
  const lim = Math.max(1, Number(size) || 20)
  return { offset: off, limit: lim, page: Math.floor(off / lim) + 1 }
}

export function searchLibrary(userId, {
  query = '',
  artistCount = 20,
  albumCount = 20,
  songCount = 20,
  artistOffset = 0,
  albumOffset = 0,
  songOffset = 0,
  musicFolderId,
} = {}) {
  let dirs = userMusicDirs(userId)
  if (musicFolderId) {
    const folder = resolveFolder(userId, musicFolderId)
    if (folder) dirs = [folder.path]
  }
  const q = normalizeSearchQuery(query)
  const a = pageFromOffset(artistOffset, artistCount)
  const al = pageFromOffset(albumOffset, albumCount)
  const s = pageFromOffset(songOffset, songCount)

  // 空查询 = 列出全部（OpenSubsonic 强制要求）
  const artistLimit = Math.min(500, Math.max(0, a.limit))
  const albumLimit = Math.min(500, Math.max(0, al.limit))
  const songLimit = Math.min(1000, Math.max(0, s.limit))

  let artists = []
  if (artistLimit > 0) {
    const more = []
    let page = 1
    const need = a.offset + artistLimit
    while (more.length < need && page < 100) {
      const chunk = queryArtists({
        dirs,
        page,
        limit: 200,
        q: q || undefined,
        sort: 'name',
      })
      more.push(...chunk.items)
      if (more.length >= chunk.total || !chunk.items.length) break
      page += 1
    }
    artists = more.slice(a.offset, a.offset + artistLimit).map(toArtist)
  }

  let albums = []
  if (albumLimit > 0) {
    const more = []
    let page = 1
    const need = al.offset + albumLimit
    while (more.length < need && page < 100) {
      const chunk = queryAlbums({
        dirs,
        page,
        limit: 200,
        q: q || undefined,
        sort: 'name',
      })
      more.push(...chunk.items)
      if (more.length >= chunk.total || !chunk.items.length) break
      page += 1
    }
    albums = more.slice(al.offset, al.offset + albumLimit).map(toAlbum)
  }

  let songs = []
  if (songLimit > 0) {
    const chunk = queryCachedTracks({
      dirs,
      offset: s.offset,
      limit: songLimit,
      maxLimit: 1000,
      q: q || undefined,
      sort: 'title',
    })
    songs = chunk.items.map((t) => toChildSong(t))
  }

  return { artist: artists, album: albums, song: songs }
}

export function listMusicFolders(userId) {
  return userMusicDirs(userId).map((dir, index) => ({
    id: folderIdOf(index),
    name: path.basename(dir) || dir,
  }))
}

export function resolveFolder(userId, id) {
  const idx = parseFolderId(id)
  const dirs = userMusicDirs(userId)
  if (idx < 0 || idx >= dirs.length) return null
  return { index: idx, path: dirs[idx], id: folderIdOf(idx), name: path.basename(dirs[idx]) || dirs[idx] }
}

export function indexesForUser(userId, { musicFolderId } = {}) {
  let artists = listAllArtists(userId)
  if (musicFolderId) {
    const folder = resolveFolder(userId, musicFolderId)
    if (folder) {
      artists = queryArtists({ dirs: [folder.path], page: 1, limit: 200, sort: 'name' }).items
      // 继续翻页
      let page = 2
      while (artists.length % 200 === 0 && page < 50) {
        const chunk = queryArtists({ dirs: [folder.path], page, limit: 200, sort: 'name' })
        if (!chunk.items.length) break
        artists.push(...chunk.items)
        if (artists.length >= chunk.total) break
        page += 1
      }
    }
  }
  const map = new Map()
  for (const a of artists) {
    const name = a.name || '#'
    const letter = /^[A-Za-z]/.test(name) ? name[0].toUpperCase() : '#'
    if (!map.has(letter)) map.set(letter, [])
    map.get(letter).push(toArtist(a))
  }
  const index = [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, artist]) => ({ name, artist }))
  return {
    lastModified: Date.now(),
    ignoredArticles: 'The El La Los Las Le Les',
    index,
  }
}

export function randomSongs(userId, { size = 10, genre, fromYear, toYear } = {}) {
  const dirs = userMusicDirs(userId)
  const chunk = queryCachedTracks({
    dirs,
    page: 1,
    limit: 200,
    genre: genre || undefined,
    sort: 'mtime',
  })
  let items = [...chunk.items]
  const fy = Number(fromYear)
  const ty = Number(toYear)
  if (Number.isFinite(fy) || Number.isFinite(ty)) {
    items = items.filter((t) => {
      const y = Number.parseInt(String(t.year || ''), 10)
      if (!Number.isFinite(y)) return false
      if (Number.isFinite(fy) && y < fy) return false
      if (Number.isFinite(ty) && y > ty) return false
      return true
    })
  }
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[items[i], items[j]] = [items[j], items[i]]
  }
  return withUserRatings(
    userId,
    items.slice(0, Math.min(500, Math.max(1, Number(size) || 10))).map((t) => toChildSong(t)),
  )
}

/** 同艺人 / 同流派其它曲（排除自身） */
export function similarSongs(userId, songId, { count = 20 } = {}) {
  const dirs = userMusicDirs(userId)
  const track = getTrackById(songId, dirs) || getTrackById(songId, null)
  if (!track) return []
  const limit = Math.min(100, Math.max(1, Number(count) || 20))
  const artist = track.artist || track.albumArtist || ''
  const genre = String(track.genre || '').split(/[/;|,]/)[0]?.trim() || ''
  const pool = []
  if (artist) {
    const chunk = queryCachedTracks({ dirs, page: 1, limit: 80, artist, sort: 'mtime' })
    pool.push(...(chunk.items || []))
  }
  if (genre) {
    const chunk = queryCachedTracks({ dirs, page: 1, limit: 80, genre, sort: 'mtime' })
    pool.push(...(chunk.items || []))
  }
  const seen = new Set([trackIdOf(track)])
  const out = []
  for (const t of pool) {
    const id = trackIdOf(t)
    if (!id || seen.has(id)) continue
    seen.add(id)
    out.push(toChildSong(t))
    if (out.length >= limit) break
  }
  if (out.length < limit) {
    const more = randomSongs(userId, { size: limit * 2 })
    for (const s of more) {
      if (out.length >= limit) break
      if (!s?.id || seen.has(s.id)) continue
      seen.add(s.id)
      out.push(s)
    }
  }
  return withUserRatings(userId, out.slice(0, limit))
}

export function topSongs(userId, artistName, { count = 50 } = {}) {
  const name = String(artistName || '').trim()
  if (!name) return []
  const dirs = userMusicDirs(userId)
  const limit = Math.min(200, Math.max(1, Number(count) || 50))
  const chunk = queryCachedTracks({ dirs, page: 1, limit: Math.min(200, limit * 2), artist: name, sort: 'mtime' })
  const data = getLibraryUserData(userId)
  const playMap = Object.create(null)
  for (const row of data.playStats || []) {
    const id = String(row.trackId || row.id || '').trim()
    if (id) playMap[id] = Number(row.playCount || row.count) || 0
  }
  const songs = (chunk.items || [])
    .map((t) => ({ song: toChildSong(t), plays: playMap[trackIdOf(t)] || 0 }))
    .sort((a, b) => b.plays - a.plays || String(a.song.title || '').localeCompare(String(b.song.title || ''), 'zh-CN'))
    .slice(0, limit)
    .map((x) => x.song)
  return withUserRatings(userId, songs)
}

/** 最近添加歌曲：按文件 mtime */
export function newestSongs(userId, { size = 50, offset = 0 } = {}) {
  const dirs = userMusicDirs(userId)
  const count = Math.min(500, Math.max(1, Number(size) || 50))
  const start = Math.max(0, Number(offset) || 0)
  const chunk = queryCachedTracks({
    dirs,
    page: 1,
    limit: count,
    offset: start,
    maxLimit: 500,
    sort: 'mtime',
  })
  return withUserRatings(userId, (chunk.items || []).map((t) => toChildSong(t)))
}

/** 最近播放歌曲：按 recentPlays（与 Web / scrobble 同源） */
export function recentSongs(userId, { size = 50, offset = 0 } = {}) {
  const data = getLibraryUserData(userId)
  const dirs = userMusicDirs(userId)
  const count = Math.min(500, Math.max(1, Number(size) || 50))
  const start = Math.max(0, Number(offset) || 0)
  const out = []
  const seen = new Set()
  for (const row of data.recentPlays || []) {
    const track = resolvePlayRowTrack(row, dirs)
    if (!track) continue
    const id = trackIdOf(track)
    if (!id || seen.has(id)) continue
    seen.add(id)
    out.push(toChildSong(track))
  }
  return withUserRatings(userId, out.slice(start, start + count))
}

function shanghaiDateKey(ts = Date.now()) {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(ts))
  } catch {
    return new Date(ts).toISOString().slice(0, 10)
  }
}

function hashSeed(text) {
  let h = 2166136261
  const s = String(text || '')
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function seededShuffle(list, seed) {
  const arr = [...(list || [])]
  let s = hashSeed(seed) || 1
  for (let i = arr.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    const j = s % (i + 1)
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

/**
 * 每日推荐（本地）：一半口味（收藏 / 常听），一半新歌探索；同日同用户结果稳定。
 * 不拉在线音源，避免 Subsonic 客户端依赖外网发现页。
 */
export function dailyMixSongs(userId, { size = 30 } = {}) {
  const dirs = userMusicDirs(userId)
  const data = getLibraryUserData(userId)
  const count = Math.min(100, Math.max(10, Number(size) || 30))
  const dateKey = shanghaiDateKey()
  const seed = `${userId || 'anon'}:${dateKey}`
  const avoid = new Set(
    (data.recentPlays || []).slice(0, 40).map((r) => String(r?.trackId || r?.id || '').trim()).filter(Boolean),
  )

  const tasteIds = []
  const tasteSeen = new Set()
  const pushTaste = (id) => {
    const tid = String(id || '').trim()
    if (!tid || tasteSeen.has(tid) || avoid.has(tid)) return
    tasteSeen.add(tid)
    tasteIds.push(tid)
  }
  for (const row of data.favorites || []) {
    const t = resolvePlayRowTrack(row, dirs)
    if (t) pushTaste(trackIdOf(t))
    else pushTaste(row?.trackId || row?.id)
  }
  for (const row of [...(data.playStats || [])]
    .sort((a, b) => (Number(b.playCount || b.count) || 0) - (Number(a.playCount || a.count) || 0))
    .slice(0, 80)) {
    const t = resolvePlayRowTrack(row, dirs)
    if (t) pushTaste(trackIdOf(t))
    else pushTaste(row?.trackId || row?.id)
  }
  const tasteShuffled = seededShuffle(tasteIds, `${seed}:taste`)
  const tasteNeed = Math.ceil(count / 2)
  const tasteTracks = []
  for (const id of tasteShuffled) {
    if (tasteTracks.length >= tasteNeed) break
    const track = resolvePlayRowTrack({ trackId: id, id }, dirs)
      || getTrackById(id, dirs)
      || getTrackById(id, null)
    if (track) tasteTracks.push(track)
  }

  const exploreNeed = Math.max(0, count - tasteTracks.length)
  const exploreChunk = queryCachedTracks({
    dirs,
    page: 1,
    limit: Math.min(200, Math.max(exploreNeed * 4, 40)),
    maxLimit: 500,
    sort: 'mtime',
  })
  const explorePool = seededShuffle(
    (exploreChunk.items || []).filter((t) => {
      const id = trackIdOf(t)
      return id && !avoid.has(id) && !tasteSeen.has(id)
    }),
    `${seed}:explore`,
  ).slice(0, exploreNeed)

  const picked = [...tasteTracks, ...explorePool]
  // 若口味不足，用更多新歌补齐
  if (picked.length < count) {
    for (const t of exploreChunk.items || []) {
      if (picked.length >= count) break
      const id = trackIdOf(t)
      if (!id || avoid.has(id) || picked.some((x) => trackIdOf(x) === id)) continue
      picked.push(t)
    }
  }

  const mixed = seededShuffle(picked.slice(0, count), `${seed}:mix`)
  return {
    date: dateKey,
    song: withUserRatings(userId, mixed.map((t) => toChildSong(t))),
  }
}

function resolveArtistInfoName(artistIdOrName) {
  const raw = String(artistIdOrName || '').trim()
  if (!raw) return ''
  if (isOnlineArtistId(raw)) return parseOnlineArtistId(raw) || ''
  if (raw.startsWith('ar-')) return parseArtistId(raw) || ''
  return raw
}

export async function artistInfoFor(userId, artistIdOrName) {
  const empty = {
    biography: '',
    musicBrainzId: '',
    lastFmUrl: '',
    smallImageUrl: '',
    mediumImageUrl: '',
    largeImageUrl: '',
    similarArtist: [],
  }
  const name = resolveArtistInfoName(artistIdOrName)
  if (!name) return empty

  const dirs = userMusicDirs(userId)
  const others = []
  let page = 1
  while (others.length < 40 && page < 5) {
    const chunk = queryArtists({ dirs, page, limit: 50, sort: 'name' })
    for (const a of chunk.items || []) {
      if (!a?.name || a.name === name) continue
      others.push(a)
    }
    if ((chunk.items || []).length < 50) break
    page += 1
  }
  for (let i = others.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[others[i], others[j]] = [others[j], others[i]]
  }

  let biography = ''
  let img = ''
  try {
    const bio = await lookupArtistBioByName(userId, name)
    biography = String(bio?.desc || '').trim()
    img = String(bio?.img || '').trim()
  } catch (e) {
    console.warn('[subsonic] artistInfo bio', e?.message || e)
  }

  return {
    biography,
    musicBrainzId: '',
    lastFmUrl: '',
    smallImageUrl: img || '',
    mediumImageUrl: img || '',
    largeImageUrl: img || '',
    similarArtist: others.slice(0, 10).map((a) => toArtist(a)),
  }
}

export function albumInfoFor() {
  return {
    notes: '',
    musicBrainzId: '',
    lastFmUrl: '',
    smallImageUrl: '',
    mediumImageUrl: '',
    largeImageUrl: '',
  }
}

export function coverPathForId(userId, id) {
  const dirs = userMusicDirs(userId)
  if (!id) return ''
  if (String(id).startsWith('al-')) {
    const detail = getAlbumDetail(userId, id)
    const song = detail?.song?.[0]
    return song ? getTrackById(song.id, dirs)?.filePath || '' : ''
  }
  if (String(id).startsWith('ar-')) {
    const name = parseArtistId(id)
    const chunk = queryCachedTracks({ dirs, page: 1, limit: 20, artist: name, sort: 'mtime' })
    const withPic = chunk.items.find((t) => t.hasPicture) || chunk.items[0]
    return withPic?.filePath || ''
  }
  const track = getTrackById(id, dirs)
  return track?.filePath || ''
}
