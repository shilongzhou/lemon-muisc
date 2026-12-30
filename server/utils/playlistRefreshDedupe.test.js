/**
 * 回归：网络歌单自动刷新时，之前已「同步本地」的曲目不能被当成新曲目重复加回。
 *
 * 现场问题：同步本地会把网络 key（如 tx:1）换成 local:/path，原网络 key 从
 * trackKeys 消失。刷新时远端仍返回 tx:1，旧逻辑只按 trackKeys 判重 → 判定为
 * 新曲目 → 重新插入歌单，导致每刷新一次就多一份。
 *
 * 修复：同步时在 local 快照记录 syncedFromKeys / syncedSongId / syncedSongmid；
 * 刷新时构建反查表，命中即视为已存在，并兼容旧数据按身份键兜底。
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
  syncPlaylistLocalTracks,
  refreshImportedPlaylistFromNetwork,
  createPlaylist,
  addTracksToPlaylist,
  getCustomPlaylist,
  initLibraryUserData,
} from '../../src/stores/library.js'

const store = {
  library: {
    userData: {
      get: async () => ({ ok: true, data: {} }),
      save: async () => ({ ok: true }),
    },
  },
}

function makeApi(remoteList) {
  return {
    playlist: {
      fetch: async () => ({ ok: true, data: { list: remoteList, info: { name: '测试歌单' } } }),
    },
    library: {
      tracks: async () => ({ ok: true, data: [], total: 0 }),
    },
  }
}

test('已同步曲目在刷新后不会被重复添加（显式 syncedFromKeys）', async () => {
  await initLibraryUserData(store, { id: 'test_refresh_dedupe_1' })
  const pl = createPlaylist('刷新去重测试', { playlistType: 'imported', importSource: 'tx', importUrl: 'https://example.com/pl/1' })
  addTracksToPlaylist(pl.id, [
    { key: 'tx:1', name: '沈园外', singer: '阿YueYue', songId: 's1', source: 'tx' },
    { key: 'tx:2', name: '晴天', singer: '周杰伦', songId: 's2', source: 'tx' },
  ], 'tx')

  const full = [
    { key: 'local:/m/shen.flac', filePath: '/m/shen.flac', name: '沈园外', singer: '阿YueYue' },
    { key: 'local:/m/qing.flac', filePath: '/m/qing.flac', name: '晴天', singer: '周杰伦' },
  ]
  const synced = syncPlaylistLocalTracks(pl.id, full)
  assert.equal(synced.matched, 2)
  const afterSync = getCustomPlaylist(pl.id)
  assert.equal(afterSync.trackKeys.filter((k) => k.startsWith('local:')).length, 2)

  // 远端返回同样两首 + 1 首新增
  const remote = [
    { key: 'tx:1', name: '沈园外', singer: '阿YueYue', songId: 's1', source: 'tx' },
    { key: 'tx:2', name: '晴天', singer: '周杰伦', songId: 's2', source: 'tx' },
    { key: 'tx:3', name: '新歌', singer: '某人', songId: 's3', source: 'tx' },
  ]
  const api = makeApi(remote)
  const result = await refreshImportedPlaylistFromNetwork(api, pl.id)

  // 只新增 1 首；已同步的两首不应重复加回
  assert.equal(result.added, 1)
  const finalPl = getCustomPlaylist(pl.id)
  assert.equal(finalPl.trackKeys.length, 3)
  const localKeys = finalPl.trackKeys.filter((k) => k.startsWith('local:'))
  assert.equal(localKeys.length, 2, '两首已同步曲目仍各只有一条本地 key')
})

test('旧数据无 syncedFromKeys 时按身份键兜底，也不会重复添加', async () => {
  await initLibraryUserData(store, { id: 'test_refresh_dedupe_2' })
  const pl = createPlaylist('旧数据去重测试', { playlistType: 'imported', importSource: 'tx', importUrl: 'https://example.com/pl/2' })
  addTracksToPlaylist(pl.id, [
    { key: 'tx:1', name: '沈园外', singer: '阿YueYue', source: 'tx' },
  ], 'tx')

  // 模拟旧版同步结果：key 已换成 local，但快照没有 syncedFromKeys
  const cur = getCustomPlaylist(pl.id)
  const snaps = { ...cur.trackSnapshots }
  delete snaps['tx:1']
  snaps['local:/m/shen.flac'] = {
    key: 'local:/m/shen.flac',
    name: '沈园外',
    singer: '阿YueYue',
    localPath: '/m/shen.flac',
    source: 'local',
  }
  const { updatePlaylist } = await import('../../src/stores/library.js')
  updatePlaylist(pl.id, { trackKeys: ['local:/m/shen.flac'], trackSnapshots: snaps })

  const remote = [
    { key: 'tx:1', name: '沈园外', singer: '阿YueYue', source: 'tx' },
    { key: 'tx:9', name: '另一首', singer: '某歌手', source: 'tx' },
  ]
  const api = makeApi(remote)
  const result = await refreshImportedPlaylistFromNetwork(api, pl.id)
  assert.equal(result.added, 1, '已同步曲目按身份识别，只新增另一首')
  const finalPl = getCustomPlaylist(pl.id)
  assert.equal(finalPl.trackKeys.length, 2)
})
