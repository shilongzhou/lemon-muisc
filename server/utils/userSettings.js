import { getDB } from '../db.js'

/** 全局设置（管理员管理，所有用户共享） */
export const GLOBAL_SETTING_KEYS = new Set([
  'download.savePath',
  'download.fileName',
  'download.maxDownloadNum',
  'download.skipExistFile',
  'download.existFileMode',
  'download.isEmbedPic',
  'download.isEmbedLyric',
  'download.isEmbedLyricT',
  'download.isEmbedLyricR',
  'download.isDownloadLrc',
  'download.isDownloadTLrc',
  'download.isDownloadRLrc',
  'download.lyricStyle',
  'download.lrcFormat',
  'download.isSavePathGroupByListName',
  'download.savePathGroupBy',
  'download.artistGroupMode',
  'source.fault',
  'source.fallbackMode',
  'file.paths',
  'music.paths',
  'tag.dirs',
  'tag.matchSource',
  'auth.migrated',
  'mail.enabled',
  'mail.smtp.host',
  'mail.smtp.port',
  'mail.smtp.secure',
  'mail.smtp.user',
  'mail.smtp.pass',
  'mail.from',
  'mail.appUrl',
  'ffmpeg.enabled',
  /** 自动备份：停止相关操作后等待的分钟数 */
  'backup.autoQuietMinutes',
])

/** 用户个人设置 */
export const USER_SETTING_KEYS = new Set([
  'library.customPlaylists',
  'library.favorites',
  'library.favoriteAlbums',
  'library.favoriteArtists',
  'library.recentPlays',
  'library.playStats',
  'library.ratings',
  'library.userDataRevision',
  'ui.theme',
  'ui.librarySongColumns',
  'ui.lyricColorPreset',
  'ui.lyricTextColor',
  'ui.lyricHighlightColor',
  'player.coverStyle',
  'player.visualizer',
  'player.visualizerStyle',
  'player.playQuality',
  'player.smoothStream',
  'player.audioCacheEnabled',
  'player.audioCacheMaxMB',
  'playlist.remoteSyncDays',
  'download.usePersonalSavePath',
  'download.savePathPersonal',
  'download.pathPolicy',
  'download.allowed',
  'paths.accessPolicy',
  'paths.mode',
  'music.pathsPersonal',
  'download.isUseOtherSource',
  'download.playlistBatchSize',
  'download.playlistIntervalHours',
  'source.active',
  'source.enabledPlatforms',
  'source.autoClosedPlatforms',
  'source.previewAutoCloseSkip',
  'tag.matchConcurrency',
  'tag.matchPreferFolderAlbum',
  'tag.matchFillMissingOnly',
  'tag.matchRejectForeignArtist',
  'library.organizeArtistMode',
  'player.autoMatchOnPlay',
  'mood.analyzer',
  'subsonic.appPassword',
  'subsonic.apiKey',
  'subsonic.credentials',
])

export function isGlobalSettingKey(key) {
  return GLOBAL_SETTING_KEYS.has(key)
}

/** 第三方客户端自定义命名空间（按用户隔离），如 app.theme、app.lmplayer.* */
const APP_SETTING_KEY_RE = /^app\.[A-Za-z0-9._-]{1,120}$/

export function isAppSettingKey(key) {
  return APP_SETTING_KEY_RE.test(String(key || ''))
}

export function isUserSettingKey(key) {
  return USER_SETTING_KEYS.has(key) || isAppSettingKey(key)
}

// ===== 设置读取缓存 =====
// 搜索链路 isSourcePlatformEnabled 会对每个音源×每个平台调用一次
// getMergedSettings → getGlobalSettings/getUserSettings（同步全表 SELECT）。
// 40 音源 × 多平台 × 批量搜索会放大成每秒数百次全表查询，把事件循环堵死、
// 表现为 API 连续超时/假死。这里加短 TTL 缓存，写入时主动失效。
const SETTINGS_CACHE_TTL_MS = 1500
let _globalCache = null // { at, data }
const _userCache = new Map() // userId -> { at, data }

/** 使设置缓存失效；userId 为空时清全部。写入设置后调用。 */
export function invalidateSettingsCache(userId = null) {
  _globalCache = null
  if (userId) _userCache.delete(userId)
  else _userCache.clear()
}

export function getGlobalSettings() {
  const now = Date.now()
  if (_globalCache && now - _globalCache.at < SETTINGS_CACHE_TTL_MS) {
    return { ..._globalCache.data }
  }
  const db = getDB()
  const rows = db.prepare('SELECT key, value FROM settings').all()
  const settings = {}
  for (const row of rows) settings[row.key] = row.value
  _globalCache = { at: now, data: settings }
  return { ...settings }
}

export function getUserSettings(userId) {
  if (!userId) return {}
  const now = Date.now()
  const hit = _userCache.get(userId)
  if (hit && now - hit.at < SETTINGS_CACHE_TTL_MS) {
    return { ...hit.data }
  }
  const db = getDB()
  const rows = db.prepare('SELECT key, value FROM user_settings WHERE user_id = ?').all(userId)
  const settings = {}
  for (const row of rows) settings[row.key] = row.value
  _userCache.set(userId, { at: now, data: settings })
  return { ...settings }
}

export function getMergedSettings(userId) {
  return { ...getGlobalSettings(), ...getUserSettings(userId) }
}

export function setGlobalSettings(entries) {
  const db = getDB()
  const upsert = db.prepare(`
    INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `)
  const tx = db.transaction((items) => {
    for (const [key, value] of items) upsert.run(key, String(value))
  })
  tx(Object.entries(entries))
  invalidateSettingsCache()
}

export function setUserSettings(userId, entries) {
  const db = getDB()
  if (!userId) return
  const upsert = db.prepare(`
    INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?)
    ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value
  `)
  const tx = db.transaction((items) => {
    for (const [key, value] of items) upsert.run(userId, key, String(value))
  })
  tx(Object.entries(entries))
  invalidateSettingsCache(userId)
}
