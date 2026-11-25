import path from 'path'
import {
  getTrackById,
  queryAlbums,
  queryArtists,
  queryCachedTracks,
} from './libraryCache.js'
import { getMusicPathsForUser } from './filePaths.js'
import {
  albumIdOf,
  artistIdOf,
  folderIdOf,
  parseAlbumId,
  parseArtistId,
  parseFolderId,
  trackIdOf,
} from './subsonicIds.js'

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

export function listAlbums(userId, { type = 'newest', size = 20, offset = 0, fromYear, toYear, genre } = {}) {
  const dirs = userMusicDirs(userId)
  const sort =
    type === 'alphabeticalByName' ? 'name'
      : type === 'alphabeticalByArtist' ? 'artist'
        : type === 'frequent' || type === 'highest' ? 'count'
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
  if (type === 'random') {
    for (let i = filtered.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[filtered[i], filtered[j]] = [filtered[j], filtered[i]]
    }
  }
  const start = Math.max(0, Number(offset) || 0)
  const count = Math.min(500, Math.max(1, Number(size) || 20))
  return filtered.slice(start, start + count).map(toAlbum)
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
  return items.slice(0, Math.min(500, Math.max(1, Number(size) || 10))).map((t) => toChildSong(t))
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
