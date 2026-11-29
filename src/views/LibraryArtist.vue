<template>
  <div class="library-artist-page">
    <div class="page-header-row">
      <button class="btn-ghost btn-sm" @click="$router.back()">← 返回</button>
      <div class="page-title">歌手</div>
    </div>

    <div v-if="loading && !artist" class="loading card">正在加载音乐库…</div>
    <div v-else-if="!artist" class="empty card">
      <p>未找到该歌手</p>
      <router-link to="/library/artists" class="btn-ghost btn-sm">浏览全部歌手</router-link>
    </div>
    <template v-else>
      <section class="artist-hero card">
        <div class="artist-hero-cover">
          <CoverArt v-if="artist.cover" :src="artist.cover" />
          <div v-else class="artist-avatar-fallback">{{ artistInitial(artist.name) }}</div>
        </div>
        <div class="artist-hero-info">
          <p class="artist-hero-label">歌手</p>
          <h1 class="artist-hero-title">{{ artist.name }}</h1>
          <p class="artist-hero-meta">{{ artistTrackTotal }} 首 · {{ artist.albumCount }} 张专辑</p>
          <p
            v-if="artist.desc"
            class="artist-hero-desc"
            :class="{ expanded: descExpanded }"
          >{{ artist.desc }}</p>
          <button
            v-if="artist.desc && artist.desc.length > 90"
            type="button"
            class="btn-ghost btn-xs artist-desc-toggle"
            @click="descExpanded = !descExpanded"
          >{{ descExpanded ? '收起简介' : '展开简介' }}</button>
          <p v-else-if="bioLoading" class="artist-hero-desc muted">正在获取歌手简介…</p>
          <div class="artist-hero-actions">
            <button class="btn-primary btn-sm" :disabled="!artist.tracks.length" @click="playAll">播放全部</button>
            <button class="btn-ghost btn-sm" :disabled="!artist.tracks.length" @click="shufflePlay">随机播放</button>
            <button class="btn-ghost btn-sm" :disabled="!artist.tracks.length" @click="queueAll">加入试听列表</button>
            <button
              v-if="hasDlnaCastActivity"
              class="btn-ghost btn-sm"
              type="button"
              :disabled="!castBatchCount || castBusy"
              @click="castBatch"
            >{{ castBusy ? '加入中…' : (selectedCount ? `投送当前勾选 (${selectedCount})` : '全部加入投屏') }}</button>
            <button
              class="btn-ghost btn-sm"
              type="button"
              :class="{ 'fav-active': artistFavorited }"
              @click="onToggleArtistFavorite"
            >
              {{ artistFavorited ? '已收藏歌手' : '收藏歌手' }}
            </button>
          </div>
        </div>
      </section>

      <section class="tracks-panel card">
        <h2 class="section-title">歌曲</h2>
        <div v-if="!artist.tracks.length" class="detail-empty">该歌手暂无歌曲</div>
        <template v-else>
          <div class="track-toolbar">
            <label class="track-select-all">
              <input
                type="checkbox"
                :checked="pageAllSelected"
                :indeterminate.prop="pageSomeSelected && !pageAllSelected"
                @change="toggleSelectPage"
              />
              全选本页
            </label>
            <span v-if="selectedCount" class="batch-count">已选 {{ selectedCount }}</span>
            <button
              v-if="selectedCount"
              type="button"
              class="btn-ghost btn-sm"
              @click="clearSelection"
            >取消勾选</button>
          </div>
          <div class="track-list">
            <div
              v-for="(song, i) in pagedTracks"
              :key="song.key"
              class="track-row"
              :class="{ active: isPlayingSong(song), hovered: hoverKey === song.key }"
              @mouseenter="hoverKey = song.key"
              @mouseleave="hoverKey = ''"
              @dblclick="playOne(song)"
            >
              <label class="track-check" @click.stop>
                <input
                  type="checkbox"
                  :checked="selectedMap.has(song.key)"
                  @change="toggleSelect(song)"
                />
              </label>
              <span class="track-index">{{ listStart + i + 1 }}</span>
              <button
                type="button"
                class="song-cover-btn"
                :class="{ rippling: tappingSongKey === song.key }"
                @click="onTrackCoverClick(song)"
              >
                <div class="song-cover-media">
                  <CoverArt :src="song.picUrl" />
                </div>
                <span class="song-cover-ripple" aria-hidden="true" />
                <span
                  class="song-play-overlay"
                  v-if="showCoverOverlay(song)"
                >
                  <svg v-if="isCoverPauseIcon(song)" viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
                    <rect x="6" y="5" width="4" height="14" rx="1"/>
                    <rect x="14" y="5" width="4" height="14" rx="1"/>
                  </svg>
                  <svg v-else viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
                    <polygon points="7,3 21,12 7,21"/>
                  </svg>
                </span>
              </button>
              <div class="track-meta">
                <div class="track-name">{{ song.name }}</div>
                <TrackMetaLinks
                  class="track-artist"
                  :singer="song.singer"
                  :album="song.album"
                />
                <div class="track-path" :title="trackPath(song)">{{ trackPath(song) }}</div>
                <div class="track-tags">{{ formatTrackTags({ ...song, album: '' }, { audioSpec: true }) }}</div>
              </div>
              <MobileRowActions
                :open="actionsOpenKey === song.key"
                @toggle="toggleRowActions(song.key)"
                @close="actionsOpenKey = ''"
              >
                <button type="button" class="icon-action-btn" title="加入试听列表" @click.stop="queueOne(song)">
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                </button>
                <button
                  v-if="hasDlnaCastActivity"
                  type="button"
                  class="icon-action-btn"
                  :class="{ added: songInCast(song) }"
                  :title="songInCast(song) ? '已在投屏列表' : '添加到投屏播放'"
                  @click.stop="castOne(song)"
                >
                  <svg v-if="songInCast(song)" viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><polyline points="20 6 9 17 4 12" stroke="currentColor" stroke-width="2" fill="none"/></svg>
                  <CastIcon v-else :size="16" />
                </button>
                <button type="button" class="icon-action-btn" title="加入歌单" @click.stop="openPickPlaylist(song)">
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15V6"/><path d="M18.5 18a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z"/><path d="M12 12H3"/><path d="M16 6H3"/><path d="M12 18H3"/></svg>
                </button>
                <button
                  type="button"
                  class="icon-action-btn"
                  :class="{ 'fav-active': isFavorite(song) }"
                  :title="isFavorite(song) ? '取消收藏' : '收藏'"
                  @click.stop="toggleFavorite(song)"
                >
                  <svg viewBox="0 0 24 24" width="16" height="16" :fill="isFavorite(song) ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
                </button>
                <button
                  type="button"
                  class="icon-action-btn danger"
                  title="删除"
                  :disabled="deleteBusy"
                  @click.stop="onDeleteSong(song)"
                >
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                </button>
              </MobileRowActions>
            </div>
          </div>
          <ListPager
            v-model:page="page"
            v-model:page-size="pageSize"
            :total="artistTrackTotal"
          />
        </template>
      </section>
    </template>

    <div v-if="toast" class="toast" :class="toast.type">{{ toast.text }}</div>

    <PickPlaylistModal
      v-if="pickPlaylistTrack"
      :track="pickPlaylistTrack"
      source="local"
      @close="pickPlaylistTrack = null"
      @added="onAddedToPlaylist"
    />
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { useRoute } from 'vue-router'
import { api } from '../api.js'
import PickPlaylistModal from '../components/PickPlaylistModal.vue'
import CoverArt from '../components/CoverArt.vue'
import MobileRowActions from '../components/MobileRowActions.vue'
import CastIcon from '../components/CastIcon.vue'
import ListPager from '../components/ListPager.vue'
import TrackMetaLinks from '../components/TrackMetaLinks.vue'
import { useListPageSize, resolveLoadedTotal } from '../composables/useListPageSize.js'
import { formatTrackTags } from '../utils/format.js'
import { confirmDeleteLibraryTrack } from '../utils/deleteLibraryFile.js'
import {
  playItem, addToQueue, isInQueue, isPlayingItem, isPaused,
  hasDlnaCastActivity, isInCastQueue, requestAddToCastQueue, requestAddManyToCastQueue,
} from '../stores/player.js'
import {
  libraryScanned,
  artistFromId,
  scanLibrary,
  isFavorite,
  toggleFavorite,
  isFavoriteArtist,
  toggleFavoriteArtist,
  fetchLibraryTracksPage,
  fetchLibraryAlbums,
  fetchLibraryArtists,
  fetchAllLibraryTracks,
  localCoverUrl,
} from '../stores/library.js'

