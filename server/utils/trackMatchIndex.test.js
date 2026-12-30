import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createTrackMatchIndex,
  findLocalMatchForTrack,
  isSameSongForLibraryMatch,
} from '../../src/utils/trackMatch.js'

/** 原实现：对每首网络曲目线性扫描全库做身份匹配 */
function legacyFind(onlineTrack, libraryTracks, minScore = 7) {
  for (const local of libraryTracks) {
    if (isSameSongForLibraryMatch(onlineTrack, {
      name: local?.name || local?.title || '',
      singer: local?.singer || local?.artist || '',
    })) return local
  }
  return null
}

const library = [
  { key: 'local:1', name: '晴天', singer: '周杰伦', album: '叶惠美', source: 'local' },
  { key: 'local:2', name: '晴天 (Live)', singer: '周杰伦', album: '演唱会', source: 'local' },
  { key: 'local:3', name: 'JENNY我不会', singer: '蔡依林', album: 'J-Game', source: 'local' },
  { key: 'local:4', name: '沈园外', singer: '阿YueYue', album: '沈园外', source: 'local' },
  { key: 'local:5', name: '起風了', singer: '買辣椒也用券', album: '起風了', source: 'local' },
  { key: 'local:6', name: '平凡日子里的挣扎', singer: '曾抖抖', album: '单曲', source: 'local' },
]

test('索引版身份匹配与线性扫描完全一致（含繁简/空格/歌手主唱/重复键首个）', () => {
  const index = createTrackMatchIndex(library)
  assert.ok(index)
  const cases = [
    { name: '晴天', singer: '周杰伦', source: 'tx' },
    { name: '晴天 (Live)', singer: '周杰伦 / 某某', source: 'tx' },
    { name: 'Jenny 我不會', singer: '蔡依林', source: 'kg' },
    { name: '起风了', singer: '买辣椒也用券', source: 'tx' },
    { name: '平凡日子里的挣扎', singer: '曾抖抖', source: 'tx' },
    { name: '完全不存在的歌', singer: '未知歌手', source: 'tx' },
  ]
  for (const c of cases) {
    const expected = legacyFind(c, library)
    const actual = findLocalMatchForTrack(c, index)
    assert.equal(actual?.key ?? null, expected?.key ?? null, `case ${c.name}`)
    // 传入原始数组时同样应得到一致结果
    assert.equal(findLocalMatchForTrack(c, library)?.key ?? null, expected?.key ?? null)
  }
})

test('score 与 dupKey 兜底仍生效（DJ版/Remix 版本后缀）', () => {
  const index = createTrackMatchIndex(library)
  const found = findLocalMatchForTrack({ name: '沈园外(DJ版)', singer: '阿YueYue', source: 'tx' }, index)
  assert.equal(found?.key, 'local:4')
})

test('空曲库与空输入安全返回', () => {
  assert.equal(findLocalMatchForTrack(null, createTrackMatchIndex(library)), null)
  assert.equal(findLocalMatchForTrack({ name: '晴天', singer: '周杰伦' }, []), null)
  assert.equal(findLocalMatchForTrack({ name: '', singer: '' }, createTrackMatchIndex(library)), null)
})

test('2.8 万首曲库 × 200 首网络歌单：索引版远快于线性身份扫描', () => {
  const big = []
  for (let i = 0; i < 28000; i += 1) {
    big.push({ key: `local:${i}`, name: `测试歌曲${i}`, singer: `歌手${i % 300}`, source: 'local' })
  }
  // 把 200 首歌单曲目放进曲库中段，确保线性扫描必须遍历大量记录
  for (let i = 0; i < 200; i += 1) {
    big[10000 + i * 50] = { key: `hit:${i}`, name: `网络热歌${i}`, singer: `歌手${i}`, source: 'local' }
  }
  const queries = Array.from({ length: 200 }, (_, i) => ({
    name: `网络热歌${i}`, singer: `歌手${i}`, source: 'tx',
  }))

  const t0 = Date.now()
  for (const q of queries) findLocalMatchForTrack(q, big)
  const linearMs = Date.now() - t0

  const index = createTrackMatchIndex(big)
  const t1 = Date.now()
  const hits = queries.map((q) => findLocalMatchForTrack(q, index))
  const indexedMs = Date.now() - t1

  assert.equal(hits.filter(Boolean).length, 200)
  assert.ok(hits.every((h, i) => h.key === `hit:${i}`))
  assert.ok(indexedMs < linearMs, `indexed ${indexedMs}ms should be faster than linear ${linearMs}ms`)
})
