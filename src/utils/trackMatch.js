import {
  VERSION_TAG_RE,
  canonicalizeTitle,
  normalizeSongTitle,
  normalizeSongArtist,
  songDupKey,
  playlistIdentityKey,
  isSamePlaylistSong,
  parseTrackDurationSec,
  isSameSongIdentity,
  isSameSongForLibraryMatch,
  findSameSongIndex,
  mergeSameSongSnapshots,
  dedupeSameSongs,
} from '../../shared/songIdentity.js'

export {
  VERSION_TAG_RE,
  canonicalizeTitle,
  normalizeSongTitle,
  normalizeSongArtist,
  songDupKey,
  playlistIdentityKey,
  isSamePlaylistSong,
  parseTrackDurationSec,
  isSameSongIdentity,
  isSameSongForLibraryMatch,
  findSameSongIndex,
  mergeSameSongSnapshots,
  dedupeSameSongs,
}

const MATCH_THRESHOLD = 7

function scoreOne(item, parsed) {
  const name = (item.name || '').toLowerCase()
  const singer = (item.singer || item.artist || '').toLowerCase()
  const title = (parsed.title || '').toLowerCase()
  const artist = (parsed.artist || '').toLowerCase()
  let score = 0

  if (title && name.includes(title)) score += 3
  if (artist && singer.includes(artist)) score += 3
  if (title && name === title) score += 2
  if (artist && singer === artist) score += 2
  if (title && artist && name.includes(title) && singer.includes(artist)) score += 4

  const keyword = (parsed.keyword || '').toLowerCase()
  if (keyword && `${name} ${singer}`.includes(keyword.replace(/\s+/g, ' '))) score += 2

  return score
}

export function scoreTrackMatch(localTrack, parsed) {
  let score = scoreOne(localTrack, parsed)
  if (parsed?.swapped) {
    score = Math.max(score, scoreOne(localTrack, parsed.swapped))
  }
  return score
}

export function trackToMatchParsed(track) {
  const title = String(track?.name || '').trim()
  const artist = String(track?.singer || track?.artist || '').trim()
  if (!title) return null
  return {
    title,
    artist,
    keyword: `${artist} ${title}`.trim(),
    swapped: artist
      ? { title: artist, artist: title, keyword: `${title} ${artist}`.trim() }
      : null,
  }
}

// 兜底索引用 WeakMap 缓存：一次「同步本地」里 libraryTracks 是同一份稳定数组，
// 避免每首网络曲目都重建一次索引（662 首 × 5000 条）。数组长度变化自动重建。
const _dupKeyIndexCache = new WeakMap()

function getDupKeyIndex(libraryTracks) {
  const cached = _dupKeyIndexCache.get(libraryTracks)
  if (cached && cached.len === libraryTracks.length) return cached.index
  const index = new Map()
  for (const local of libraryTracks) {
    const key = songDupKey(
      local?.name || local?.title || '',
      local?.singer || local?.artist || ''
    )
    // 同 key 多次出现时保留第一个，行为与「精确匹配命中首个」一致
    if (key && !index.has(key)) index.set(key, local)
  }
  _dupKeyIndexCache.set(libraryTracks, { len: libraryTracks.length, index })
  return index
}

/**
 * 为全量曲库一次性建立同曲身份索引。
 * 原 findLocalMatchForTrack 对每首网络曲目都线性扫描全库做
 * isSameSongForLibraryMatch（繁简转换 + 多次正则），28364 首 × 数百首网络曲目
 * 会把浏览器主线程打满。身份匹配等价于：
 *   normalizeSongTitle(name) === normalizeSongTitle(local.name) 且
 *   normalizeSongArtist(singer) === normalizeSongArtist(local.singer)，两者均非空，
 *   命中首个（与线性扫描首次 return 一致）。
 * 索引后这一步从 O(N) 降为 O(1)；score 兜底与 dupKey 兜底行为完全不变。
 */
function buildIdentityIndex(libraryTracks) {
  const index = new Map()
  for (const local of libraryTracks) {
    const t = normalizeSongTitle(local?.name || local?.title || local?.parsedTitle || '')
    const a = normalizeSongArtist(local?.singer || local?.artist || local?.parsedArtist || '')
    if (!t || !a) continue
    const key = `${t}\n${a}`
    if (!index.has(key)) index.set(key, local)
  }
  return index
}

export function createTrackMatchIndex(libraryTracks) {
  if (!Array.isArray(libraryTracks) || !libraryTracks.length) return null
  return {
    libraryTracks,
    identity: buildIdentityIndex(libraryTracks),
    dupKeys: getDupKeyIndex(libraryTracks),
  }
}

export function findLocalMatchForTrack(onlineTrack, libraryTracksOrIndex, minScore = MATCH_THRESHOLD, options = {}) {
  const indexed = libraryTracksOrIndex && !Array.isArray(libraryTracksOrIndex) && libraryTracksOrIndex.identity
    ? libraryTracksOrIndex
    : null
  const libraryTracks = indexed ? indexed.libraryTracks : libraryTracksOrIndex
  if (!onlineTrack || !Array.isArray(libraryTracks) || !libraryTracks.length) return null

  // 先走统一同曲身份索引（繁简/杂文/主唱；身份模式保留版本括号），与线性扫描等价且 O(1)
  const t = normalizeSongTitle(onlineTrack.name || onlineTrack.title || onlineTrack.parsedTitle || '')
  const a = normalizeSongArtist(onlineTrack.singer || onlineTrack.artist || onlineTrack.parsedArtist || '')
  if (t && a) {
    const byIdentity = (indexed ? indexed.identity : buildIdentityIndex(libraryTracks)).get(`${t}\n${a}`)
    if (byIdentity) return byIdentity
  }

  // 歌单严格模式：只接受「同歌名（含 Live/Remix/DJ 等版本）+ 同歌手」，
  // 不做模糊 score 或剥版本兜底，避免 Live 版被匹配/合并到原版。
  if (options.strictVersion) return null

  const parsed = trackToMatchParsed(onlineTrack)
  if (!parsed?.title) return null
  let best = null
  let bestScore = 0
  for (const local of libraryTracks) {
    const score = scoreTrackMatch(local, parsed)
    if (score > bestScore) {
      bestScore = score
      best = local
      if (score >= minScore + 4) break
    }
  }
  if (bestScore >= minScore) return best

  // 兜底：网络曲目常带 DJ版/Remix/Live 等版本后缀。身份匹配保留版本括号、
  // score 匹配又要求歌名包含完整串，导致「沈园外(DJ版)」匹配不上库里的「沈园外」。
  // 这里用 songDupKey 剥版本 + 主歌手做宽松匹配。由于前置精确匹配已先跑完，
  // 库里若存在完全同名版本会先被命中，故本兜底只在「库里没有同名版本」时生效（保守策略）。
  const dupKey = songDupKey(
    onlineTrack.name || onlineTrack.title || '',
    onlineTrack.singer || onlineTrack.artist || ''
  )
  if (!dupKey) return null
  return (indexed ? indexed.dupKeys : getDupKeyIndex(libraryTracks)).get(dupKey) || null
}

export function isLocalPlaylistTrack(track) {
  if (!track) return false
  if (track.localPath || track.filePath) return true
  if (track.key && String(track.key).startsWith('local:')) return true
  return track.source === 'local'
}