const route = useRoute()
const artistId = ref('')
const artist = ref(null)
const loading = ref(false)
const bioLoading = ref(false)
const descExpanded = ref(false)
const page = ref(1)
let bioSeq = 0
const { pageSize } = useListPageSize()
const hoverKey = ref('')
const actionsOpenKey = ref('')

function toggleRowActions(key) {
  actionsOpenKey.value = actionsOpenKey.value === key ? '' : key
}
const tappingSongKey = ref('')
const coverPendingPauseKey = ref('')
const isNarrow = ref(false)
const toast = ref(null)
const pickPlaylistTrack = ref(null)
const deleteBusy = ref(false)
const castBusy = ref(false)
/** @type {import('vue').Ref<Map<string, any>>} */
const selectedMap = ref(new Map())
let narrowMq = null

const artistFavorited = computed(() => (artist.value ? isFavoriteArtist(artist.value) : false))
const artistTrackTotal = computed(() => artist.value?.trackCount || 0)
const listStart = computed(() => (page.value - 1) * pageSize.value)
const pagedTracks = computed(() => {
  const tracks = artist.value?.tracks || []
  const size = Math.max(1, Number(pageSize.value) || 20)
  if (tracks.length <= size) return tracks
  const start = (page.value - 1) * size
  return tracks.slice(start, start + size)
})
const selectedCount = computed(() => selectedMap.value.size)
const castBatchCount = computed(() => selectedCount.value || artistTrackTotal.value || pagedTracks.value.length)
const pageAllSelected = computed(() => (
  pagedTracks.value.length > 0 && pagedTracks.value.every((s) => selectedMap.value.has(s.key))
))
const pageSomeSelected = computed(() => (
  pagedTracks.value.some((s) => selectedMap.value.has(s.key))
))

