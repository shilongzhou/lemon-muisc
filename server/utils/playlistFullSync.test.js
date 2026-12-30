/**
 * 回归：「同步本地」必须用全量曲库，而不是分页工作集（默认 50 首）。
 * 用户现场：歌单 795 首网盘曲目，点同步提示「未发现新的本地匹配」，
 * 但用全量 5042 首跑同一算法能命中 385 首。
 */
import test from 'node:test'
import assert from 'node:assert/strict'

// store 的持久化会写 localStorage；Node 下补一个最小实现，避免 debounce 异步报错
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
  fetchFullLibraryForMatch,
  syncPlaylistLocalTracks,
  createPlaylist,
  addTracksToPlaylist,
  initLibraryUserData,
} from '../../src/stores/library.js'

function makeApi(tracks) {
  const calls = []
  return {
    calls,
    library: {
      tracks: async (params = {}) => {
        calls.push(params)
        if (String(params.all || '') === '1') {
          return { ok: true, data: tracks, total: tracks.length }
        }
        const page = Number(params.page) || 1
        const limit = Number(params.limit) || 50
        return { ok: true, data: tracks.slice((page - 1) * limit, page * limit), total: tracks.length }
      },
    },
  }
}

test('fetchFullLibraryForMatch uses all=1 and maps local keys', async () => {
  const api = makeApi([
    { filePath: '/music/a.flac', title: '沈园外', artist: '阿YueYue' },
    { filePath: '/music/b.flac', title: '晴天', artist: '周杰伦' },
  ])
  const list = await fetchFullLibraryForMatch(api)
  assert.equal(list.length, 2)
  assert.equal(list[0].key, 'local:/music/a.flac')
  assert.equal(list[0].name, '沈园外')
  assert.ok(api.calls.some((p) => String(p.all || '') === '1'))
})

test('fetchFullLibraryForMatch falls back to pages when all=1 fails', async () => {
  const seen = []
  const api = {
    library: {
      tracks: async (params = {}) => {
        seen.push(params)
        if (String(params.all || '') === '1') throw new Error('not supported')
        const page = Number(params.page) || 1
        const limit = Number(params.limit) || 1000
        const all = Array.from({ length: 1201 }, (_, i) => ({ filePath: `/m/${i}.flac`, title: `t${i}`, artist: 'x' }))
        return { ok: true, data: all.slice((page - 1) * limit, page * limit), total: all.length }
      },
    },
  }
  const list = await fetchFullLibraryForMatch(api)
  assert.equal(list.length, 1201)
  assert.equal(seen.filter((p) => p.page === 2).length >= 1, true)
})

test('syncPlaylistLocalTracks uses passed full library instead of 50-track workset', async () => {
  const store = {
    library: {
      userData: {
        get: async () => ({ ok: true, data: {} }),
        save: async () => ({ ok: true }),
      },
    },
  }
  await initLibraryUserData(store, { id: 'test_full_sync' })

  const pl = createPlaylist('全量匹配测试', {})
  assert.ok(pl?.id)
  addTracksToPlaylist(pl.id, [
    { key: 'tx:1', name: '沈园外 (DJ版)', singer: '阿YueYue', source: 'tx' },
    { key: 'tx:2', name: '晴天', singer: '周杰伦', source: 'tx' },
  ], 'tx')

  const workset = [
    { key: 'local:/m/unrelated.flac', filePath: '/m/unrelated.flac', name: '无关歌曲', singer: '路人' },
  ]
  const full = [
    ...workset,
    { key: 'local:/m/shen.flac', filePath: '/m/shen.flac', name: '沈园外', singer: '阿YueYue' },
    { key: 'local:/m/qing.flac', filePath: '/m/qing.flac', name: '晴天', singer: '周杰伦' },
  ]

  const small = syncPlaylistLocalTracks(pl.id, workset)
  assert.equal(small.matched, 0)

  // 严格版本口径：DJ 版与原版视为不同歌曲，库里只有原版时不兜底合并
  const big = syncPlaylistLocalTracks(pl.id, full)
  assert.equal(big.matched, 1)
  assert.equal(big.playlist.trackKeys.filter((k) => String(k).startsWith('local:')).length, 1)

  // 库里补上同名 DJ 版后，剩余网络曲目也精确匹配到自己的 DJ 版本
  const withDj = [...full, { key: 'local:/m/shen-dj.flac', filePath: '/m/shen-dj.flac', name: '沈园外 (DJ版)', singer: '阿YueYue' }]
  const both = syncPlaylistLocalTracks(pl.id, withDj)
  assert.equal(both.matched, 1)
  assert.equal(both.playlist.trackKeys.filter((k) => String(k).startsWith('local:')).length, 2)
})
