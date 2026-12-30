/**
 * 回归：歌单重复检测与网络歌单同步的「严格同歌名-歌手」口径。
 * - 判重必须同歌名 + 同主歌手；不同歌手同名不算重复
 * - Live / 现场 / Remix / DJ 等版本视为不同一首歌，不能互相覆盖或吞掉
 * - 同步网络歌单只追加缺失曲目，并同步已存在曲目的网络元数据
 */
import test from 'node:test'
import assert from 'node:assert/strict'

if (typeof globalThis.localStorage === 'undefined') {
  const mem = new Map()
  globalThis.localStorage = {
    getItem: (k) => (mem.has(String(k)) ? mem.get(String(k)) : null),
    setItem: (k, v) => mem.set(String(k), String(v)),
    removeItem: (k) => mem.delete(String(k)),
    clear: () => mem.clear(),
  }
}

import {
  findPlaylistDuplicateGroups,
  buildKeepKeysFromPolicy,
  collectKeysToRemove,
  normalizePlaylistTrackKey,
} from '../../src/utils/playlistDedup.js'
import {
  createPlaylist,
  addTracksToPlaylist,
  getCustomPlaylist,
  updatePlaylist,
  refreshImportedPlaylistFromNetwork,
  initLibraryUserData,
  syncPlaylistLocalTracks,
} from '../../src/stores/library.js'

function makeApi(remoteList, info = { name: '测试歌单', img: '' }) {
  return {
    playlist: {
      fetch: async () => ({ ok: true, data: { list: remoteList, info } }),
    },
    library: {
      tracks: async () => ({ ok: true, data: [], total: 0 }),
    },
  }
}

test('重复分组要求同歌名 + 同歌手，Live/Remix/DJ 版不算重复', () => {
  const tracks = [
    { key: 'a1', name: '晴天', singer: '周杰伦' },
    { key: 'a2', name: '晴天', singer: '周杰伦' },
    { key: 'b1', name: '晴天 (Live)', singer: '周杰伦' },
    { key: 'b2', name: '晴天 (现场版)', singer: '周杰伦' },
    { key: 'c1', name: '晴天', singer: '邓紫棋' },
    { key: 'd1', name: '沈园外 (DJ版)', singer: '阿YueYue' },
    { key: 'd2', name: '沈园外', singer: '阿YueYue' },
    { key: 'e1', name: '晴天', singer: '周杰伦' },
  ]
  const groups = findPlaylistDuplicateGroups(tracks)
  assert.equal(groups.length, 1, '只有两条「晴天 - 周杰伦」构成重复')
  assert.equal(groups[0].items.length, 3)
  assert.deepEqual(groups[0].items.map((i) => i.track.key), ['a1', 'a2', 'e1'])
  const keep = buildKeepKeysFromPolicy(groups, 'keep-first')
  assert.deepEqual(collectKeysToRemove(tracks, groups, keep), ['a2', 'e1'])
})

test('严格身份键保留版本、归一一繁简与空白，歌手取主唱', () => {
  assert.equal(normalizePlaylistTrackKey({ name: '晴天 (Live)', singer: '周杰伦' }),
    normalizePlaylistTrackKey({ name: '晴天（live）', singer: '周 杰伦' }))
  assert.notEqual(normalizePlaylistTrackKey({ name: '晴天 (Live)', singer: '周杰伦' }),
    normalizePlaylistTrackKey({ name: '晴天', singer: '周杰伦' }))
  assert.notEqual(normalizePlaylistTrackKey({ name: '晴天', singer: '周杰伦' }),
    normalizePlaylistTrackKey({ name: '晴天', singer: '邓紫棋' }))
  assert.equal(normalizePlaylistTrackKey({ name: '晴天', singer: '周杰伦 / 林俊杰' }),
    normalizePlaylistTrackKey({ name: '晴天', singer: '周杰伦' }))
})