function toggleSelect(song) {
  if (!song?.key) return
  const next = new Map(selectedMap.value)
  if (next.has(song.key)) next.delete(song.key)
  else next.set(song.key, song)
  selectedMap.value = next
}

function toggleSelectPage() {
  const next = new Map(selectedMap.value)
  if (pageAllSelected.value) {
    for (const s of pagedTracks.value) next.delete(s.key)
  } else {
    for (const s of pagedTracks.value) next.set(s.key, s)
  }
  selectedMap.value = next
}

function clearSelection() {
  selectedMap.value = new Map()
}

function onToggleArtistFavorite() {
  if (!artist.value) return
  const added = toggleFavoriteArtist(artist.value)
  showToast(added ? '已收藏歌手' : '已取消收藏歌手', added ? 'success' : 'info')
}

async function loadArtistBio(name) {
  const seq = ++bioSeq
  bioLoading.value = true
  try {
    const res = await api.library.artistInfo(name)
    if (seq !== bioSeq) return
    const info = res?.data || res || {}
    const desc = String(info.desc || '').trim()
    const img = String(info.img || '').trim()
    if (!artist.value || artist.value.name !== name) return
    artist.value = {
      ...artist.value,
      desc: desc || artist.value.desc || '',
      cover: artist.value.cover || img || '',
    }
  } catch {
    // 简介失败不阻断曲目列表
  } finally {
    if (seq === bioSeq) bioLoading.value = false
  }
}

