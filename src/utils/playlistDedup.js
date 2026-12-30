import { isLocalPlaylistTrack, normalizeSongTitle, playlistIdentityKey } from './trackMatch.js'

export { normalizeSongTitle }

export function isPlaylistTrackLocal(track) {
  return Boolean(track?.isLocal) || isLocalPlaylistTrack(track)
}

/** 歌单严格身份键：同歌名（保留 Live/Remix/DJ 等版本）+ 同主歌手 */
export function normalizePlaylistTrackKey(track) {
  return playlistIdentityKey(
    track?.name || track?.title || '',
    track?.singer || track?.artist || '',
  )
}

/**
 * 按「同歌名 + 同歌手」分组找出重复曲目。
 * 版本标记（Live / 现场 / Remix / DJ版 / 伴奏等）保留在歌名中，
 * 因此「晴天」与「晴天 (Live)」视为两首不同的歌，不会被判为重复；
 * 不同歌手翻唱的同名歌也不算重复。
 * @returns {{ title: string, titleKey: string, items: { track: object, index: number }[] }[]}
 */
export function findPlaylistDuplicateGroups(tracks = []) {
  const byIdentity = new Map()
  for (let index = 0; index < tracks.length; index += 1) {
    const track = tracks[index]
    const titleKey = normalizePlaylistTrackKey(track)
    if (!titleKey || !track?.key) continue
    if (!byIdentity.has(titleKey)) byIdentity.set(titleKey, [])
    byIdentity.get(titleKey).push({ track, index })
  }
  return [...byIdentity.values()]
    .filter((items) => items.length > 1)
    .map((items) => ({
      title: items[0].track.name || '未知歌曲',
      titleKey: normalizePlaylistTrackKey(items[0].track),
      items,
    }))
}

/** keep-first | keep-last | prefer-local | prefer-online */
export function pickKeepKeyForGroup(group, policy = 'prefer-local') {
  const items = group?.items || []
  if (!items.length) return ''
  if (policy === 'keep-last') return items[items.length - 1].track.key
  if (policy === 'prefer-local') {
    const local = items.find((item) => isPlaylistTrackLocal(item.track))
    return (local || items[0]).track.key
  }
  if (policy === 'prefer-online') {
    const online = items.find((item) => !isPlaylistTrackLocal(item.track))
    return (online || items[0]).track.key
  }
  return items[0].track.key
}

export function buildKeepKeysFromPolicy(groups, policy = 'prefer-local') {
  const keep = new Map()
  for (const group of groups) {
    const key = pickKeepKeyForGroup(group, policy)
    if (key) keep.set(group.titleKey, key)
  }
  return keep
}

/** 计算应删除的 key；未出现在重复组中的曲目一律保留 */
export function collectKeysToRemove(tracks, groups, keepByTitleKey) {
  const remove = []
  for (const group of groups) {
    const keepKey = keepByTitleKey.get(group.titleKey)
    for (const { track } of group.items) {
      if (track.key && track.key !== keepKey) remove.push(track.key)
    }
  }
  return remove
}
