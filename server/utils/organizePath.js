/**
 * 「文件管理 → 整理」的目标目录结构解析（纯函数，零 IO，便于单测）。
 *
 * 支持与「设置 → 试听下载 → 下载分组」一致的三种归类结构：
 *   fixed  : 目标目录 / 歌手 / 专辑 / 歌曲           （旧行为）
 *   pinyin : 目标目录 / 拼音首字母(A-Z/other) / 歌手 / 专辑 / 歌曲
 *   auto   : 跟随当前用户的 download.savePathGroupBy（pinyin 时同上，否则 fixed）
 *
 * 多歌手归属口径与下载一致：
 *   primary = 取第一位歌手；various = 多歌手进「群星 (Various Artists)」。
 */
import { splitArtists } from './artistTag.js'
import { pinyinInitial } from './pinyinInitial.js'

export const VARIOUS_ARTISTS_DIR = '群星 (Various Artists)'
// 拼音归类下群星目录用短名，首字母取 Q（与 downloadPath.js 一致）
const VARIOUS_SHORT_NAME = '群星'

function sanitizeArtistDirSegment(name) {
  const cleaned = String(name || '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
    .replace(/[. ]+$/g, '')
    .trim()
    .slice(0, 80)
  return cleaned || '未知歌手'
}

function artistToDirName(singerRaw) {
  const artists = splitArtists(singerRaw)
  if (artists.length >= 2) return VARIOUS_ARTISTS_DIR
  return sanitizeArtistDirSegment(artists[0] || '未知歌手')
}

function primaryArtistToDirName(singerRaw) {
  const artists = splitArtists(singerRaw)
  return sanitizeArtistDirSegment(artists[0] || '未知歌手')
}

export function albumToDirName(albumRaw) {
  const raw = String(albumRaw || '').trim()
  if (!raw || raw === '未知专辑') return '未知专辑'
  const cleaned = raw
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
    .replace(/[. ]+$/g, '')
    .trim()
    .slice(0, 80)
  return cleaned || '未知专辑'
}

export function safeBaseName(fileName) {
  return String(fileName || '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/[. ]+$/g, '')
    .trim()
    .slice(0, 200) || 'untitled'
}

/** auto 模式下根据下载设置解析实际结构 */
export function resolveOrganizeGroupMode(groupMode, settings = {}) {
  const mode = String(groupMode || 'auto').trim()
  if (mode === 'fixed' || mode === 'pinyin') return mode
  const dl = String(settings?.['download.savePathGroupBy'] || '').trim()
  return dl === 'pinyin' ? 'pinyin' : 'fixed'
}

/**
 * 解析整理目标目录的相对段数组（不含目标根目录）。
 * @param cached 缓存曲目（albumArtist/artist/singer/parsedArtist/album）
 * @param opts.artistMode 'primary' | 'various'
 * @param opts.groupMode  'auto' | 'fixed' | 'pinyin'
 * @param settings 用户设置（auto 模式读取 download.savePathGroupBy）
 * @returns {{segments: string[], initialDir: string, artistDir: string, albumDir: string, groupMode: string}}
 */
export function resolveOrganizeDestSegments(cached = {}, opts = {}, settings = {}) {
  const artistMode = String(opts?.artistMode || '').trim() === 'various' ? 'various' : 'primary'
  const groupMode = resolveOrganizeGroupMode(opts?.groupMode, settings)

  const albumArtist = String(cached.albumArtist || '').trim()
  const singer = cached.artist || cached.singer || cached.parsedArtist || ''
  const raw = albumArtist || singer
  const artistDir = artistMode === 'various' ? artistToDirName(raw) : primaryArtistToDirName(raw)
  const albumDir = albumToDirName(cached.album)

  const segments = []
  let initialDir = ''
  if (groupMode === 'pinyin') {
    // 群星归类时首字母按短名「群星」算（Q），与下载分组口径一致
    const initialSource = artistDir === VARIOUS_ARTISTS_DIR ? VARIOUS_SHORT_NAME : artistDir
    initialDir = pinyinInitial(initialSource)
    segments.push(initialDir)
  }
  segments.push(artistDir, albumDir)
  return { segments, initialDir, artistDir, albumDir, groupMode }
}