async function loadArtist() {
  const name = artistFromId(artistId.value)
  if (!name) {
    artist.value = null
    return
  }
  loading.value = true
  descExpanded.value = false
  try {
    const [tracksRes, albumsRes, artistsRes] = await Promise.all([
      fetchLibraryTracksPage(api, {
        page: page.value,
        limit: pageSize.value,
        artist: name,
        sort: 'album',
        replace: false,
        syncNavBadge: false,
      }),
      fetchLibraryAlbums(api, { page: 1, limit: 1, artist: name }),
      fetchLibraryArtists(api, { page: 1, limit: 20, q: name, sort: 'count' }),
    ])
    const meta = artistsRes.items.find((a) => a.name === name || a.id === artistId.value)
      || artistsRes.items[0]
    const cover = tracksRes.items.find((t) => t.picUrl)?.picUrl
      || (tracksRes.items[0]?.filePath ? localCoverUrl(tracksRes.items[0].filePath) : '')
    artist.value = {
      id: artistId.value,
      name,
      cover,
      desc: '',
      trackCount: Math.max(
        resolveLoadedTotal(tracksRes.total, page.value, pageSize.value, tracksRes.items.length),
        Number(meta?.trackCount) || 0,
      ),
      albumCount: albumsRes.total,
      tracks: tracksRes.items,
    }
    loadArtistBio(name)
  } catch {
    artist.value = null
  } finally {
    loading.value = false
  }
}

watch(() => route.query.id, (id) => {
  artistId.value = id ? String(id) : ''
  page.value = 1
  selectedMap.value = new Map()
})

watch([artistId, page, pageSize], () => {
  if (artistId.value) loadArtist()
})

function updateNarrow() {
  isNarrow.value = narrowMq?.matches ?? window.innerWidth <= 768
}

onMounted(async () => {
  narrowMq = window.matchMedia('(max-width: 768px)')
  updateNarrow()
  narrowMq.addEventListener('change', updateNarrow)
  if (route.query.id) artistId.value = String(route.query.id)
  if (!libraryScanned.value) {
    try { await scanLibrary(api, { resync: true }) } catch {}
  }
  if (artistId.value) await loadArtist()
})

onUnmounted(() => {
  narrowMq?.removeEventListener('change', updateNarrow)
})

function trackPayload(song) {
  const filePath = song.localPath || song.filePath
  return {
    key: song.key || (filePath ? `local:${filePath}` : ''),
    name: song.name,
    singer: song.singer,
    album: song.album,
    localPath: filePath,
    filePath,
    source: 'local',
    picUrl: song.picUrl,
    lyric: song.lyric,
  }
}

function trackPath(song) {
  return String(song?.localPath || song?.filePath || '').trim()
}

function isPlayingSong(song) {
  return isPlayingItem(trackPayload(song)) && !isPaused.value
}

function isCurrentSong(song) {
  return isPlayingItem(trackPayload(song))
}

function showCoverOverlay(song) {
  return isNarrow.value || hoverKey.value === song.key || isCurrentSong(song)
}

function isCoverPauseIcon(song) {
  if (coverPendingPauseKey.value === song.key) return true
  if (!isCurrentSong(song)) return false
  return !isPaused.value
}

async function playOne(song) {
  try {
    await playItem(trackPayload(song), 'local')
  } catch (e) {
    showToast(e.message || '播放失败', 'error')
  }
}

async function onTrackCoverClick(song) {
  const key = song?.key || ''
  tappingSongKey.value = key
  setTimeout(() => {
    if (tappingSongKey.value === key) tappingSongKey.value = ''
  }, 560)

  if (isCurrentSong(song) && !isPaused.value) {
    coverPendingPauseKey.value = ''
  } else {
    coverPendingPauseKey.value = key
  }

  try {
    await playOne(song)
  } finally {
    if (coverPendingPauseKey.value === key) coverPendingPauseKey.value = ''
  }
}