test('网络歌单同步只追加缺失曲目，Live 版不会被原版吞掉', async () => {
  await initLibraryUserData({ library: { userData: { get: async () => ({ ok: true, data: {} }), save: async () => ({ ok: true }) } } }, { id: 'test_strict_remote_1' })
  const pl = createPlaylist('严格同步测试', { playlistType: 'imported', importSource: 'tx', importUrl: 'https://example.com/pl/strict1' })
  addTracksToPlaylist(pl.id, [
    { key: 'tx:1', name: '晴天', singer: '周杰伦', songId: 's1', source: 'tx' },
    { key: 'tx:2', name: '晴天 (Live)', singer: '周杰伦', songId: 's2', source: 'tx' },
  ], 'tx')

  const remote = [
    { key: 'tx:1', name: '晴天', singer: '周杰伦', songId: 's1', albumId: 'alb-1', source: 'tx' },
    { key: 'tx:2', name: '晴天 (Live)', singer: '周杰伦', songId: 's2', source: 'tx' },
    { key: 'tx:3', name: '晴天 (Live)', singer: '邓紫棋', songId: 's3', source: 'tx' },
    { key: 'tx:4', name: '稻香', singer: '周杰伦', songId: 's4', source: 'tx' },
    { key: 'tx:5', name: '稻香', singer: '周杰伦', songId: 's5', source: 'tx' },
  ]
  const result = await refreshImportedPlaylistFromNetwork(makeApi(remote), pl.id)
  assert.equal(result.added, 2, '仅追加「邓紫棋 Live 版」和「稻香」，歌单自身重复只算一次')
  const finalPl = getCustomPlaylist(pl.id)
  assert.equal(finalPl.trackKeys.length, 4)
  assert.equal(finalPl.trackSnapshots['tx:1'].albumId, 'alb-1', '已存在曲目同步网络元数据')
  assert.ok(finalPl.lastRemoteSyncedAt > 0)
})

test('原版已同步本地时，网络新增 Live 版仍应作为新曲目加入', async () => {
  await initLibraryUserData({ library: { userData: { get: async () => ({ ok: true, data: {} }), save: async () => ({ ok: true }) } } }, { id: 'test_strict_remote_2' })
  const pl = createPlaylist('原版本地化测试', { playlistType: 'imported', importSource: 'tx', importUrl: 'https://example.com/pl/strict2' })
  addTracksToPlaylist(pl.id, [
    { key: 'tx:1', name: '晴天', singer: '周杰伦', songId: 's1', source: 'tx' },
  ], 'tx')
  syncPlaylistLocalTracks(pl.id, [
    { key: 'local:/m/qing.flac', filePath: '/m/qing.flac', name: '晴天', singer: '周杰伦' },
  ])

  const remote = [
    { key: 'tx:1', name: '晴天', singer: '周杰伦', songId: 's1', source: 'tx' },
    { key: 'tx:2', name: '晴天 (Live)', singer: '周杰伦', songId: 's2', source: 'tx' },
  ]
  const result = await refreshImportedPlaylistFromNetwork(makeApi(remote), pl.id)
  assert.equal(result.added, 1, 'Live 版不能被已同步的原版身份吞掉')
  const finalPl = getCustomPlaylist(pl.id)
  assert.equal(finalPl.trackKeys.length, 2)
  assert.equal(finalPl.trackKeys.filter((k) => k === 'tx:2').length, 1)
})

test('旧数据无 syncedFromKeys 时按严格身份兜底，Live 版仍可独立入库', async () => {
  await initLibraryUserData({ library: { userData: { get: async () => ({ ok: true, data: {} }), save: async () => ({ ok: true }) } } }, { id: 'test_strict_remote_3' })
  const pl = createPlaylist('旧数据兜底测试', { playlistType: 'imported', importSource: 'tx', importUrl: 'https://example.com/pl/strict3' })
  updatePlaylist(pl.id, {
    trackKeys: ['local:/m/qing.flac'],
    trackSnapshots: {
      'local:/m/qing.flac': { key: 'local:/m/qing.flac', name: '晴天', singer: '周杰伦', localPath: '/m/qing.flac', source: 'local' },
    },
  })
  const remote = [
    { key: 'tx:1', name: '晴天', singer: '周杰伦', source: 'tx' },
    { key: 'tx:2', name: '晴天 (Live)', singer: '周杰伦', source: 'tx' },
  ]
  const result = await refreshImportedPlaylistFromNetwork(makeApi(remote), pl.id)
  assert.equal(result.added, 1, '原版被旧身份键识别为已存在，Live 版作为新曲目追加')
  const finalPl = getCustomPlaylist(pl.id)
  assert.equal(finalPl.trackKeys.length, 2)
})
