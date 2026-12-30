/**
 * 回归：文件管理「整理」支持与下载分组一致的拼音归类结构。
 *   fixed  : 目标/歌手/专辑
 *   pinyin : 目标/A-Z字母/歌手/专辑
 *   auto   : 跟随 download.savePathGroupBy（pinyin 时同上）
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  resolveOrganizeGroupMode,
  resolveOrganizeDestSegments,
  safeBaseName,
  albumToDirName,
} from './organizePath.js'

test('resolveOrganizeGroupMode：fixed/pinyin 显式，auto 跟随下载设置', () => {
  assert.equal(resolveOrganizeGroupMode('fixed', {}), 'fixed')
  assert.equal(resolveOrganizeGroupMode('pinyin', {}), 'pinyin')
  assert.equal(resolveOrganizeGroupMode('auto', {}), 'fixed', '下载未设拼音时 auto=fixed')
  assert.equal(resolveOrganizeGroupMode('auto', { 'download.savePathGroupBy': 'pinyin' }), 'pinyin')
  assert.equal(resolveOrganizeGroupMode('auto', { 'download.savePathGroupBy': 'artist' }), 'fixed')
  assert.equal(resolveOrganizeGroupMode('', { 'download.savePathGroupBy': 'pinyin' }), 'pinyin', '空值等同 auto')
})

test('fixed 结构：目标/歌手/专辑，不产生首字母层', () => {
  const r = resolveOrganizeDestSegments(
    { artist: '周杰伦', album: '七里香' },
    { artistMode: 'primary', groupMode: 'fixed' },
  )
  assert.equal(r.groupMode, 'fixed')
  assert.deepEqual(r.segments, ['周杰伦', '七里香'])
  assert.equal(r.initialDir, '')
})

test('pinyin 结构：中文歌手按拼音首字母，英文按大写字母', () => {
  const zh = resolveOrganizeDestSegments(
    { artist: '周杰伦', album: '七里香' },
    { artistMode: 'primary', groupMode: 'pinyin' },
  )
  assert.equal(zh.initialDir, 'Z')
  assert.deepEqual(zh.segments, ['Z', '周杰伦', '七里香'])

  const en = resolveOrganizeDestSegments(
    { artist: 'beyond', album: '海阔天空' },
    { artistMode: 'primary', groupMode: 'pinyin' },
  )
  assert.equal(en.initialDir, 'B')
  assert.deepEqual(en.segments, ['B', 'beyond', '海阔天空'])
})

test('pinyin + auto 跟随下载设置：下载为拼音归类时整理也产生 A-Z 层', () => {
  const r = resolveOrganizeDestSegments(
    { albumArtist: '陈奕迅', album: '富士山下' },
    { artistMode: 'primary', groupMode: 'auto' },
    { 'download.savePathGroupBy': 'pinyin' },
  )
  assert.equal(r.groupMode, 'pinyin')
  assert.deepEqual(r.segments, ['C', '陈奕迅', '富士山下'])
})

test('多歌手 various：归档到群星，首字母取 Q，与下载分组口径一致', () => {
  const r = resolveOrganizeDestSegments(
    { artist: '周杰伦', albumArtist: '周杰伦 feat. 林俊杰', album: '合辑' },
    { artistMode: 'various', groupMode: 'pinyin' },
  )
  assert.equal(r.artistDir, '群星 (Various Artists)')
  assert.equal(r.initialDir, 'Q')
  assert.deepEqual(r.segments, ['Q', '群星 (Various Artists)', '合辑'])
})

test('多歌手 primary：取第一位歌手，首字母按其算', () => {
  const r = resolveOrganizeDestSegments(
    { artist: '周杰伦/林俊杰', album: '合辑' },
    { artistMode: 'primary', groupMode: 'pinyin' },
  )
  assert.equal(r.initialDir, 'Z')
  assert.deepEqual(r.segments, ['Z', '周杰伦', '合辑'])
})

test('专辑艺术家优先于歌手；未知专辑/非法目录字符被清洗', () => {
  const r = resolveOrganizeDestSegments(
    { albumArtist: '五月天', artist: '别的歌手', album: '未知专辑' },
    { artistMode: 'primary', groupMode: 'pinyin' },
  )
  assert.equal(r.artistDir, '五月天')
  assert.equal(r.albumDir, '未知专辑')
  assert.equal(r.initialDir, 'W')
  assert.equal(albumToDirName('A/B:C'), 'ABC')
  assert.equal(safeBaseName('a/b:c.mp3'), 'a_b_c.mp3')
})

test('无歌手无专辑：兜底目录仍产出，不抛错', () => {
  const r = resolveOrganizeDestSegments({}, { artistMode: 'primary', groupMode: 'pinyin' })
  assert.equal(r.artistDir, '未知歌手')
  assert.ok(r.initialDir)
  assert.equal(r.segments.length, 3)
})