async function loadAllArtistTracks() {
  const name = artist.value?.name || artistFromId(artistId.value)
  if (!name) return []
  return fetchAllLibraryTracks(api, { artist: name, sort: 'album' })
}

async function playAll() {
  const list = await loadAllArtistTracks()
  if (!list.length) return
  for (const s of list) addToQueue(trackPayload(s), 'local')
  try {
    await playItem(trackPayload(list[0]), 'local')
    showToast(`开始播放：${artist.value?.name || ''}`, 'success')
  } catch (e) {
    showToast(e.message || '播放失败', 'error')
  }
}

async function shufflePlay() {
  const list = [...(await loadAllArtistTracks())]
  if (!list.length) return
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]]
  }
  for (const s of list) addToQueue(trackPayload(s), 'local')
  try {
    await playItem(trackPayload(list[0]), 'local')
    showToast(`随机播放：${artist.value?.name || ''}`, 'success')
  } catch (e) {
    showToast(e.message || '播放失败', 'error')
  }
}

function queueOne(song) {
  const track = trackPayload(song)
  if (isInQueue(track, 'local')) {
    showToast('已在试听列表', 'info')
    return
  }
  addToQueue(track, 'local')
  showToast(`已加入列表: ${song.name}`, 'success')
}

function songInCast(song) {
  return isInCastQueue(trackPayload(song), 'local')
}

async function castOne(song) {
  try {
    const res = await requestAddToCastQueue(trackPayload(song), 'local')
    if (res?.reason === 'cancelled') return
    if (res?.already) {
      showToast('已在投屏列表', 'info')
      return
    }
    if (!res?.ok) {
      showToast(res?.reason === 'inactive' ? '当前没有投屏' : '加入投屏失败', 'error')
      return
    }
    showToast(`已加入投屏: ${song.name}`, 'success')
  } catch (e) {
    showToast(e.message || '加入投屏失败', 'error')
  }
}

function openPickPlaylist(song) {
  pickPlaylistTrack.value = trackPayload(song)
}

function onAddedToPlaylist({ playlist, duplicate }) {
  pickPlaylistTrack.value = null
  if (duplicate) showToast('歌曲已在歌单中', 'info')
  else showToast(`已加入歌单：${playlist?.name || ''}`, 'success')
}

async function onDeleteSong(song) {
  if (!song || deleteBusy.value) return
  deleteBusy.value = true
  try {
    const result = await confirmDeleteLibraryTrack(song)
    if (result.noPath) {
      showToast('未找到该歌曲的本地文件', 'error')
      return
    }
    if (result.cancelled) return
    actionsOpenKey.value = ''
    showToast(`已删除：${song.name}`, 'success')
    if (artist.value.tracks.length <= 1 && page.value > 1) {
      page.value -= 1
    } else {
      await loadArtist()
    }
  } catch (e) {
    showToast(e?.message || '删除失败', 'error')
  } finally {
    deleteBusy.value = false
  }
}

async function queueAll() {
  const list = await loadAllArtistTracks()
  if (!list.length) return
  let added = 0
  for (const s of list) {
    const track = trackPayload(s)
    if (!isInQueue(track, 'local')) {
      addToQueue(track, 'local')
      added++
    }
  }
  showToast(added ? `已加入 ${added} 首` : '歌曲已在试听列表', added ? 'success' : 'info')
}

