/**
 * 回归测试：歌单「同步本地」对 DJ/Remix 等版本曲目的匹配。
 *
 * 对应用户故障：歌单里 661 首 QQ 音乐网络曲目，其中大量带「(DJ版)/(DJ名龙版)」
 * 等版本后缀，网盘曲库里其实有同曲原版，但旧算法匹配不上 → 同步本地只有 9.2%。
 *
 * 修复策略（保守）：
 *   1. 精确匹配（统一同曲身份 + score）保持优先 —— 库里有同名版本时先命中它；
 *   2. 全部失败后，用 songDupKey 剥版本 + 主歌手兜底 —— 只在库里无同名版本时生效。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { findLocalMatchForTrack } from '../../src/utils/trackMatch.js'

test('精确匹配优先：库里同时有原版和 DJ 版时，网络 DJ 版应命中 DJ 版本身', () => {
  const lib = [
    { name: '沈园外', singer: '阿YueYue', filePath: '/orig.mp3' },
    { name: '沈园外 (DJ版)', singer: '阿YueYue', filePath: '/dj.mp3' },
  ]
  const hit = findLocalMatchForTrack({ name: '沈园外 (DJ版)', singer: '阿YueYue' }, lib)
  assert.equal(hit.filePath, '/dj.mp3', '应精确命中库里的 DJ 版，而非兜底到原版')
})

test('兜底剥版本：库里只有原版时，网络 DJ 版应匹配到原版', () => {
  const lib = [
    { name: '牡丹亭', singer: '浅影阿', filePath: '/orig.mp3' },
  ]
  const hit = findLocalMatchForTrack({ name: '牡丹亭 (DJ筱轩版)', singer: '浅影阿' }, lib)
  assert.equal(hit.filePath, '/orig.mp3', 'DJ 版应剥版本后匹配到原版')
})

test('兜底覆盖常见版本后缀：DJ名龙版 / Remix / R&B动感版', () => {
  const lib = [
    { name: '错季', singer: '秋原依', filePath: '/cuoti.mp3' },
    { name: '列车开往春天', singer: '就是南方凯', filePath: '/lieche.mp3' },
    { name: '雨蝶 (微醺版)', singer: '微醺卡带', filePath: '/yudie.mp3' },
  ]
  assert.equal(
    findLocalMatchForTrack({ name: '错季 (DJ名龙版)', singer: '秋原依' }, lib)?.filePath,
    '/cuoti.mp3'
  )
  assert.equal(
    findLocalMatchForTrack({ name: '列车开往春天 (Remix|DJ沈乐版)', singer: '就是南方凯' }, lib)?.filePath,
    '/lieche.mp3'
  )
  assert.equal(
    findLocalMatchForTrack({ name: '雨蝶 (R&B动感版)', singer: '微醺卡带 / DJ小西' }, lib)?.filePath,
    '/yudie.mp3'
  )
})

test('兜底不制造错配：主歌手不同必须拒绝', () => {
  const lib = [
    { name: '隔岸', singer: '姚六一', filePath: '/wrong.mp3' },
  ]
  const hit = findLocalMatchForTrack({ name: '隔岸 (DJ女版)', singer: '可楼' }, lib)
  assert.equal(hit, null, '歌手不同不应匹配，避免「同步本地」把歌配错人')
})

test('兜底对完全无关的曲目仍返回 null', () => {
  const lib = [
    { name: '晴天', singer: '周杰伦', filePath: '/qt.mp3' },
  ]
  assert.equal(findLocalMatchForTrack({ name: '告白气球', singer: '周杰伦' }, lib), null)
  assert.equal(findLocalMatchForTrack({ name: '晴天', singer: '邓紫棋' }, lib), null)
})

test('性能与稳定性：同一曲库数组重复调用应命中缓存，结果一致', () => {
  const lib = Array.from({ length: 500 }, (_, i) => ({
    name: `测试歌曲${i}`,
    singer: `歌手${i}`,
    filePath: `/t${i}.mp3`,
  }))
  const q = { name: '测试歌曲42 (DJ版)', singer: '歌手42' }
  const a = findLocalMatchForTrack(q, lib)
  const b = findLocalMatchForTrack(q, lib)
  assert.equal(a?.filePath, '/t42.mp3')
  assert.equal(b?.filePath, '/t42.mp3')
})
