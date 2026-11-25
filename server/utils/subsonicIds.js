import { createHash } from 'crypto'

export function trackIdOf(track) {
  return String(track?.trackId || track?.track_id || '').trim()
}

export function artistIdOf(name) {
  return `ar-${encodeURIComponent(String(name || '未知艺术家'))}`
}

export function parseArtistId(id) {
  const raw = String(id || '')
  if (!raw.startsWith('ar-')) return ''
  try {
    return decodeURIComponent(raw.slice(3))
  } catch {
    return raw.slice(3)
  }
}

export function albumIdOf(artist, album) {
  const a = String(artist || '未知艺术家')
  const b = String(album || '未知专辑')
  return `al-${encodeURIComponent(a)}|${encodeURIComponent(b)}`
}

export function parseAlbumId(id) {
  const raw = String(id || '')
  if (!raw.startsWith('al-')) return null
  const body = raw.slice(3)
  const idx = body.indexOf('|')
  if (idx < 0) return null
  try {
    return {
      artist: decodeURIComponent(body.slice(0, idx)),
      album: decodeURIComponent(body.slice(idx + 1)),
    }
  } catch {
    return {
      artist: body.slice(0, idx),
      album: body.slice(idx + 1),
    }
  }
}

export function folderIdOf(index) {
  return `fo-${Number(index) || 0}`
}

export function parseFolderId(id) {
  const raw = String(id || '')
  if (!raw.startsWith('fo-')) return -1
  const n = Number.parseInt(raw.slice(3), 10)
  return Number.isFinite(n) ? n : -1
}

export function playlistIdOf(id) {
  return `pl-${String(id || '').trim()}`
}

export function parsePlaylistId(id) {
  const raw = String(id || '')
  if (!raw.startsWith('pl-')) return String(id || '')
  return raw.slice(3)
}

/** 稳定短哈希，用于无 UUID 场景 */
export function shortHash(text) {
  return createHash('sha1').update(String(text || '')).digest('hex').slice(0, 16)
}