async function castBatch() {
  if (castBusy.value) return
  castBusy.value = true
  try {
    const list = selectedCount.value
      ? [...selectedMap.value.values()]
      : await loadAllArtistTracks()
    if (!list.length) return
    const res = await requestAddManyToCastQueue(list.map((s) => ({ item: trackPayload(s), source: 'local' })))
    if (res?.reason === 'cancelled') return
    if (!res?.ok && !res?.added) {
      showToast(
        res?.already ? '歌曲已在投屏列表' : (res?.reason === 'inactive' ? '当前没有投屏' : '加入投屏失败'),
        res?.already ? 'info' : 'error',
      )
      return
    }
    showToast(
      res.skipped ? `已加入投屏 ${res.added} 首（跳过 ${res.skipped} 首）` : `已加入投屏 ${res.added} 首`,
      'success',
    )
  } catch (e) {
    showToast(e.message || '加入投屏失败', 'error')
  } finally {
    castBusy.value = false
  }
}

function artistInitial(name) {
  const n = String(name || '').trim()
  if (!n) return '?'
  const first = n[0]
  if (/[a-zA-Z]/.test(first)) return first.toUpperCase()
  return first
}

function showToast(text, type = 'info') {
  toast.value = { text, type }
  setTimeout(() => { toast.value = null }, 2800)
}
</script>

<style scoped>
.library-artist-page { width: 100%; max-width: 100%; min-width: 0; }
.page-header-row {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 18px;
}
.page-title { font-size: 22px; font-weight: 600; flex: 1; }
.loading, .empty {
  padding: 40px 20px;
  text-align: center;
  color: var(--text-muted);
}
.artist-hero {
  display: flex;
  gap: 20px;
  padding: 18px;
  margin-bottom: 16px;
  border-radius: 16px;
  flex-wrap: wrap;
}
.artist-hero-cover {
  width: 140px;
  height: 140px;
  border-radius: 50%;
  overflow: hidden;
  flex-shrink: 0;
  background: var(--bg-elevated);
  border: 1px solid var(--border-light);
}
.artist-hero-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.artist-avatar-fallback {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 46px;
  font-weight: 700;
  color: var(--accent);
  background: var(--accent-muted);
}
.artist-hero-info { flex: 1; min-width: 200px; }
.artist-hero-label {
  margin: 0 0 4px;
  font-size: 12px;
  color: var(--text-muted);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.artist-hero-title {
  margin: 0 0 8px;
  font-size: 28px;
  font-weight: 700;
  line-height: 1.25;
}
.artist-hero-desc {
  margin: 0 0 8px;
  font-size: 13px;
  line-height: 1.6;
  color: var(--text-secondary);
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
  white-space: pre-wrap;
}
.artist-hero-desc.expanded {
  display: block;
  -webkit-line-clamp: unset;
  overflow: visible;
}
.artist-hero-desc.muted {
  color: var(--text-muted);
  -webkit-line-clamp: 1;
}
.artist-desc-toggle {
  align-self: flex-start;
  margin: 0 0 10px;
  padding: 2px 8px;
  font-size: 12px;
}
.artist-hero-meta {
  margin: 0 0 14px;
  font-size: 14px;
  color: var(--text-muted);
}
.artist-hero-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.tracks-panel { padding: 16px 18px 18px; }
.section-title {
  margin: 0 0 12px;
  font-size: 20px;
  font-weight: 650;
}
.detail-empty {
  color: var(--text-muted);
  font-size: 14px;
  padding: 12px 0;
}
.track-toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 8px;
  padding: 0 4px;
}
.track-select-all {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--text-secondary);
  cursor: pointer;
  user-select: none;
}
.track-select-all input {
  width: 16px;
  height: 16px;
  accent-color: var(--accent);
  cursor: pointer;
}
.batch-count {
  font-size: 13px;
  color: var(--text-muted);
}
.track-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.track-row {
  display: flex;
  align-items: center;
  gap: 14px;
  min-width: 0;
  padding: 10px 12px;
  border-radius: 12px;
  transition: background 0.15s ease;
}
.track-row:hover,
.track-row.active,
.track-row.hovered { background: var(--bg-hover); }
.track-row.active .track-name { color: var(--accent); }
.track-check {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.track-check input {
  width: 16px;
  height: 16px;
  accent-color: var(--accent);
  cursor: pointer;
}
.track-index { width: 28px; color: var(--text-muted); font-size: 14px; flex-shrink: 0; }
.song-cover-btn {
  position: relative;
  width: 56px;
  height: 56px;
  padding: 0;
  border: none;
  border-radius: 10px;
  overflow: visible;
  flex-shrink: 0;
  background: var(--bg-elevated);
  cursor: pointer;
}
.song-cover-media {
  position: absolute;
  inset: 0;
  border-radius: inherit;
  overflow: hidden;
  background: var(--bg-elevated);
}
.song-cover-ripple {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 68%;
  height: 68%;
  border-radius: 50%;
  transform: translate(-50%, -50%) scale(0.3);
  border: 2px solid rgba(125, 211, 252, 0.95);
  box-shadow:
    0 0 0 0 rgba(125, 211, 252, 0.5),
    0 0 18px rgba(125, 211, 252, 0.28);
  background: rgba(125, 211, 252, 0.18);
  opacity: 0;
  pointer-events: none;
  z-index: 3;
}
.song-cover-btn.rippling .song-cover-ripple {
  animation: song-cover-ripple 0.65s cubic-bezier(0.2, 0.7, 0.2, 1);
}
@keyframes song-cover-ripple {
  0% {
    transform: translate(-50%, -50%) scale(0.35);
    opacity: 0.95;
  }
  100% {
    transform: translate(-50%, -50%) scale(2.2);
    opacity: 0;
  }
}
.song-cover-btn img { width: 100%; height: 100%; object-fit: cover; display: block; }
.song-cover-fallback {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 20px;
  font-weight: 700;
  color: var(--accent);
}
.song-play-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.42);
  color: #fff;
  z-index: 4;
  transition: background 0.18s ease, backdrop-filter 0.18s ease;
  backdrop-filter: saturate(1);
}
.song-play-overlay svg {
  transition: transform 0.22s ease, opacity 0.18s ease;
}
.song-cover-btn.rippling .song-play-overlay {
  background: color-mix(in srgb, var(--accent) 48%, rgba(0, 0, 0, 0.26));
  backdrop-filter: saturate(1.35);
}
.song-cover-btn.rippling .song-play-overlay svg {
  transform: scale(1.28);
}
.track-meta { flex: 1; min-width: 0; }
.track-name {
  font-size: 15px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.track-artist {
  margin-top: 2px;
  font-size: 13px;
  color: var(--text-muted);
}
.track-path {
  margin-top: 2px;
  font-size: 12px;
  color: var(--text-muted);
  opacity: 0.85;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.track-tags {
  margin-top: 2px;
  font-size: 12px;
  color: var(--text-muted);
  opacity: 0.92;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mobile-row-actions {
  display: flex;
  gap: 6px;
  flex-shrink: 0;
  align-items: center;
}
.pager {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  margin-top: 16px;
  font-size: 13px;
  color: var(--text-muted);
}
.toast {
  position: fixed;
  bottom: 80px;
  right: 24px;
  padding: 10px 20px;
  border-radius: var(--radius);
  font-size: 14px;
  z-index: 1000;
  box-shadow: var(--shadow);
}
.toast.success { background: var(--success); color: #fff; }
.toast.error { background: var(--error); color: #fff; }
.toast.info { background: var(--bg-card); border: 1px solid var(--border); }

@media (max-width: 768px) {
  .page-title { font-size: 18px; }
  .artist-hero-cover { width: 96px; height: 96px; }
  .artist-hero-title { font-size: 22px; }
  .artist-avatar-fallback { font-size: 34px; }
  .song-cover-btn {
    width: 48px;
    height: 48px;
    border-radius: 8px;
  }
  .toast {
    left: 12px;
    right: 12px;
    bottom: calc(var(--player-height) + var(--mobile-nav-height) + 16px);
  }
}
</style>