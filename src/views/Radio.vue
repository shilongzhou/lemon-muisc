<template>
  <div class="radio-page">
    <div class="page-glow" aria-hidden="true" />

    <header class="rx-header">
      <button type="button" class="brand" @click="viewTab = 'radio'">
        <span class="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
            <path d="M4.93 19.07a10 10 0 0 1 0-14.14M7.76 16.24a6 6 0 0 1 0-8.48m8.48 0a6 6 0 0 1 0 8.48m2.83 2.83a10 10 0 0 0 0-14.14"/>
            <circle cx="12" cy="12" r="2.2"/>
          </svg>
        </span>
        <span class="brand-copy">
          <span class="brand-cn">柠檬电台</span>
          <span class="brand-en">Lemon Radio</span>
        </span>
      </button>

      <nav class="pill-nav" aria-label="电台导航">
        <button
          type="button"
          class="pill"
          :class="{ active: viewTab === 'radio' }"
          @click="viewTab = 'radio'"
        >收音机</button>
        <button
          type="button"
          class="pill"
          :class="{ active: viewTab === 'mine' }"
          @click="viewTab = 'mine'"
        >我的电台</button>
        <button
          type="button"
          class="pill"
          :class="{ active: viewTab === 'directory' }"
          @click="viewTab = 'directory'"
        >公共目录</button>
      </nav>

      <div class="header-meta">
        <div class="signal-pill desktop-only">
          <span class="dot green" />
          {{ liveOnAir ? '信号良好' : (radioBuffering ? '调谐中' : '待机') }}
        </div>
        <div class="clock-block">
          <p class="clock">{{ clockText }}</p>
          <p class="clock-label">Local time</p>
        </div>
        <button type="button" class="back-chip" @click="goBack">返回</button>
      </div>
    </header>

    <main class="rx-main">
      <p v-if="toast" class="page-toast" :class="toast.type">{{ toast.text }}</p>
      <p v-if="error && !showAddModal && !editDraft" class="page-toast err">{{ error }}</p>

      <!-- —— 收音机主页 —— -->
      <template v-if="viewTab === 'radio'">
        <section class="hero">
          <div class="hero-copy">
            <div class="eyebrow">
              <span class="eyebrow-line" />
              <p>Radio receiver / No. 01</p>
            </div>
            <h1 class="hero-title">
              把频道调到，<br />
              <em>属于今晚的声音。</em>
            </h1>
            <p class="hero-lead">
              一台放在桌角的网络收音机。转动刻度，让城市民谣、旧唱片与深夜人声在同一个房间里慢慢抵达。
            </p>
          </div>
          <div class="hero-stats">
            <div>
              <p class="stat-num">{{ String(stations.length).padStart(2, '0') }}</p>
              <p class="stat-label">个收藏频道</p>
            </div>
            <div>
              <p class="stat-num accent">
                <span class="live-dot" :class="{ on: liveOnAir }" />
                {{ liveOnAir ? 'LIVE' : (radioBuffering ? 'BUF' : '—') }}
              </p>
              <p class="stat-label">{{ statusLabel }}</p>
            </div>
            <div class="desktop-only">
              <p class="stat-num">{{ String(results.length || 0).padStart(2, '0') }}</p>
              <p class="stat-label">个公共频道</p>
            </div>
          </div>
        </section>

        <section class="receiver-grid">
          <div class="device-wrap">
            <div class="device-shadow" aria-hidden="true" />
            <div class="device-chassis">
              <div class="device-foot left" aria-hidden="true" />
              <div class="device-foot right" aria-hidden="true" />
              <div class="device-face">
                <div class="device-grain" aria-hidden="true" />
                <div class="device-top">
                  <div class="device-brand">
                    <span class="mini-knob" aria-hidden="true">
                      <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
                        <circle cx="12" cy="12" r="2"/><path fill="none" stroke="currentColor" stroke-width="2" d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9M19.1 4.9C23 8.8 23 15.1 19.1 19"/>
                      </svg>
                    </span>
                    <div>
                      <p class="device-brand-en">Lemon Radio</p>
                      <p class="device-model">MODEL R-01 / HI-FI</p>
                    </div>
                  </div>
                  <div class="on-air-tag" :class="{ live: liveOnAir, buffering: radioBuffering }">
                    <span class="dot" />
                    {{ radioBuffering ? 'Buffering' : (liveOnAir ? 'On air' : 'Standby') }}
                  </div>
                </div>

                <div class="device-body">
                  <div class="speaker">
                    <div class="speaker-frame">
                      <div class="speaker-mesh" />
                      <span class="speaker-badge">Full range</span>
                      <div class="speaker-foot">
                        <p>LEMON</p>
                        <span>High fidelity · 6Ω</span>
                      </div>
                    </div>
                    <div class="stay-chip">
                      <span class="dot" />
                      留频 · CH {{ tuneLabel }}
                    </div>
                  </div>

                  <div class="controls">
                    <div
                      class="lcd"
                      :class="{
                        on: !!activeStation || radioBuffering,
                        buffering: radioBuffering,
                        metering: liveOnAir || radioBuffering,
                      }"
                    >
                      <div class="lcd-scan" aria-hidden="true" />
                      <div class="lcd-top">
                        <span class="lcd-ch">CH {{ tuneLabel }}</span>
                        <span v-if="radioBuffering" class="lcd-mode buf">BUF</span>
                        <span v-else-if="liveOnAir" class="lcd-mode live">LIVE</span>
                        <span v-else class="lcd-mode">{{ isPaused && isLiveRadioPlaying() ? 'PAUSED' : 'READY' }}</span>
                      </div>
                      <p class="lcd-title">{{ lcdTitle }}</p>
                      <p class="lcd-sub">{{ lcdSub }}</p>
                      <div class="lcd-bottom">
                        <span class="lcd-freq">{{ sourceLabel }}</span>
                        <div class="signal-bars lcd-bars" aria-hidden="true">
                          <i
                            v-for="n in 12"
                            :key="'lcd-' + n"
                            :style="{ height: lcdMeterHeights[n - 1] + '%' }"
                          />
                        </div>
                      </div>
                    </div>

                    <div class="slider-block">
                      <div class="slider-head">
                        <span>选台</span>
                        <span class="slider-val">{{ tuneLabel }}</span>
                      </div>
                      <div class="slider-track-wrap">
                        <input
                          class="phys-slider"
                          type="range"
                          min="0"
                          :max="Math.max(0, tuneMax)"
                          step="1"
                          :value="tuneIndex"
                          :disabled="!stations.length"
                          @input="onTuneInput"
                        />
                        <div class="slider-ticks" aria-hidden="true">
                          <i /><i /><i /><i /><i /><i />
                        </div>
                      </div>
                    </div>

                    <div class="slider-block">
                      <div class="slider-head">
                        <span>音量</span>
                        <span class="slider-val">{{ volumePct }}%</span>
                      </div>
                      <div class="slider-track-wrap vol">
                        <input
                          class="phys-slider vol"
                          type="range"
                          min="0"
                          max="100"
                          step="1"
                          :value="volumePct"
                          @input="onVolumeInput"
                        />
                      </div>
                    </div>

                    <div class="phys-keys">
                      <button type="button" class="phys-key" title="上一台" :disabled="!stations.length" @click="onPrev">
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><polygon points="19,20 9,12 19,4"/><rect x="5" y="4" width="2" height="16"/></svg>
                        <span>上一台</span>
                      </button>
                      <button
                        type="button"
                        class="phys-key primary"
                        :class="{ active: liveOnAir, buffering: radioBuffering }"
                        :title="radioBuffering ? '缓冲中…' : (isPaused || !activeStation ? '播放' : '暂停')"
                        @click="onTogglePlay"
                      >
                        <span v-if="radioBuffering" class="phys-spin" aria-hidden="true" />
                        <svg v-else-if="isPaused || !liveOnAir" viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><polygon points="8,5 19,12 8,19"/></svg>
                        <svg v-else viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>
                        <span>{{ radioBuffering ? '缓冲' : (isPaused || !liveOnAir ? '播放' : '暂停') }}</span>
                      </button>
                      <button type="button" class="phys-key" title="下一台" :disabled="!stations.length" @click="onNext">
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><polygon points="5,4 15,12 5,20"/><rect x="17" y="4" width="2" height="16"/></svg>
                        <span>下一台</span>
                      </button>
                      <button type="button" class="phys-key" title="我的列表" @click="viewTab = 'mine'">
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 8h10M7 12h10M7 16h6"/></svg>
                        <span>我的列表</span>
                      </button>
                    </div>
                  </div>
                </div>

                <div class="device-bottom">
                  <span>Analog feel · Digital signal</span>
                  <span><i class="dot green" />Stereo · 44.1 kHz</span>
                </div>
              </div>
            </div>
          </div>

          <aside class="info-panel">
            <div class="info-head">
              <div class="info-brand">
                <div class="info-avatar">
                  <img
                    v-if="activeStation?.favicon || activeCover"
                    :src="coverSrc(activeStation?.favicon || activeCover)"
                    alt=""
                    @error="onImgError"
                  />
                  <template v-else>
                    <p class="avatar-code">{{ channelCode }}</p>
                    <span>Channel</span>
                  </template>
                </div>
                <div class="info-copy">
                  <p class="info-live">
                    <span class="dot" :class="{ on: liveOnAir }" />
                    正在收听 · {{ statusLabel }}
                  </p>
                  <h2>{{ activeStation?.name || '未选择电台' }}</h2>
                  <p class="info-meta">{{ activeStation?.tags || (activeStation ? '网络直播流' : '收藏或搜索电台后播放') }}</p>
                </div>
              </div>
            </div>

            <div class="info-divider">
              <p>电台信息</p>
              <span class="status-chip" :class="{ live: liveOnAir, buffering: radioBuffering }">
                <span class="dot" />
                {{ statusLabel }}
              </span>
            </div>

            <div class="info-grid">
              <div class="info-cell">
                <p class="k">来源</p>
                <p class="v">{{ sourceLabel }}</p>
              </div>
              <div class="info-cell">
                <p class="k">类型</p>
                <p class="v">{{ tagChips(activeStation?.tags, 2).join(' / ') || '直播流' }}</p>
              </div>
              <div class="info-cell">
                <p class="k">收藏</p>
                <p class="v">{{ stations.length }} 台</p>
              </div>
              <div class="info-cell">
                <p class="k">状态</p>
                <p class="v" :class="{ live: liveOnAir, buffering: radioBuffering }">
                  <span class="dot" :class="{ on: liveOnAir }" />
                  {{ statusLabel }}
                </p>
              </div>
            </div>

            <div v-if="tagList.length" class="tag-row">
              <span v-for="t in tagList" :key="t" class="tag-chip">{{ t }}</span>
            </div>

            <a
              v-if="activeStation?.homepage"
              class="homepage-link"
              :href="activeStation.homepage"
              target="_blank"
              rel="noopener"
            >打开电台主页 →</a>

            <div class="signal-card">
              <div class="signal-card-head">
                <p><span class="dot" />Live signal</p>
                <span>MP3 · 44.1 kHz</span>
              </div>
              <div class="signal-bars tall" aria-hidden="true">
                <i
                  v-for="n in 28"
                  :key="'info-' + n"
                  :style="{ height: signalHeights[n - 1] + '%' }"
                />
              </div>
              <div class="signal-card-foot">
                <span>信号来源 · Lemon Net</span>
                <span><i class="dot" />实时信号</span>
              </div>
            </div>
          </aside>
        </section>

        <section class="home-lower">
          <div class="mine-preview">
            <div class="section-head">
              <div>
                <p class="eyebrow-sm">Personal collection</p>
                <h2 class="section-title">
                  我的电台
                  <span>{{ stations.length }} 个收藏</span>
                </h2>
              </div>
              <button type="button" class="ghost-link" @click="viewTab = 'mine'">
                管理收藏 →
              </button>
            </div>

            <div v-if="loadingStations" class="empty-inline">加载中…</div>
            <div v-else-if="!stations.length" class="empty-inline">
              还没有收藏电台，去公共目录搜一台，或点下方添加。
            </div>
            <div v-else class="preview-list">
              <button
                v-for="st in stations.slice(0, 3)"
                :key="st.id"
                type="button"
                class="preview-row"
                :class="{ playing: isPlayingStation(st) || isBufferingStation(st) }"
                @click="onPlay(st)"
              >
                <span class="preview-cover" :style="coverGradient(st)">
                  <img v-if="st.favicon" :src="coverSrc(st.favicon)" alt="" @error="onImgError" />
                  <span v-else>CH</span>
                </span>
                <span class="preview-copy">
                  <span class="preview-name">{{ st.name }}</span>
                  <span class="preview-meta">
                    <i class="dot" />
                    {{ tagChips(st.tags, 1)[0] || (st.source === 'radio-browser' ? '公共目录' : '自定义') }}
                    <template v-if="isBufferingStation(st)"> · 缓冲中</template>
                    <template v-else-if="isPlayingStation(st) && !isPaused"> · 直播中</template>
                  </span>
                </span>
                <span class="preview-play" aria-hidden="true">▶</span>
              </button>
              <button type="button" class="preview-add" @click="openAddModal">
                <span class="preview-cover hollow">+</span>
                <span class="preview-copy">
                  <span class="preview-name">继续整理收藏</span>
                  <span class="preview-meta">{{ stations.length }} 个频道</span>
                </span>
              </button>
            </div>
          </div>

          <button type="button" class="dir-cta" @click="viewTab = 'directory'">
            <div class="dir-cta-rings" aria-hidden="true" />
            <div class="dir-cta-top">
              <p>Public directory</p>
              <span>{{ results.length || '—' }} 个公开频道</span>
            </div>
            <h2>去公共目录，<br />遇见一个陌生的声音。</h2>
            <p class="dir-cta-lead">从城市夜晚到自然声景，按心情找到今晚还没听过的频道。</p>
            <div class="dir-cta-tags">
              <span>城市夜晚</span><span>专注工作</span><span>自然声景</span>
            </div>
            <div class="dir-cta-foot">
              <div class="mini-bars" aria-hidden="true">
                <i /><i /><i /><i /><i /><i /><i /><i />
              </div>
              <span>打开公共目录 →</span>
            </div>
          </button>
        </section>
      </template>

      <!-- —— 我的电台 —— -->
      <template v-else-if="viewTab === 'mine'">
        <section class="tab-hero">
          <div>
            <div class="eyebrow">
              <span class="eyebrow-line" />
              <p>Your frequency shelf</p>
            </div>
            <h1 class="tab-title">我的电台</h1>
            <p class="hero-lead">
              把喜欢的声音收进一个抽屉。它们不必每天被播放，但应该在需要的时候，清楚地等在那里。
            </p>
          </div>
          <div class="tab-actions">
            <button type="button" class="btn-ghost" @click="viewTab = 'radio'">← 回到收音机</button>
            <button type="button" class="btn-accent" @click="openAddModal">+ 添加电台</button>
          </div>
        </section>

        <section class="mine-layout">
          <aside class="mine-side">
            <div class="side-card">
              <div class="side-card-top">
                <p class="eyebrow-sm">Collection / 2026</p>
              </div>
              <div class="side-count">
                <p class="big">{{ String(stations.length).padStart(2, '0') }}</p>
                <p>个收藏频道<br /><em>随时可调频</em></p>
              </div>
              <button type="button" class="side-cta dark" @click="viewTab = 'directory'">
                打开公共目录 →
              </button>
            </div>
          </aside>

          <div class="mine-main">
            <div class="panel">
              <div class="panel-toolbar">
                <h2 class="section-title">
                  收藏抽屉
                  <span>{{ stations.length }} 个频道</span>
                </h2>
              </div>

              <div v-if="loadingStations" class="empty-hint">加载中…</div>
              <div v-else-if="!stations.length" class="empty-hint dashed">
                <p class="empty-title">这个抽屉里暂时没有声音</p>
                <p>去公共目录带回一个新频道，或手动添加流地址。</p>
                <div class="empty-actions">
                  <button type="button" class="btn-ghost" @click="viewTab = 'directory'">浏览公共目录</button>
                  <button type="button" class="btn-accent" @click="openAddModal">添加电台</button>
                </div>
              </div>
              <div v-else class="station-grid">
                <article
                  v-for="(st, idx) in stations"
                  :key="st.id"
                  class="station-card"
                  :class="{ playing: isPlayingStation(st) || isBufferingStation(st) }"
                >
                  <div class="card-art" :style="coverGradient(st)">
                    <img v-if="st.favicon" class="card-art-img" :src="coverSrc(st.favicon)" alt="" @error="onImgError" />
                    <div class="card-art-overlay">
                      <span class="ch-badge">CH.{{ String(idx + 1).padStart(2, '0') }}</span>
                      <span v-if="isBufferingStation(st)" class="live-badge buf">缓冲</span>
                      <span v-else-if="isPlayingStation(st) && !isPaused" class="live-badge">LIVE</span>
                    </div>
                    <p class="card-art-title">{{ (st.name || 'FM').slice(0, 8) }}</p>
                  </div>
                  <div class="card-body">
                    <div class="card-title-row">
                      <div>
                        <h3>{{ st.name }}</h3>
                        <p>{{ tagChips(st.tags, 1)[0] || (st.source === 'radio-browser' ? '公共目录' : '自定义') }}</p>
                      </div>
                      <span class="pulse-dot" :class="{ on: isPlayingStation(st) && !isPaused }" />
                    </div>
                    <div v-if="tagChips(st.tags, 3).length" class="tag-row compact">
                      <span v-for="t in tagChips(st.tags, 3)" :key="t" class="tag-chip">{{ t }}</span>
                    </div>
                    <div class="card-actions">
                      <button type="button" class="btn-play" @click="onPlay(st)">▶ 收听</button>
                      <button type="button" class="icon-btn" title="编辑" @click="openEdit(st)">✎</button>
                      <button type="button" class="icon-btn danger" title="移除" @click="onRemove(st)">⌫</button>
                    </div>
                  </div>
                </article>
              </div>
            </div>
          </div>
        </section>
      </template>

      <!-- —— 公共目录 —— -->
      <template v-else>
        <section class="dir-hero">
          <div class="dir-hero-rings" aria-hidden="true" />
          <div class="dir-hero-grid">
            <div>
              <div class="eyebrow light">
                <span class="eyebrow-line" />
                <p>Public directory / 2026</p>
              </div>
              <h1 class="tab-title light">公共目录</h1>
              <p class="dir-hero-lead">
                从 Radio Browser 发现公开频道。按下收藏，或者直接把陌生声音带回你的收音机。
              </p>
              <form class="dir-search" @submit.prevent="onSearch">
                <input
                  v-model="searchQ"
                  type="search"
                  placeholder="搜索台名、风格或地区"
                  autocomplete="off"
                />
                <button type="submit" :disabled="searching">
                  {{ searching ? '搜索中…' : '搜索' }}
                </button>
              </form>
              <div class="dir-meta">
                <span><i class="dot gold" />{{ results.length }} 个结果</span>
                <span><i class="dot gold" />热门 / 国内快捷筛选</span>
              </div>
            </div>
          </div>
        </section>

        <section class="dir-section">
          <div class="dir-toolbar">
            <div class="chip-row" role="tablist" aria-label="公共目录快捷筛选">
              <button
                type="button"
                class="filter-chip"
                :class="{ active: catalogScope === 'hot' }"
                :disabled="searching"
                @click="loadCatalog('hot')"
              >热门</button>
              <button
                type="button"
                class="filter-chip"
                :class="{ active: catalogScope === 'cn' }"
                :disabled="searching"
                @click="loadCatalog('cn')"
              >国内</button>
            </div>
            <p class="result-count">
              找到 <strong>{{ results.length }}</strong> 个频道
            </p>
          </div>

          <div v-if="searching" class="empty-hint">正在查询 Radio Browser…</div>
          <div v-else-if="searched && !results.length" class="empty-hint dashed">
            <p class="empty-title">没有找到对应的频道</p>
            <p>{{ catalogScope === 'cn' ? '暂无可用国内台，稍后再试或改用搜索' : '换个关键词试试' }}</p>
          </div>
          <div v-else class="station-grid dir-grid">
            <article
              v-for="item in results"
              :key="item.stationuuid || item.url"
              class="station-card dir-card"
            >
              <div class="card-art" :style="coverGradient(item)">
                <img v-if="item.favicon" class="card-art-img" :src="coverSrc(item.favicon)" alt="" @error="onImgError" />
                <div class="card-art-overlay">
                  <span class="ch-badge">{{ item.country || '公共台' }}</span>
                  <span class="live-badge">LIVE</span>
                </div>
                <p class="card-art-title">{{ (item.name || 'FM').slice(0, 10) }}</p>
              </div>
              <div class="card-body">
                <div class="card-title-row">
                  <div>
                    <h3>{{ item.name }}</h3>
                    <p>
                      {{
                        [item.country, tagChips(item.tags, 1)[0], item.bitrate ? `${item.bitrate}k` : '']
                          .filter(Boolean)
                          .slice(0, 2)
                          .join(' · ') || '公共台'
                      }}
                    </p>
                  </div>
                  <span class="pulse-dot" />
                </div>
                <div v-if="tagChips(item.tags, 2).length" class="tag-row compact">
                  <span v-for="t in tagChips(item.tags, 2)" :key="t" class="tag-chip">{{ t }}</span>
                </div>
                <div class="card-actions">
                  <button
                    type="button"
                    class="btn-ghost sm"
                    :disabled="savingUuid === item.stationuuid"
                    @click="onSavePublic(item)"
                  >
                    {{ isSavedUrl(item.url) ? '已收藏' : (savingUuid === item.stationuuid ? '…' : '收藏') }}
                  </button>
                  <button type="button" class="btn-play" @click="onPlayPublic(item)">▶ 播放</button>
                </div>
              </div>
            </article>
          </div>
        </section>

        <section class="dir-footer-cta">
          <div>
            <p class="eyebrow-sm">From the shelf</p>
            <h2 class="section-title">把这里的声音带回你的收音机</h2>
            <p class="hero-lead">目录里的每一次收藏都会同步到我的电台，也可以自己建一个只属于你的频率。</p>
          </div>
          <div class="tab-actions">
            <button type="button" class="btn-ghost" @click="viewTab = 'mine'">查看我的收藏</button>
            <button type="button" class="btn-accent" @click="openAddModal">自建一个频道</button>
          </div>
        </section>
      </template>

      <footer class="rx-footer">
        <p>LEMON RADIO · 网络收音机 / 2026</p>
        <p>柠檬电台 · 收藏与播放由本机账号同步</p>
      </footer>
    </main>

    <!-- 底部播放坞 -->
    <div class="rx-dock">
      <div class="dock-inner">
        <div class="dock-left">
          <div class="dock-cover">
            <img
              v-if="activeStation?.favicon || activeCover"
              :src="coverSrc(activeStation?.favicon || activeCover)"
              alt=""
              @error="onImgError"
            />
            <svg v-else viewBox="0 0 24 24" width="17" height="17" fill="currentColor">
              <circle cx="12" cy="12" r="2"/><path fill="none" stroke="currentColor" stroke-width="2" d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9M19.1 4.9C23 8.8 23 15.1 19.1 19"/>
            </svg>
          </div>
          <div class="dock-copy">
            <div class="dock-status">
              <span class="dot" :class="{ on: liveOnAir, buf: radioBuffering }" />
              <span>{{ dockStatusText }}</span>
              <span v-if="liveOnAir" class="dock-live-tag">LIVE</span>
              <span v-else-if="radioBuffering" class="dock-live-tag buf">缓冲</span>
            </div>
            <p class="dock-name">
              {{ activeStation?.name || '未选择电台' }}
              <span class="dock-meta">{{ tagChips(activeStation?.tags, 1)[0] || sourceLabel }}</span>
            </p>
          </div>
        </div>

        <div class="dock-controls">
          <button type="button" class="dock-btn" title="上一台" :disabled="!stations.length" @click="onPrev">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><polygon points="19,20 9,12 19,4"/><rect x="5" y="4" width="2" height="16"/></svg>
          </button>
          <button
            type="button"
            class="dock-btn play"
            :title="radioBuffering ? '缓冲中…' : (isPaused || !liveOnAir ? '播放' : '暂停')"
            @click="onTogglePlay"
          >
            <span v-if="radioBuffering" class="phys-spin light" aria-hidden="true" />
            <svg v-else-if="isPaused || !liveOnAir" viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><polygon points="8,5 19,12 8,19"/></svg>
            <svg v-else viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>
          </button>
          <button type="button" class="dock-btn" title="下一台" :disabled="!stations.length" @click="onNext">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><polygon points="5,4 15,12 5,20"/><rect x="17" y="4" width="2" height="16"/></svg>
          </button>
        </div>

        <div class="dock-right desktop-only">
          <div class="dock-signal">
            <div class="signal-bars sm" aria-hidden="true">
              <i
                v-for="n in 10"
                :key="'dock-' + n"
                :style="{ height: dockMeterHeights[n - 1] + '%' }"
              />
            </div>
            <span>实时信号</span>
          </div>
          <span class="dock-onair" :class="{ on: liveOnAir }">
            <i class="dot" />On air
          </span>
        </div>
      </div>
    </div>

    <Teleport to="body">
      <div v-if="showAddModal" class="edit-mask" @click.self="closeAddModal">
        <form class="edit-sheet" role="dialog" aria-modal="true" aria-label="添加电台" @submit.prevent="onAddCustom">
          <div class="edit-head">
            <div>
              <p class="eyebrow-sm">New frequency</p>
              <h3>添加电台</h3>
              <p class="edit-lead">填写流地址，之后它会出现在收藏抽屉里。</p>
            </div>
            <button type="button" class="icon-btn" @click="closeAddModal">✕</button>
          </div>
          <div class="edit-body">
            <div class="edit-cover-block">
              <span class="edit-label">封面</span>
              <div class="edit-cover-row">
                <label class="cover-picker" title="选择封面">
                  <input
                    ref="addCoverInput"
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    hidden
                    @change="onAddCoverFile"
                  />
                  <img v-if="customCoverPreview" class="cover-preview" :src="customCoverPreview" alt="" />
                  <span v-else class="cover-placeholder">上传</span>
                </label>
                <div class="edit-cover-actions">
                  <input
                    v-model="customCoverUrl"
                    class="edit-input"
                    type="url"
                    placeholder="或粘贴封面图片链接"
                    autocomplete="off"
                  />
                  <button v-if="customCoverPreview" type="button" class="cover-clear" @click="clearAddCover">清除封面</button>
                </div>
              </div>
            </div>
            <label class="edit-field">
              <span class="edit-label">名称（可选）</span>
              <input v-model="customName" class="edit-input" type="text" placeholder="未填则用域名" autocomplete="off" />
            </label>
            <label class="edit-field">
              <span class="edit-label">流地址</span>
              <input
                v-model="customUrl"
                class="edit-input"
                type="url"
                placeholder="http(s) 直链 / .m3u / .pls"
                autocomplete="off"
                required
              />
            </label>
            <p v-if="error" class="form-error">{{ error }}</p>
          </div>
          <div class="edit-foot">
            <button type="button" class="btn-ghost" @click="closeAddModal">取消</button>
            <button class="btn-accent" type="submit" :disabled="adding || !customUrl.trim()">
              {{ adding ? '添加中…' : '添加' }}
            </button>
          </div>
        </form>
      </div>

      <div v-if="editDraft" class="edit-mask" @click.self="closeEdit">
        <div class="edit-sheet" role="dialog" aria-modal="true" aria-label="编辑电台">
          <div class="edit-head">
            <div>
              <p class="eyebrow-sm">Edit frequency</p>
              <h3>编辑电台</h3>
              <p class="edit-lead">修改名称、流地址或封面后保存。</p>
            </div>
            <button type="button" class="icon-btn" @click="closeEdit">✕</button>
          </div>
          <div class="edit-body">
            <div class="edit-cover-block">
              <span class="edit-label">封面</span>
              <div class="edit-cover-row">
                <label class="cover-picker" title="更换封面">
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    hidden
                    @change="onEditCoverFile"
                  />
                  <img v-if="editCoverPreview" class="cover-preview" :src="editCoverPreview" alt="" />
                  <span v-else class="cover-placeholder">上传</span>
                </label>
                <div class="edit-cover-actions">
                  <input
                    v-model="editDraft.favicon"
                    class="edit-input"
                    type="url"
                    placeholder="或粘贴封面图片链接"
                    autocomplete="off"
                    @input="onEditCoverUrlInput"
                  />
                  <button
                    v-if="editCoverPreview || editDraft.favicon"
                    type="button"
                    class="cover-clear"
                    @click="clearEditCover"
                  >清除封面</button>
                </div>
              </div>
            </div>
            <label class="edit-field">
              <span class="edit-label">名称</span>
              <input v-model="editDraft.name" class="edit-input" type="text" autocomplete="off" />
            </label>
            <label class="edit-field">
              <span class="edit-label">流地址</span>
              <input v-model="editDraft.url" class="edit-input" type="url" autocomplete="off" />
            </label>
            <label class="edit-field">
              <span class="edit-label">主页（可选）</span>
              <input v-model="editDraft.homepage" class="edit-input" type="url" autocomplete="off" />
            </label>
            <label class="edit-field">
              <span class="edit-label">标签（可选，逗号分隔）</span>
              <input v-model="editDraft.tags" class="edit-input" type="text" autocomplete="off" />
            </label>
            <p v-if="editError" class="form-error">{{ editError }}</p>
          </div>
          <div class="edit-foot">
            <button type="button" class="btn-ghost" @click="closeEdit">取消</button>
            <button type="button" class="btn-accent" :disabled="editSaving" @click="saveEdit">
              {{ editSaving ? '保存中…' : '保存' }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '../api.js'
import { toPlayableCoverUrl } from '../utils/coverDisplay.js'
import {
  coverUrl,
  currentPlaying,
  isBuffering,
  isLiveRadioPlaying,
  isPaused,
  loadingPlay,
  playNext,
  playPrev,
  playRadioStation,
  resumeOrTogglePause,
  setVolume,
  volume,
} from '../stores/player.js'

const router = useRouter()

/** @type {import('vue').Ref<'radio' | 'mine' | 'directory'>} */
const viewTab = ref('radio')

const stations = ref([])
const loadingStations = ref(true)
const showAddModal = ref(false)
const customName = ref('')
const customUrl = ref('')
const customCoverUrl = ref('')
const customCoverData = ref('')
const customCoverPreview = ref('')
const addCoverInput = ref(null)
const adding = ref(false)
const error = ref('')
const toast = ref(null)

const editDraft = ref(null)
const editCoverData = ref('')
const editCoverPreview = ref('')
const editClearCover = ref(false)
const editSaving = ref(false)
const editError = ref('')

const searchQ = ref('')
const searching = ref(false)
const searched = ref(false)
const results = ref([])
/** 'hot' | 'cn' | 'search' */
const catalogScope = ref('hot')
const savingUuid = ref('')
const tuneIndex = ref(0)

const clockText = ref('--:--')
let toastTimer = 0
let lcdMeterTimer = 0
let clockTimer = 0

const lcdMeterHeights = ref(Array.from({ length: 12 }, () => 28 + Math.random() * 40))
const signalHeights = ref(Array.from({ length: 28 }, () => 20 + Math.random() * 55))
const dockMeterHeights = ref(Array.from({ length: 10 }, () => 25 + Math.random() * 50))

const ART_GRADIENTS = [
  'linear-gradient(140deg,#d8a45e,#a65d3b)',
  'linear-gradient(140deg,#76595c,#302a2e)',
  'linear-gradient(140deg,#70858a,#304147)',
  'linear-gradient(140deg,#5f8c8b,#244850)',
  'linear-gradient(140deg,#bd926b,#77513c)',
  'linear-gradient(140deg,#66765b,#2f3b2e)',
  'linear-gradient(140deg,#bd7448,#71382f)',
  'linear-gradient(140deg,#45546f,#1e2533)',
]

function coverGradient(item) {
  const key = String(item?.id || item?.stationuuid || item?.name || item?.url || '')
  let hash = 0
  for (let i = 0; i < key.length; i += 1) hash = (hash * 31 + key.charCodeAt(i)) >>> 0
  return { background: ART_GRADIENTS[hash % ART_GRADIENTS.length] }
}

function tickLcdMeter() {
  if (radioBuffering.value) {
    const t = Date.now() / 180
    lcdMeterHeights.value = lcdMeterHeights.value.map((_, i) => {
      const wave = (Math.sin(t + i * 0.55) + 1) * 0.5
      return 22 + wave * 58
    })
    signalHeights.value = signalHeights.value.map((_, i) => {
      const wave = (Math.sin(t + i * 0.4) + 1) * 0.5
      return 18 + wave * 50
    })
    dockMeterHeights.value = dockMeterHeights.value.map((_, i) => {
      const wave = (Math.sin(t + i * 0.6) + 1) * 0.5
      return 20 + wave * 55
    })
    return
  }
  if (liveOnAir.value) {
    lcdMeterHeights.value = lcdMeterHeights.value.map(() => 18 + Math.random() * 72)
    signalHeights.value = signalHeights.value.map((_, i) => {
      const wave = Math.sin(Date.now() / 430 + i * 0.68)
      return Math.min(96, 22 + Math.abs(wave) * 52 + Math.random() * 25)
    })
    dockMeterHeights.value = dockMeterHeights.value.map((_, i) => {
      const wave = Math.sin(Date.now() / 480 + i * 0.72)
      return Math.min(96, 22 + Math.abs(wave) * 55 + Math.random() * 18)
    })
    return
  }
  lcdMeterHeights.value = lcdMeterHeights.value.map((h) => h * 0.82 + 12)
  signalHeights.value = signalHeights.value.map((_, i) => 4 + (i % 4) * 3)
  dockMeterHeights.value = dockMeterHeights.value.map((_, i) => 4 + (i % 4) * 3)
}

function updateClock() {
  const now = new Date()
  clockText.value = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
}

function showToast(text, type = 'ok') {
  toast.value = { text, type }
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { toast.value = null }, 3200)
}

function goBack() {
  if (window.history.length > 1) router.back()
  else router.push('/library')
}

function truncate(s, n) {
  const t = String(s || '')
  return t.length > n ? `${t.slice(0, n)}…` : t
}

function tagChips(raw, limit = 3) {
  return String(raw || '')
    .split(/[,，;/|]+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, limit)
    .map((t) => truncate(t, 16))
}

function coverSrc(url) {
  return toPlayableCoverUrl(url || '') || String(url || '')
}

function onImgError(e) {
  try { e.target.style.display = 'none' } catch {}
}

function readImageAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('未选择文件'))
      return
    }
    if (!/^image\/(jpeg|jpg|png|webp|gif)$/i.test(file.type || '')) {
      reject(new Error('请选择 JPG / PNG / WebP / GIF 图片'))
      return
    }
    if (file.size > 6 * 1024 * 1024) {
      reject(new Error('封面不能超过 6MB'))
      return
    }
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('读取图片失败'))
    reader.readAsDataURL(file)
  })
}

async function onAddCoverFile(e) {
  const file = e.target?.files?.[0]
  e.target.value = ''
  if (!file) return
  try {
    const data = await readImageAsDataUrl(file)
    customCoverData.value = data
    customCoverPreview.value = data
    customCoverUrl.value = ''
  } catch (err) {
    error.value = err?.message || '封面读取失败'
  }
}

function clearAddCover() {
  customCoverData.value = ''
  customCoverPreview.value = ''
  customCoverUrl.value = ''
  if (addCoverInput.value) addCoverInput.value.value = ''
}

function openAddModal() {
  error.value = ''
  showAddModal.value = true
}

function closeAddModal() {
  showAddModal.value = false
  error.value = ''
}

function openEdit(st) {
  if (!st) return
  editError.value = ''
  editClearCover.value = false
  editCoverData.value = ''
  editCoverPreview.value = st.favicon ? coverSrc(st.favicon) : ''
  editDraft.value = {
    id: st.id,
    name: st.name || '',
    url: st.url || '',
    homepage: st.homepage || '',
    favicon: /^https?:\/\//i.test(st.favicon || '') ? st.favicon : '',
    tags: st.tags || '',
  }
}

function closeEdit() {
  editDraft.value = null
  editCoverData.value = ''
  editCoverPreview.value = ''
  editClearCover.value = false
  editError.value = ''
}

async function onEditCoverFile(e) {
  const file = e.target?.files?.[0]
  e.target.value = ''
  if (!file || !editDraft.value) return
  try {
    const data = await readImageAsDataUrl(file)
    editCoverData.value = data
    editCoverPreview.value = data
    editClearCover.value = false
    editDraft.value.favicon = ''
  } catch (err) {
    editError.value = err?.message || '封面读取失败'
  }
}

function onEditCoverUrlInput() {
  editCoverData.value = ''
  editClearCover.value = false
  const u = String(editDraft.value?.favicon || '').trim()
  editCoverPreview.value = u ? coverSrc(u) : ''
}

function clearEditCover() {
  editCoverData.value = ''
  editCoverPreview.value = ''
  editClearCover.value = true
  if (editDraft.value) editDraft.value.favicon = ''
}

async function saveEdit() {
  if (!editDraft.value?.id) return
  const url = String(editDraft.value.url || '').trim()
  if (!url) {
    editError.value = '请填写流地址'
    return
  }
  editSaving.value = true
  editError.value = ''
  try {
    const body = {
      name: String(editDraft.value.name || '').trim(),
      url,
      homepage: String(editDraft.value.homepage || '').trim(),
      tags: String(editDraft.value.tags || '').trim(),
    }
    if (editClearCover.value) body.clearCover = true
    else if (editCoverData.value) body.favicon = editCoverData.value
    else if (String(editDraft.value.favicon || '').trim()) {
      body.favicon = String(editDraft.value.favicon).trim()
    }
    await api.radio.updateStation(editDraft.value.id, body)
    showToast('已保存')
    closeEdit()
    await loadStations()
  } catch (e) {
    editError.value = e?.message || '保存失败'
  } finally {
    editSaving.value = false
  }
}

const savedUrlSet = computed(() => new Set(stations.value.map((s) => s.url)))

function isSavedUrl(url) {
  return savedUrlSet.value.has(String(url || ''))
}

function isPlayingStation(st) {
  const cur = currentPlaying.value
  if (!cur) return false
  const id = cur.radioStationId || (cur.source === 'radio' ? cur.id : '')
  return Boolean(id && id === st.id)
}

function isBufferingStation(st) {
  if (!st?.id || !isBuffering.value) return false
  if (String(loadingPlay.value || '') === String(st.id)) return true
  return isPlayingStation(st)
}

const radioBuffering = computed(() => {
  if (!isBuffering.value) return false
  if (isLiveRadioPlaying()) return true
  const cur = currentPlaying.value
  if (cur && (cur.source === 'radio' || cur.radioStationId || cur.isLive)) return true
  const lid = String(loadingPlay.value || '')
  return Boolean(lid && stations.value.some((s) => String(s.id) === lid))
})

const activeStation = computed(() => {
  const cur = currentPlaying.value
  if (cur && (cur.source === 'radio' || cur.radioStationId || isLiveRadioPlaying())) {
    const id = cur.radioStationId || cur.id
    const found = stations.value.find((s) => s.id === id)
    if (found) return found
    return {
      id,
      name: cur.name || '网络电台',
      tags: cur.album || '',
      favicon: cur.picUrl || cur.img || '',
      homepage: cur.homepage || '',
      source: 'radio',
    }
  }
  return stations.value[tuneIndex.value] || null
})

const activeCover = computed(() => coverUrl.value || '')
const liveOnAir = computed(() => (
  isLiveRadioPlaying()
  && !isPaused.value
  && !radioBuffering.value
  && Boolean(currentPlaying.value)
))
const volumePct = computed(() => Math.round((Number(volume.value) || 0) * 100))
const tuneMax = computed(() => Math.max(0, stations.value.length - 1))
const tuneLabel = computed(() => {
  if (!stations.value.length) return '—'
  return `${String(tuneIndex.value + 1).padStart(2, '0')} / ${String(stations.value.length).padStart(2, '0')}`
})

const channelCode = computed(() => {
  const name = activeStation.value?.name || ''
  if (!name) return '—'
  const digits = name.replace(/\D/g, '')
  if (digits.length >= 2) return digits.slice(0, 2)
  return name.slice(0, 2).toUpperCase()
})

const lcdTitle = computed(() => activeStation.value?.name || '待机')
const lcdSub = computed(() => {
  if (radioBuffering.value) return 'BUFFERING · PLEASE WAIT'
  if (liveOnAir.value) return 'ON AIR · STREAM'
  if (activeStation.value) return isPaused.value && isLiveRadioPlaying() ? 'PAUSED' : 'READY'
  return 'NO SIGNAL'
})

const sourceLabel = computed(() => {
  const s = activeStation.value
  if (!s) return '—'
  if (s.source === 'radio-browser') return '公共目录'
  if (s.source === 'user') return '自定义'
  return '电台'
})

const statusLabel = computed(() => {
  if (radioBuffering.value) return '缓冲中…'
  if (liveOnAir.value) return '直播中'
  if (isLiveRadioPlaying() && isPaused.value) return '已暂停'
  if (activeStation.value) return '待命'
  return '未选择'
})

const dockStatusText = computed(() => {
  if (radioBuffering.value) return '缓冲中'
  if (liveOnAir.value) return '正在收听直播'
  if (isLiveRadioPlaying() && isPaused.value) return '直播已暂停'
  if (activeStation.value) return '待命'
  return '未选择电台'
})

const tagList = computed(() => {
  const raw = String(activeStation.value?.tags || '')
  return raw.split(/[,，;/|]+/).map((t) => t.trim()).filter(Boolean).slice(0, 6)
})

function syncTuneFromPlaying() {
  const cur = currentPlaying.value
  if (!cur) return
  const id = cur.radioStationId || (cur.source === 'radio' ? cur.id : '')
  if (!id) return
  const idx = stations.value.findIndex((s) => s.id === id)
  if (idx >= 0) tuneIndex.value = idx
}

watch(stations, () => {
  if (tuneIndex.value > tuneMax.value) tuneIndex.value = tuneMax.value
  syncTuneFromPlaying()
})

watch(currentPlaying, () => syncTuneFromPlaying())

function onVolumeInput(e) {
  const n = Number(e.target.value)
  setVolume(Math.min(1, Math.max(0, n / 100)))
}

async function onTuneInput(e) {
  const idx = Number(e.target.value) || 0
  tuneIndex.value = idx
  const st = stations.value[idx]
  if (st) await onPlay(st)
}

async function onTogglePlay() {
  error.value = ''
  try {
    if (isLiveRadioPlaying() && currentPlaying.value) {
      await resumeOrTogglePause()
      return
    }
    const st = activeStation.value || stations.value[0]
    if (!st) {
      showToast('请先添加或搜索电台', 'err')
      return
    }
    await onPlay(st)
  } catch (e) {
    error.value = e?.message || '播放失败'
  }
}

async function onPrev() {
  if (!stations.value.length) return
  if (isLiveRadioPlaying() && stations.value.length > 1) {
    await playPrev()
    return
  }
  const next = (tuneIndex.value - 1 + stations.value.length) % stations.value.length
  tuneIndex.value = next
  await onPlay(stations.value[next])
}

async function onNext() {
  if (!stations.value.length) return
  if (isLiveRadioPlaying() && stations.value.length > 1) {
    await playNext()
    return
  }
  const next = (tuneIndex.value + 1) % stations.value.length
  tuneIndex.value = next
  await onPlay(stations.value[next])
}

async function loadStations() {
  loadingStations.value = true
  error.value = ''
  try {
    const res = await api.radio.stations()
    stations.value = Array.isArray(res?.data) ? res.data : []
  } catch (e) {
    error.value = e?.message || '加载电台失败'
  } finally {
    loadingStations.value = false
  }
}

async function onAddCustom() {
  const url = customUrl.value.trim()
  if (!url) {
    error.value = '请填写流地址'
    return
  }
  adding.value = true
  error.value = ''
  try {
    const cover = customCoverData.value || customCoverUrl.value.trim()
    await api.radio.addStation({
      name: customName.value.trim(),
      url,
      favicon: cover || undefined,
      source: 'user',
    })
    customName.value = ''
    customUrl.value = ''
    clearAddCover()
    closeAddModal()
    showToast('已添加到我的电台')
    await loadStations()
    viewTab.value = 'mine'
  } catch (e) {
    error.value = e?.message || '添加失败'
  } finally {
    adding.value = false
  }
}

async function onRemove(st) {
  if (!st?.id) return
  if (!window.confirm(`移除电台「${st.name}」？`)) return
  try {
    await api.radio.removeStation(st.id)
    showToast('已移除')
    await loadStations()
  } catch (e) {
    error.value = e?.message || '移除失败'
  }
}

async function onPlay(st) {
  error.value = ''
  try {
    const idx = stations.value.findIndex((s) => s.id === st.id)
    if (idx >= 0) tuneIndex.value = idx
    await playRadioStation(st)
  } catch (e) {
    error.value = e?.message || '播放失败，请检查流地址或网络'
    showToast(error.value, 'err')
  }
}

async function loadCatalog(scope = 'hot') {
  const next = scope === 'cn' ? 'cn' : 'hot'
  catalogScope.value = next
  searching.value = true
  searched.value = true
  error.value = ''
  try {
    const res = next === 'cn'
      ? await api.radio.search({ countrycode: 'CN', limit: 48 })
      : await api.radio.search({ limit: 24 })
    results.value = Array.isArray(res?.data) ? res.data : []
  } catch (e) {
    results.value = []
    error.value = e?.message || (next === 'cn' ? '国内目录加载失败' : '热门目录加载失败')
  } finally {
    searching.value = false
  }
}

async function onSearch() {
  const q = searchQ.value.trim()
  if (!q) {
    await loadCatalog(catalogScope.value === 'cn' ? 'cn' : 'hot')
    return
  }
  catalogScope.value = 'search'
  searching.value = true
  searched.value = true
  error.value = ''
  try {
    const res = await api.radio.search({ q, limit: 40 })
    results.value = Array.isArray(res?.data) ? res.data : []
  } catch (e) {
    results.value = []
    error.value = e?.message || '搜索失败'
  } finally {
    searching.value = false
  }
}

async function onSavePublic(item) {
  if (!item?.url) return
  if (isSavedUrl(item.url)) {
    showToast('已在收藏中')
    return
  }
  savingUuid.value = item.stationuuid || item.url
  try {
    await api.radio.addStation({
      name: item.name,
      url: item.url,
      homepage: item.homepage,
      favicon: item.favicon,
      tags: item.tags,
      source: 'radio-browser',
      externalId: item.stationuuid,
    })
    showToast('已收藏')
    await loadStations()
  } catch (e) {
    error.value = e?.message || '收藏失败'
  } finally {
    savingUuid.value = ''
  }
}

async function onPlayPublic(item) {
  error.value = ''
  try {
    let station = stations.value.find((s) => s.url === item.url)
    if (!station) {
      const res = await api.radio.addStation({
        name: item.name,
        url: item.url,
        homepage: item.homepage,
        favicon: item.favicon,
        tags: item.tags,
        source: 'radio-browser',
        externalId: item.stationuuid,
      })
      station = res?.data
      await loadStations()
    }
    if (station) await playRadioStation(station)
  } catch (e) {
    error.value = e?.message || '播放失败'
    showToast(error.value, 'err')
  }
}

watch(customCoverUrl, (v) => {
  if (customCoverData.value) return
  const u = String(v || '').trim()
  customCoverPreview.value = u ? coverSrc(u) : ''
})

watch(viewTab, (tab) => {
  if (tab === 'directory' && !searched.value && !searching.value) {
    loadCatalog('hot').catch(() => {})
  }
})

onMounted(async () => {
  updateClock()
  lcdMeterTimer = window.setInterval(tickLcdMeter, 160)
  clockTimer = window.setInterval(updateClock, 30000)
  await loadStations()
  if (!searchQ.value) {
    try {
      await loadCatalog('hot')
    } catch {
      /* 公共目录不可用时静默 */
    }
  }
})

onUnmounted(() => {
  clearTimeout(toastTimer)
  clearInterval(lcdMeterTimer)
  clearInterval(clockTimer)
})
</script>

<style scoped>
.radio-page {
  --rx-bg: #e8e0d2;
  --rx-cream: #f8f2e7;
  --rx-cream-deep: #eee4d3;
  --rx-panel: #fbf7ef;
  --rx-ink: #3d3227;
  --rx-ink-deep: #34291f;
  --rx-muted: #75614d;
  --rx-muted-soft: #9a8064;
  --rx-line: #d8c9b4;
  --rx-line-soft: #e0d2bf;
  --rx-accent: #b35a35;
  --rx-accent-deep: #a94e31;
  --rx-accent-hot: #c46742;
  --rx-wood: #3e3429;
  --rx-lcd: #2a342c;
  --rx-lcd-text: #e2ecca;
  --rx-dark: #30362d;
  --rx-serif: "Noto Serif SC", "Songti SC", "Source Han Serif SC", Georgia, "Times New Roman", serif;
  --rx-mono: ui-monospace, "Cascadia Mono", "SF Mono", Menlo, Consolas, monospace;
  --rx-dock-h: 90px;
  --rx-mobile-nav: var(--mobile-nav-height, 56px);

  position: relative;
  color: var(--rx-ink);
  background:
    radial-gradient(circle at 12% -8%, rgba(255, 252, 245, 0.95), transparent 36%),
    radial-gradient(circle at 92% 8%, rgba(203, 182, 150, 0.34), transparent 34%),
    linear-gradient(180deg, #ece5d9 0%, #e7ded0 46%, #eee7dc 100%);
  min-height: 100%;
  width: 100%;
  box-sizing: border-box;
  overflow-x: hidden;
  padding: 0 0 calc(var(--rx-dock-h) + 24px);
}

.page-glow {
  pointer-events: none;
  position: absolute;
  inset: 0 0 auto;
  height: 460px;
  background: radial-gradient(ellipse at top, rgba(255, 252, 246, 0.72), transparent 66%);
  z-index: 0;
}

.desktop-only { display: block; }

/* —— Header —— */
.rx-header {
  position: relative;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  max-width: 1440px;
  margin: 0 auto;
  padding: 18px 20px 10px;
  flex-wrap: wrap;
}

.brand {
  display: flex;
  align-items: center;
  gap: 12px;
  border: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
  padding: 0;
  text-align: left;
}
.brand-mark {
  width: 44px;
  height: 44px;
  border-radius: 16px;
  display: grid;
  place-items: center;
  color: #f5ead8;
  border: 1px solid #4e4133;
  background: linear-gradient(145deg, #514334, #30281f);
  box-shadow: 0 10px 20px -12px rgba(63, 51, 39, 0.8), inset 0 1px 0 rgba(255, 255, 255, 0.2);
}
.brand-cn {
  display: block;
  font-family: var(--rx-serif);
  font-size: 19px;
  letter-spacing: 0.16em;
  color: #352b22;
}
.brand-en {
  display: block;
  margin-top: 2px;
  font-size: 8px;
  font-weight: 600;
  letter-spacing: 0.3em;
  text-transform: uppercase;
  color: #8e7a63;
}

.pill-nav {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 6px;
  border-radius: 999px;
  border: 1px solid var(--rx-line);
  background: rgba(247, 240, 228, 0.8);
  box-shadow: 0 8px 24px -18px rgba(66, 49, 32, 0.55);
  backdrop-filter: blur(8px);
}
.pill {
  border: 0;
  border-radius: 999px;
  padding: 8px 16px;
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.08em;
  color: #77624c;
  background: transparent;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}
.pill:hover { background: #ece1d0; color: var(--rx-ink); }
.pill.active {
  background: var(--rx-wood);
  color: #f8f0e3;
  box-shadow: 0 4px 12px rgba(62, 52, 41, 0.24);
}

.header-meta {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-left: auto;
}
.signal-pill {
  display: flex;
  align-items: center;
  gap: 8px;
  border-radius: 999px;
  border: 1px solid var(--rx-line);
  background: rgba(248, 242, 231, 0.65);
  padding: 8px 12px;
  font-size: 9px;
  letter-spacing: 0.14em;
  color: #705d49;
}
.clock-block { text-align: right; }
.clock {
  margin: 0;
  font-family: var(--rx-mono);
  font-size: 12px;
  font-weight: 500;
  letter-spacing: 0.08em;
  color: #4b3e31;
}
.clock-label {
  margin: 2px 0 0;
  font-size: 8px;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  color: #95816b;
}
.back-chip {
  height: 40px;
  padding: 0 14px;
  border-radius: 999px;
  border: 1px solid #cbbba5;
  background: #f7efe2;
  color: #5b4938;
  font-size: 11px;
  letter-spacing: 0.06em;
  cursor: pointer;
  box-shadow: inset 0 1px 0 #fff;
}
.back-chip:hover { background: #efe2d1; }

.dot {
  display: inline-block;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #a9977f;
  flex-shrink: 0;
}
.dot.on, .dot.live, .live-dot.on { background: var(--rx-accent); box-shadow: 0 0 0 3px rgba(179, 90, 53, 0.12); }
.dot.green { background: #6f8766; box-shadow: 0 0 0 3px rgba(111, 135, 102, 0.12); }
.dot.gold { background: #cfb282; }
.dot.buf { background: #c48a2e; animation: blink-buf 0.9s ease-in-out infinite; }
.live-dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #b7a48c;
  margin-right: 6px;
  vertical-align: middle;
}

/* —— Main —— */
.rx-main {
  position: relative;
  z-index: 10;
  max-width: 1440px;
  margin: 0 auto;
  padding: 8px 20px 40px;
}

.page-toast {
  margin: 0 0 12px;
  padding: 10px 14px;
  border-radius: 999px;
  background: var(--rx-wood);
  color: #f8f0e2;
  font-size: 12px;
  width: fit-content;
}
.page-toast.err { background: #6b3a2c; }

.eyebrow, .eyebrow.light {
  display: flex;
  align-items: center;
  gap: 12px;
}
.eyebrow p, .eyebrow-sm {
  margin: 0;
  font-size: 9px;
  font-weight: 600;
  letter-spacing: 0.34em;
  text-transform: uppercase;
  color: #8d7357;
}
.eyebrow.light p { color: #c6b99f; }
.eyebrow-line {
  width: 40px;
  height: 1px;
  background: #a98e6d;
  flex-shrink: 0;
}
.eyebrow.light .eyebrow-line { background: #a79272; }
.eyebrow-sm { letter-spacing: 0.26em; }

.hero {
  display: flex;
  justify-content: space-between;
  gap: 28px;
  align-items: flex-end;
  padding: 16px 0 28px;
  flex-wrap: wrap;
}
.hero-copy { max-width: 760px; }
.hero-title, .tab-title {
  margin: 16px 0 0;
  font-family: var(--rx-serif);
  font-size: clamp(32px, 5vw, 56px);
  line-height: 1.15;
  letter-spacing: -0.02em;
  font-weight: 500;
  color: var(--rx-ink-deep);
}
.hero-title em {
  font-style: normal;
  color: #a64f30;
}
.tab-title.light { color: #f4ebdc; }
.hero-lead {
  margin: 18px 0 0;
  max-width: 570px;
  font-size: 13px;
  line-height: 1.95;
  letter-spacing: 0.02em;
  color: var(--rx-muted);
}
.hero-stats {
  display: flex;
  gap: 28px;
  border-left: 1px solid #cbbba5;
  padding-left: 24px;
}
.stat-num {
  margin: 0;
  font-family: var(--rx-serif);
  font-size: 30px;
  line-height: 1;
  color: #3b3026;
}
.stat-num.accent { color: #a64f30; }
.stat-label {
  margin: 8px 0 0;
  font-size: 9px;
  letter-spacing: 0.16em;
  color: #856f58;
}

/* —— Receiver —— */
.receiver-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
  gap: 24px;
  align-items: stretch;
}

.device-wrap { position: relative; min-width: 0; }
.device-shadow {
  position: absolute;
  left: 64px;
  right: 64px;
  bottom: -20px;
  height: 56px;
  border-radius: 50%;
  background: rgba(109, 82, 55, 0.25);
  filter: blur(24px);
}
.device-chassis {
  position: relative;
  border-radius: 38px;
  border: 1px solid rgba(255, 250, 240, 0.9);
  background: linear-gradient(150deg, #f6efe2 0%, #e5d7c1 56%, #d4c1a5 100%);
  padding: 10px;
  box-shadow:
    0 44px 70px -38px rgba(74, 54, 34, 0.9),
    0 12px 24px -18px rgba(74, 54, 34, 0.45);
}
.device-foot {
  position: absolute;
  bottom: -12px;
  width: 64px;
  height: 20px;
  border-radius: 0 0 16px 16px;
  background: #3d3227;
  box-shadow: 0 5px 8px rgba(57, 41, 26, 0.35);
}
.device-foot.left { left: 56px; }
.device-foot.right { right: 56px; }

.device-face {
  position: relative;
  overflow: hidden;
  border-radius: 30px;
  border: 1px solid rgba(197, 176, 146, 0.75);
  background: linear-gradient(140deg, #f9f3e8, #ecdfca 58%, #e8dac4);
  padding: 18px 20px 16px;
  box-shadow:
    inset 0 2px 2px rgba(255, 255, 255, 0.95),
    inset 0 -5px 18px rgba(117, 92, 62, 0.13);
}
.device-grain {
  pointer-events: none;
  position: absolute;
  inset: 0;
  opacity: 0.2;
  background: repeating-linear-gradient(
    112deg,
    rgba(255, 255, 255, 0.12) 0,
    rgba(255, 255, 255, 0.12) 1px,
    transparent 1px,
    transparent 7px
  );
}
.device-top {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 14px;
}
.device-brand { display: flex; align-items: center; gap: 12px; }
.mini-knob {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  color: #6f5a43;
  border: 1px solid #b9a487;
  background: #eee1cf;
  box-shadow: inset 0 1px 1px #fff, 0 2px 4px rgba(103, 80, 55, 0.15);
}
.device-brand-en {
  margin: 0;
  font-size: 8px;
  font-weight: 600;
  letter-spacing: 0.32em;
  text-transform: uppercase;
  color: #92785b;
}
.device-model {
  margin: 2px 0 0;
  font-size: 10px;
  font-weight: 500;
  letter-spacing: 0.24em;
  color: #574637;
}
.on-air-tag {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 8px;
  font-weight: 600;
  letter-spacing: 0.22em;
  text-transform: uppercase;
  color: #806a51;
}
.on-air-tag .dot { background: #a9977f; }
.on-air-tag.live .dot {
  background: #a94e32;
  box-shadow: 0 0 0 3px rgba(169, 78, 50, 0.12), 0 0 10px rgba(169, 78, 50, 0.38);
}
.on-air-tag.buffering .dot {
  background: #c48a2e;
  animation: blink-buf 0.9s ease-in-out infinite;
}

.device-body {
  position: relative;
  display: grid;
  grid-template-columns: minmax(140px, 0.9fr) minmax(0, 1.1fr);
  gap: 18px;
}

.speaker { position: relative; min-height: 280px; }
.speaker-frame {
  position: relative;
  height: 100%;
  min-height: 280px;
  overflow: hidden;
  border-radius: 20px;
  border: 1px solid #b19674;
  background: linear-gradient(135deg, #c4ad8d, #ac9474);
  padding: 10px;
  box-shadow: inset 0 2px 2px rgba(255, 255, 255, 0.36), 0 16px 28px -16px rgba(65, 45, 28, 0.68);
}
.speaker-mesh {
  height: 100%;
  min-height: 260px;
  border-radius: 13px;
  border: 1px solid #6b5947;
  background:
    radial-gradient(circle at center, #251f19 1.15px, transparent 1.45px) 0 0 / 7px 7px,
    #3b3228;
  box-shadow: inset 0 12px 32px rgba(0, 0, 0, 0.78), inset 0 0 70px rgba(0, 0, 0, 0.58);
}
.speaker-badge {
  position: absolute;
  left: 22px;
  top: 22px;
  border-radius: 999px;
  border: 1px solid rgba(244, 231, 213, 0.25);
  background: rgba(32, 26, 21, 0.45);
  padding: 4px 10px;
  font-size: 7px;
  letter-spacing: 0.25em;
  text-transform: uppercase;
  color: rgba(231, 211, 185, 0.7);
  backdrop-filter: blur(4px);
}
.speaker-foot {
  position: absolute;
  right: 22px;
  bottom: 22px;
  text-align: right;
  color: rgba(234, 215, 189, 0.8);
}
.speaker-foot p {
  margin: 0;
  font-family: var(--rx-serif);
  font-size: 13px;
  letter-spacing: 0.18em;
}
.speaker-foot span {
  display: block;
  margin-top: 4px;
  font-size: 7px;
  letter-spacing: 0.26em;
  text-transform: uppercase;
  color: rgba(200, 180, 155, 0.55);
}
.stay-chip {
  position: absolute;
  left: 50%;
  bottom: -4px;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 6px;
  border-radius: 999px;
  border: 1px solid #ccbba4;
  background: #f1e6d6;
  padding: 4px 12px;
  font-size: 7px;
  letter-spacing: 0.2em;
  color: #8c7358;
  box-shadow: 0 3px 7px rgba(90, 68, 45, 0.18);
  white-space: nowrap;
}
.stay-chip .dot { background: var(--rx-accent); width: 4px; height: 4px; }

.controls {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}

.lcd {
  position: relative;
  overflow: hidden;
  border-radius: 16px;
  border: 1px solid #202a22;
  background: linear-gradient(150deg, #4b5948, #2a342c 72%);
  padding: 14px;
  color: var(--rx-lcd-text);
  box-shadow:
    0 2px 0 rgba(255, 255, 255, 0.46),
    inset 0 4px 14px rgba(0, 0, 0, 0.64),
    inset 0 -1px 0 rgba(255, 255, 255, 0.06);
  opacity: 0.78;
  transition: opacity 0.2s ease;
}
.lcd.on { opacity: 1; }
.lcd.buffering {
  box-shadow:
    0 2px 0 rgba(255, 255, 255, 0.46),
    inset 0 4px 14px rgba(0, 0, 0, 0.64),
    0 0 18px rgba(216, 195, 143, 0.18);
}
.lcd-scan {
  pointer-events: none;
  position: absolute;
  inset: 0;
  background: repeating-linear-gradient(
    0deg,
    rgba(255, 255, 255, 0.027) 0,
    rgba(255, 255, 255, 0.027) 1px,
    transparent 1px,
    transparent 4px
  );
}
.lcd-top {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.lcd-ch {
  font-family: var(--rx-mono);
  font-size: 9px;
  letter-spacing: 0.2em;
  color: #b3c2a6;
}
.lcd-mode {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border-radius: 999px;
  border: 1px solid rgba(216, 195, 143, 0.25);
  background: rgba(216, 195, 143, 0.1);
  padding: 2px 8px;
  font-size: 7px;
  font-weight: 600;
  letter-spacing: 0.18em;
  color: #e4d5a8;
}
.lcd-mode.live { animation: blink-live 1.2s step-end infinite; }
.lcd-mode.buf {
  color: #ffe08a;
  border-color: rgba(255, 224, 138, 0.3);
  animation: blink-buf 0.9s ease-in-out infinite;
}
.lcd-title {
  position: relative;
  z-index: 1;
  margin: 10px 0 0;
  font-family: var(--rx-serif);
  font-size: 22px;
  line-height: 1.2;
  letter-spacing: 0.03em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  text-shadow: 0 0 10px rgba(226, 236, 202, 0.25);
}
.lcd-sub {
  position: relative;
  z-index: 1;
  margin: 6px 0 0;
  font-size: 9px;
  letter-spacing: 0.12em;
  color: #aebda4;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.lcd.buffering .lcd-sub { color: #ffe08a; }
.lcd-bottom {
  position: relative;
  z-index: 1;
  margin-top: 12px;
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
}
.lcd-freq {
  font-family: var(--rx-mono);
  font-size: 9px;
  letter-spacing: 0.16em;
  color: #d9cba4;
}

.signal-bars {
  display: flex;
  align-items: flex-end;
  gap: 2px;
  min-width: 100px;
  height: 20px;
}
.signal-bars i {
  flex: 1 1 0;
  min-width: 2px;
  border-radius: 999px;
  background: rgba(216, 229, 189, 0.8);
  transition: height 0.12s ease;
}
.signal-bars.tall {
  height: 56px;
  min-width: 0;
}
.signal-bars.tall i { background: rgba(163, 78, 49, 0.7); }
.signal-bars.sm { height: 20px; min-width: 72px; }
.signal-bars.sm i { background: rgba(179, 90, 53, 0.7); }
.lcd-bars { height: 20px; min-width: 100px; }

.slider-block { min-width: 0; }
.slider-head {
  display: flex;
  justify-content: space-between;
  margin-bottom: 8px;
  font-size: 9px;
  font-weight: 500;
  letter-spacing: 0.17em;
  text-transform: uppercase;
  color: #80694f;
}
.slider-val {
  font-family: var(--rx-mono);
  font-size: 10px;
  font-weight: 600;
  letter-spacing: normal;
  text-transform: none;
  color: #403328;
}
.slider-track-wrap { position: relative; padding: 2px 0 4px; }
.slider-ticks {
  display: flex;
  justify-content: space-between;
  margin-top: 6px;
  padding: 0 2px;
}
.slider-ticks i {
  width: 1px;
  height: 6px;
  background: rgba(143, 119, 90, 0.35);
}

.phys-slider {
  -webkit-appearance: none;
  appearance: none;
  width: 100%;
  height: 14px;
  border-radius: 999px;
  border: 1px solid #b9a181;
  background: #d8c7af;
  box-shadow: inset 0 2px 4px rgba(84, 63, 43, 0.3), 0 1px 0 rgba(255, 255, 255, 0.65);
  outline: none;
  cursor: pointer;
}
.phys-slider.vol { height: 10px; }
.phys-slider:disabled { opacity: 0.45; cursor: not-allowed; }
.phys-slider::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 20px;
  height: 32px;
  border-radius: 6px;
  border: 1px solid #ac9270;
  background: linear-gradient(180deg, #fffaf0, #ddcdb4);
  box-shadow: 0 2px 5px rgba(80, 60, 40, 0.38), inset 0 1px 0 #fff;
  cursor: grab;
}
.phys-slider.vol::-webkit-slider-thumb {
  width: 20px;
  height: 20px;
  border-radius: 50%;
}
.phys-slider::-moz-range-thumb {
  width: 20px;
  height: 32px;
  border-radius: 6px;
  border: 1px solid #ac9270;
  background: linear-gradient(180deg, #fffaf0, #ddcdb4);
  box-shadow: 0 2px 5px rgba(80, 60, 40, 0.38);
  cursor: grab;
}
.phys-slider.vol::-moz-range-thumb {
  width: 20px;
  height: 20px;
  border-radius: 50%;
}

.phys-keys {
  display: grid;
  grid-template-columns: 1fr 1.2fr 1fr 1fr;
  gap: 8px;
  margin-top: auto;
  padding-top: 4px;
}
.phys-key {
  height: 54px;
  border: 1px solid #c4b092;
  border-radius: 14px;
  color: #5b4938;
  background: linear-gradient(180deg, #fcf7ed, #e5d6bf);
  box-shadow:
    0 4px 0 #c7b69e,
    0 7px 12px -7px rgba(78, 57, 37, 0.55),
    inset 0 1px 0 #fff;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  transition: transform 0.08s ease, filter 0.08s ease;
}
.phys-key span {
  font-size: 7px;
  letter-spacing: 0.08em;
}
.phys-key:hover:not(:disabled) { filter: brightness(1.03); }
.phys-key:active:not(:disabled) {
  transform: translateY(2px);
  box-shadow: 0 2px 0 #c7b69e, inset 0 1px 2px rgba(112, 88, 60, 0.16);
}
.phys-key:disabled { opacity: 0.4; cursor: not-allowed; }
.phys-key.primary {
  color: #fff7e9;
  border-color: #9d4328;
  background: linear-gradient(180deg, #c46742, #a94a2d);
  box-shadow:
    0 4px 0 #8e3c24,
    0 9px 16px -7px rgba(140, 58, 34, 0.62),
    inset 0 1px 0 rgba(255, 255, 255, 0.28);
}
.phys-key.primary.active {
  box-shadow:
    0 4px 0 #8e3c24,
    0 0 0 2px rgba(179, 90, 53, 0.25),
    0 9px 16px -7px rgba(140, 58, 34, 0.62);
}
.phys-key.primary.buffering { animation: phys-buf-pulse 1.2s ease-in-out infinite; }
.phys-spin {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  border: 2px solid rgba(255, 255, 255, 0.35);
  border-top-color: #fff;
  animation: phys-spin 0.7s linear infinite;
}
.phys-spin.light { border-color: rgba(255, 247, 233, 0.35); border-top-color: #fff7e9; }

.device-bottom {
  position: relative;
  margin-top: 18px;
  padding-top: 12px;
  border-top: 1px solid rgba(211, 195, 173, 0.8);
  display: flex;
  justify-content: space-between;
  gap: 12px;
  font-size: 7px;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  color: #9a856b;
}
.device-bottom span { display: inline-flex; align-items: center; gap: 6px; }

/* —— Info panel —— */
.info-panel {
  display: flex;
  flex-direction: column;
  border-radius: 30px;
  border: 1px solid var(--rx-line);
  background: rgba(248, 242, 231, 0.9);
  padding: 22px 24px;
  box-shadow: 0 26px 55px -35px rgba(72, 52, 34, 0.68), inset 0 1px 0 rgba(255, 255, 255, 0.85);
  backdrop-filter: blur(6px);
  min-width: 0;
}
.info-head { margin-bottom: 4px; }
.info-brand { display: flex; gap: 16px; align-items: flex-start; min-width: 0; }
.info-avatar {
  width: 82px;
  height: 82px;
  border-radius: 21px;
  overflow: hidden;
  flex-shrink: 0;
  display: grid;
  place-items: center;
  text-align: center;
  color: #fff4e2;
  border: 1px solid #a85536;
  background: linear-gradient(145deg, #c36b44, #9b4028);
  box-shadow: 0 14px 22px -16px rgba(132, 55, 32, 0.8), inset 0 1px 0 rgba(255, 255, 255, 0.25);
}
.info-avatar img { width: 100%; height: 100%; object-fit: cover; }
.avatar-code {
  margin: 0;
  font-family: var(--rx-serif);
  font-size: 32px;
  line-height: 1;
  letter-spacing: -0.04em;
}
.info-avatar > span {
  font-size: 6px;
  letter-spacing: 0.3em;
  text-transform: uppercase;
  color: rgba(247, 217, 197, 0.8);
}
.info-copy { min-width: 0; padding-top: 4px; }
.info-live {
  margin: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 8px;
  font-weight: 600;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  color: #9a7f61;
}
.info-copy h2 {
  margin: 8px 0 0;
  font-family: var(--rx-serif);
  font-size: clamp(22px, 2.4vw, 32px);
  line-height: 1.2;
  letter-spacing: 0.01em;
  color: #33281e;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.info-meta {
  margin: 6px 0 0;
  font-size: 10px;
  letter-spacing: 0.07em;
  color: #7e6a53;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.info-divider {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 18px;
  padding: 12px 0;
  border-top: 1px solid #ddcfba;
  border-bottom: 1px solid #ddcfba;
}
.info-divider p {
  margin: 0;
  font-family: var(--rx-serif);
  font-size: 16px;
  letter-spacing: 0.03em;
  color: #44372b;
}
.status-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border-radius: 999px;
  border: 1px solid #d5bea8;
  background: #f3e8d8;
  padding: 4px 10px;
  font-size: 8px;
  font-weight: 600;
  letter-spacing: 0.13em;
  color: #8f7b64;
}
.status-chip.live { color: #a14c31; }
.status-chip.live .dot { background: var(--rx-accent); }
.status-chip.buffering { color: #c48a2e; }

.info-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px 24px;
  padding-top: 14px;
}
.info-cell {
  border-bottom: 1px solid #e4d9c9;
  padding-bottom: 12px;
}
.info-cell .k {
  margin: 0;
  font-size: 8px;
  letter-spacing: 0.16em;
  color: #9b8570;
}
.info-cell .v {
  margin: 6px 0 0;
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.03em;
  color: #4b3c2e;
  display: flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.info-cell .v.live { color: #a34e31; }
.info-cell .v.buffering { color: #c48a2e; }

.tag-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 14px;
}
.tag-row.compact { margin-top: 12px; }
.tag-chip {
  border-radius: 6px;
  border: 1px solid #d6c8b5;
  background: #f4ebde;
  padding: 4px 8px;
  font-size: 8px;
  letter-spacing: 0.06em;
  color: #826d56;
}
.homepage-link {
  display: inline-block;
  margin-top: 12px;
  font-size: 12px;
  color: var(--rx-accent-deep);
  text-decoration: none;
}
.homepage-link:hover { text-decoration: underline; }

.signal-card {
  margin-top: auto;
  padding-top: 18px;
  border-radius: 18px;
  border: 1px solid #cdbda7;
  background: #eee4d3;
  padding: 16px;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.7);
}
.signal-card-head,
.signal-card-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 7px;
  letter-spacing: 0.12em;
  color: #9a846c;
}
.signal-card-head p {
  margin: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 8px;
  font-weight: 600;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: #6f5b46;
}
.signal-card-head .dot,
.signal-card-foot .dot { background: var(--rx-accent); width: 6px; height: 6px; }
.signal-card .signal-bars { margin: 14px 0; }
.signal-card-foot {
  border-top: 1px solid #d7c7b2;
  padding-top: 12px;
}
.signal-card-foot span { display: inline-flex; align-items: center; gap: 6px; }

/* —— Home lower —— */
.home-lower {
  margin-top: 28px;
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
  gap: 24px;
}
.mine-preview,
.panel,
.side-card,
.dir-footer-cta {
  border-radius: 26px;
  border: 1px solid var(--rx-line);
  background: rgba(248, 242, 231, 0.85);
  padding: 20px 22px;
  box-shadow: 0 18px 40px -30px rgba(69, 50, 32, 0.64);
}
.section-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}
.section-title {
  margin: 6px 0 0;
  font-family: var(--rx-serif);
  font-size: 23px;
  letter-spacing: 0.02em;
  color: #3a2f25;
  font-weight: 500;
}
.section-title span {
  margin-left: 8px;
  font-family: inherit;
  font-size: 9px;
  font-weight: 500;
  letter-spacing: 0.12em;
  color: var(--rx-muted-soft);
  vertical-align: middle;
}
.ghost-link {
  border: 1px solid #d0c0aa;
  border-radius: 999px;
  background: #f2e8da;
  padding: 8px 14px;
  font-size: 9px;
  font-weight: 500;
  letter-spacing: 0.08em;
  color: #705b45;
  cursor: pointer;
  white-space: nowrap;
}
.ghost-link:hover { background: #eee0cf; border-color: #b9a488; }

.preview-list {
  margin-top: 18px;
  display: grid;
  gap: 10px;
  grid-template-columns: 1fr 1fr;
}
.preview-row,
.preview-add {
  display: flex;
  align-items: center;
  gap: 12px;
  border-radius: 16px;
  border: 1px solid var(--rx-line-soft);
  background: var(--rx-panel);
  padding: 12px;
  text-align: left;
  color: inherit;
  cursor: pointer;
  transition: transform 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease;
}
.preview-add { border-style: dashed; background: rgba(244, 235, 222, 0.6); }
.preview-row:hover,
.preview-add:hover {
  transform: translateY(-2px);
  border-color: #c6b398;
  box-shadow: 0 10px 22px -18px rgba(61, 44, 28, 0.55);
}
.preview-row.playing { border-color: rgba(179, 90, 53, 0.45); }
.preview-cover {
  width: 44px;
  height: 44px;
  border-radius: 12px;
  overflow: hidden;
  flex-shrink: 0;
  display: grid;
  place-items: center;
  color: #fff3de;
  font-family: var(--rx-serif);
  font-size: 14px;
  position: relative;
}
.preview-cover img { width: 100%; height: 100%; object-fit: cover; }
.preview-cover.hollow {
  border: 1px solid #d3c3ad;
  background: #faf5ec;
  color: #937d64;
  font-size: 18px;
}
.preview-copy { min-width: 0; flex: 1; }
.preview-name {
  display: block;
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.03em;
  color: #423529;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.preview-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
  font-size: 8px;
  letter-spacing: 0.06em;
  color: #927b63;
}
.preview-meta .dot { width: 4px; height: 4px; background: var(--rx-accent); }
.preview-play { color: #b2a28d; font-size: 12px; }

.dir-cta {
  position: relative;
  overflow: hidden;
  border: 0;
  border-radius: 26px;
  background: var(--rx-dark);
  color: #f2eadb;
  padding: 22px 24px;
  text-align: left;
  cursor: pointer;
  box-shadow: 0 24px 45px -30px rgba(35, 40, 31, 0.95);
  transition: transform 0.2s ease, box-shadow 0.2s ease;
}
.dir-cta:hover {
  transform: translateY(-4px);
  box-shadow: 0 30px 55px -28px rgba(35, 40, 31, 1);
}
.dir-cta-rings {
  pointer-events: none;
  position: absolute;
  right: -80px;
  top: -96px;
  width: 256px;
  height: 256px;
  border-radius: 50%;
  border: 1px solid rgba(216, 201, 166, 0.1);
  box-shadow: 0 0 0 56px rgba(216, 201, 166, 0.05);
}
.dir-cta-top {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.dir-cta-top p {
  margin: 0;
  font-size: 8px;
  font-weight: 600;
  letter-spacing: 0.28em;
  text-transform: uppercase;
  color: #c7b99f;
}
.dir-cta-top span {
  border-radius: 999px;
  border: 1px solid rgba(200, 185, 151, 0.2);
  background: rgba(200, 185, 151, 0.1);
  padding: 4px 10px;
  font-size: 8px;
  letter-spacing: 0.1em;
  color: #e1d4b9;
}
.dir-cta h2 {
  position: relative;
  margin: 16px 0 0;
  max-width: 330px;
  font-family: var(--rx-serif);
  font-size: 25px;
  line-height: 1.4;
  letter-spacing: 0.02em;
  font-weight: 500;
  color: #f4ebdc;
}
.dir-cta-lead {
  position: relative;
  margin: 12px 0 0;
  max-width: 340px;
  font-size: 10px;
  line-height: 1.8;
  letter-spacing: 0.03em;
  color: #b9ae9b;
}
.dir-cta-tags {
  position: relative;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 18px;
}
.dir-cta-tags span {
  border-radius: 999px;
  border: 1px solid rgba(221, 208, 181, 0.15);
  background: rgba(241, 232, 215, 0.1);
  padding: 4px 10px;
  font-size: 8px;
  letter-spacing: 0.1em;
  color: #ded1b8;
}
.dir-cta-foot {
  position: relative;
  margin-top: 18px;
  padding-top: 14px;
  border-top: 1px solid rgba(241, 232, 215, 0.1);
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  font-size: 9px;
  font-weight: 500;
  letter-spacing: 0.12em;
  color: #e6d9c1;
}
.mini-bars {
  display: flex;
  align-items: flex-end;
  gap: 4px;
  height: 28px;
}
.mini-bars i {
  width: 1px;
  background: rgba(213, 197, 168, 0.35);
}
.mini-bars i:nth-child(1) { height: 12px; }
.mini-bars i:nth-child(2) { height: 20px; }
.mini-bars i:nth-child(3) { height: 8px; }
.mini-bars i:nth-child(4) { height: 24px; }
.mini-bars i:nth-child(5) { height: 16px; }
.mini-bars i:nth-child(6) { height: 28px; }
.mini-bars i:nth-child(7) { height: 12px; }
.mini-bars i:nth-child(8) { height: 20px; }

/* —— Mine / Directory tabs —— */
.tab-hero {
  display: flex;
  justify-content: space-between;
  gap: 24px;
  align-items: flex-end;
  padding: 12px 0 24px;
  flex-wrap: wrap;
}
.tab-actions { display: flex; flex-wrap: wrap; gap: 10px; }

.btn-ghost,
.btn-accent,
.btn-play {
  border-radius: 999px;
  font-size: 10px;
  font-weight: 500;
  letter-spacing: 0.06em;
  cursor: pointer;
  transition: transform 0.12s ease, background 0.12s ease, border-color 0.12s ease;
}
.btn-ghost {
  border: 1px solid #cdbca6;
  background: rgba(247, 240, 228, 0.75);
  color: #6c5844;
  padding: 10px 16px;
}
.btn-ghost.sm {
  border-radius: 10px;
  padding: 8px 10px;
  font-size: 8px;
}
.btn-ghost:hover { background: #f2e7d8; border-color: #b9a488; }
.btn-accent {
  border: 1px solid #9d4328;
  background: linear-gradient(180deg, #c46742, #a94a2d);
  color: #fff7e9;
  padding: 10px 16px;
  box-shadow: 0 8px 16px -9px rgba(140, 58, 34, 0.75), inset 0 1px 0 rgba(255, 255, 255, 0.25);
}
.btn-accent:hover { transform: translateY(-1px); }
.btn-accent:disabled,
.btn-ghost:disabled,
.btn-play:disabled { opacity: 0.55; cursor: not-allowed; transform: none; }
.btn-play {
  border: 0;
  border-radius: 10px;
  background: var(--rx-accent-deep);
  color: #fff7e9;
  padding: 8px 12px;
  font-size: 9px;
  box-shadow: 0 4px 8px -5px rgba(137, 57, 33, 0.8);
}
.btn-play:hover { background: #97462c; }

.mine-layout {
  display: grid;
  grid-template-columns: 260px minmax(0, 1fr);
  gap: 24px;
  align-items: start;
}
.side-card-top { display: flex; justify-content: space-between; align-items: center; }
.side-count {
  display: flex;
  align-items: flex-end;
  gap: 12px;
  margin-top: 12px;
}
.side-count .big {
  margin: 0;
  font-family: var(--rx-serif);
  font-size: 64px;
  line-height: 1;
  letter-spacing: -0.05em;
  color: #3a2e24;
}
.side-count p {
  margin: 0 0 8px;
  font-size: 9px;
  line-height: 1.6;
  letter-spacing: 0.1em;
  color: #8f7860;
}
.side-count em {
  font-style: normal;
  color: #a34e31;
}
.side-cta {
  display: block;
  width: 100%;
  margin-top: 18px;
  padding: 12px 14px;
  border: 0;
  border-radius: 14px;
  text-align: left;
  cursor: pointer;
  font-size: 10px;
  letter-spacing: 0.08em;
}
.side-cta.dark {
  background: var(--rx-dark);
  color: #e8dcc4;
}
.panel-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 16px;
  padding-bottom: 14px;
  border-bottom: 1px solid #dfd2c0;
}

.station-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 16px;
}
.station-card {
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
  border-radius: 22px;
  border: 1px solid #dacbb7;
  background: var(--rx-panel);
  box-shadow: 0 12px 26px -24px rgba(60, 43, 28, 0.62);
  transition: transform 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease;
}
.station-card:hover {
  transform: translateY(-4px);
  border-color: #c4b095;
  box-shadow: 0 22px 35px -25px rgba(60, 43, 28, 0.6);
}
.station-card.playing { border-color: rgba(169, 78, 49, 0.5); }
.card-art {
  position: relative;
  height: 140px;
  overflow: hidden;
  color: #fff3df;
  padding: 14px;
}
.card-art-img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  opacity: 0.85;
}
.card-art-overlay {
  position: relative;
  z-index: 1;
  display: flex;
  justify-content: space-between;
  gap: 8px;
}
.ch-badge,
.live-badge {
  border-radius: 999px;
  border: 1px solid rgba(255, 243, 223, 0.25);
  background: rgba(76, 44, 29, 0.2);
  padding: 4px 8px;
  font-size: 7px;
  font-weight: 600;
  letter-spacing: 0.14em;
  backdrop-filter: blur(4px);
}
.live-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.live-badge.buf { background: rgba(196, 138, 46, 0.45); }
.card-art-title {
  position: absolute;
  left: 14px;
  bottom: 14px;
  z-index: 1;
  margin: 0;
  font-family: var(--rx-serif);
  font-size: 22px;
  line-height: 1;
  letter-spacing: 0.04em;
  max-width: calc(100% - 28px);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  text-shadow: 0 2px 8px rgba(0, 0, 0, 0.25);
}
.card-body {
  display: flex;
  flex-direction: column;
  flex: 1;
  padding: 16px;
}
.card-title-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}
.card-title-row h3 {
  margin: 0;
  font-family: var(--rx-serif);
  font-size: 17px;
  letter-spacing: 0.02em;
  color: #3b2f24;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.card-title-row p {
  margin: 4px 0 0;
  font-size: 8px;
  letter-spacing: 0.05em;
  color: #927b63;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.pulse-dot {
  width: 8px;
  height: 8px;
  margin-top: 6px;
  border-radius: 50%;
  background: #cbbba5;
  flex-shrink: 0;
}
.pulse-dot.on {
  background: var(--rx-accent);
  box-shadow: 0 0 0 3px rgba(179, 90, 53, 0.1);
}
.card-actions {
  margin-top: auto;
  padding-top: 14px;
  display: flex;
  align-items: center;
  gap: 8px;
}
.icon-btn {
  width: 32px;
  height: 32px;
  border-radius: 10px;
  border: 1px solid #ded0bd;
  background: #f8f1e6;
  color: #846f58;
  cursor: pointer;
  display: grid;
  place-items: center;
  font-size: 13px;
}
.icon-btn:hover { background: #efe2d1; border-color: #b8a489; }
.icon-btn.danger:hover { color: var(--rx-accent-deep); border-color: #c59a80; background: #f4e4d8; }

.empty-hint,
.empty-inline {
  padding: 28px 18px;
  text-align: center;
  color: var(--rx-muted);
  font-size: 13px;
}
.empty-hint.dashed {
  border: 1px dashed #cbb9a2;
  border-radius: 20px;
  background: rgba(245, 236, 223, 0.6);
}
.empty-title {
  margin: 0 0 8px;
  font-family: var(--rx-serif);
  font-size: 18px;
  color: #4c3c2e;
}
.empty-actions {
  margin-top: 16px;
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 10px;
}

/* Directory */
.dir-hero {
  position: relative;
  overflow: hidden;
  border-radius: 32px;
  background: var(--rx-dark);
  color: #f2eadb;
  padding: 28px 32px;
  box-shadow: 0 30px 60px -38px rgba(37, 43, 33, 0.95);
}
.dir-hero-rings {
  pointer-events: none;
  position: absolute;
  right: -100px;
  top: -120px;
  width: 360px;
  height: 360px;
  border-radius: 50%;
  border: 1px solid rgba(229, 216, 192, 0.1);
  box-shadow: 0 0 0 70px rgba(229, 216, 192, 0.05);
}
.dir-hero-grid { position: relative; }
.dir-hero-lead {
  margin: 16px 0 0;
  max-width: 520px;
  font-size: 11px;
  line-height: 1.9;
  color: #b9ae9b;
}
.dir-search {
  margin-top: 22px;
  max-width: 560px;
  display: flex;
  align-items: center;
  gap: 8px;
  border-radius: 16px;
  border: 1px solid rgba(232, 221, 200, 0.2);
  background: #f8f1e5;
  padding: 6px;
  box-shadow: 0 15px 30px -24px rgba(0, 0, 0, 0.7);
}
.dir-search input {
  flex: 1;
  min-width: 0;
  height: 36px;
  border: 0;
  background: transparent;
  padding: 0 10px;
  font-size: 12px;
  color: #44362a;
  outline: none;
}
.dir-search button {
  border: 0;
  border-radius: 12px;
  background: var(--rx-accent-deep);
  color: #fff7e9;
  padding: 10px 16px;
  font-size: 9px;
  font-weight: 500;
  letter-spacing: 0.08em;
  cursor: pointer;
}
.dir-search button:disabled { opacity: 0.6; cursor: not-allowed; }
.dir-meta {
  margin-top: 18px;
  display: flex;
  flex-wrap: wrap;
  gap: 18px;
  font-size: 8px;
  letter-spacing: 0.1em;
  color: #a89c87;
}
.dir-meta span { display: inline-flex; align-items: center; gap: 8px; }

.dir-section { margin-top: 22px; }
.dir-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  margin-bottom: 18px;
}
.chip-row { display: flex; flex-wrap: wrap; gap: 8px; }
.filter-chip {
  border-radius: 999px;
  border: 1px solid #d0c0aa;
  background: rgba(247, 240, 228, 0.7);
  color: #77624c;
  padding: 8px 16px;
  font-size: 9px;
  font-weight: 500;
  letter-spacing: 0.08em;
  cursor: pointer;
}
.filter-chip:hover:not(:disabled) { background: #f2e7d8; border-color: #bba68a; }
.filter-chip.active {
  border-color: transparent;
  background: var(--rx-wood);
  color: #f8f0e3;
  box-shadow: 0 4px 10px rgba(62, 52, 41, 0.2);
}
.filter-chip:disabled { opacity: 0.55; cursor: default; }
.result-count {
  margin: 0;
  font-size: 9px;
  letter-spacing: 0.08em;
  color: #8f7a63;
}
.result-count strong {
  font-family: var(--rx-mono);
  color: #4d3e30;
}
.dir-footer-cta {
  margin-top: 22px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  flex-wrap: wrap;
}

.rx-footer {
  margin-top: 36px;
  padding: 22px 0;
  border-top: 1px solid #d3c4b0;
  display: flex;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  font-size: 8px;
  letter-spacing: 0.1em;
  color: #927f6a;
}
.rx-footer p { margin: 0; }

/* —— Dock —— */
.rx-dock {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 40;
  padding: 0 12px calc(10px + env(safe-area-inset-bottom, 0px));
  pointer-events: none;
}
.dock-inner {
  pointer-events: auto;
  max-width: 1440px;
  margin: 0 auto;
  display: flex;
  align-items: center;
  gap: 12px;
  border-radius: 20px;
  border: 1px solid #cbbca6;
  background: rgba(248, 242, 231, 0.95);
  padding: 12px 14px;
  box-shadow: 0 18px 50px -20px rgba(50, 37, 25, 0.58), inset 0 1px 0 #fff;
  backdrop-filter: blur(16px);
}
.dock-left {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  flex: 1;
}
.dock-cover {
  width: 40px;
  height: 40px;
  border-radius: 12px;
  overflow: hidden;
  flex-shrink: 0;
  display: grid;
  place-items: center;
  color: #705b45;
  border: 1px solid #c9b89f;
  background: linear-gradient(145deg, #f8f0e3, #e6d7c0);
  box-shadow: inset 0 1px 0 #fff;
}
.dock-cover img { width: 100%; height: 100%; object-fit: cover; }
.dock-copy { min-width: 0; }
.dock-status {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 8px;
  font-weight: 600;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: #8f7358;
}
.dock-live-tag {
  border-radius: 999px;
  border: 1px solid #d3c1ac;
  padding: 2px 6px;
  font-size: 7px;
  letter-spacing: 0.1em;
  color: #9a7e61;
}
.dock-live-tag.buf { color: #c48a2e; border-color: rgba(196, 138, 46, 0.4); }
.dock-name {
  margin: 4px 0 0;
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.03em;
  color: #3e3227;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dock-meta {
  margin-left: 8px;
  font-size: 9px;
  font-weight: 400;
  color: #8a755e;
}
.dock-controls {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}
.dock-btn {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  border: 1px solid #d3c3ad;
  background: #f5ede0;
  color: #7c6751;
  display: grid;
  place-items: center;
  cursor: pointer;
}
.dock-btn:hover:not(:disabled) { background: #eee2d1; border-color: #baa68b; }
.dock-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.dock-btn.play {
  width: 44px;
  height: 44px;
  border-color: #9e4328;
  background: linear-gradient(180deg, #c96b46, #a74a2d);
  color: #fff7e9;
  box-shadow: 0 5px 12px -5px rgba(137, 57, 33, 0.8), inset 0 1px 0 rgba(255, 255, 255, 0.25);
}
.dock-btn.play:hover { transform: translateY(-1px); }
.dock-right {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 16px;
  min-width: 0;
  flex: 1;
}
.dock-signal {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 7px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: #9a846d;
}
.dock-onair {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border-left: 1px solid #d6c7b3;
  padding-left: 16px;
  font-size: 7px;
  font-weight: 600;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: #8f7b64;
}
.dock-onair.on { color: #a34e31; }
.dock-onair .dot { background: #a9977f; }
.dock-onair.on .dot { background: var(--rx-accent); }

/* —— Modals —— */
.edit-mask {
  position: fixed;
  inset: 0;
  z-index: 1900;
  display: grid;
  place-items: center;
  padding: 16px;
  background: rgba(44, 35, 26, 0.45);
  backdrop-filter: blur(4px);
}
.edit-sheet {
  width: min(450px, 100%);
  max-height: min(88vh, 640px);
  display: flex;
  flex-direction: column;
  border-radius: 28px;
  border: 1px solid #d5c5b0;
  background: var(--rx-cream);
  color: var(--rx-ink);
  box-shadow: 0 35px 80px -25px rgba(40, 29, 19, 0.6);
  overflow: hidden;
}
.edit-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 22px 22px 0;
}
.edit-head h3 {
  margin: 8px 0 0;
  font-family: var(--rx-serif);
  font-size: 25px;
  letter-spacing: 0.02em;
  font-weight: 500;
  color: #3a2f25;
}
.edit-lead {
  margin: 8px 0 0;
  font-size: 10px;
  line-height: 1.7;
  color: #8a745d;
}
.edit-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 18px 22px;
}
.edit-cover-block { display: flex; flex-direction: column; gap: 6px; }
.edit-cover-row { display: flex; gap: 12px; align-items: center; }
.edit-cover-actions {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
}
.edit-cover-actions .edit-input { width: 100%; }
.edit-label {
  display: block;
  font-size: 9px;
  font-weight: 500;
  letter-spacing: 0.06em;
  color: #735e48;
}
.edit-field { display: flex; flex-direction: column; gap: 6px; }
.edit-input {
  width: 100%;
  height: 40px;
  box-sizing: border-box;
  border-radius: 12px;
  border: 1px solid #d2c2ad;
  background: #fbf6ed;
  color: #44362a;
  padding: 0 12px;
  font-size: 12px;
  outline: none;
}
.edit-input:focus {
  border-color: #b39b7e;
  box-shadow: 0 0 0 2px rgba(201, 182, 153, 0.2);
}
.edit-foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 14px 22px 20px;
  border-top: 1px solid #e2d6c6;
}
.cover-picker {
  width: 64px;
  height: 64px;
  border-radius: 12px;
  border: 1px dashed #d2c2ad;
  background: #f3e9da;
  display: grid;
  place-items: center;
  cursor: pointer;
  overflow: hidden;
  flex-shrink: 0;
}
.cover-picker:hover { border-color: var(--rx-accent); }
.cover-preview { width: 100%; height: 100%; object-fit: cover; display: block; }
.cover-placeholder { font-size: 11px; color: #9b8570; }
.cover-clear {
  border: 0;
  background: transparent;
  color: #9b8570;
  font-size: 11px;
  cursor: pointer;
  padding: 0;
}
.cover-clear:hover { color: var(--rx-accent-deep); }
.form-error {
  margin: 0;
  color: #a94e31;
  font-size: 12px;
}

@keyframes blink-live {
  50% { opacity: 0.35; }
}
@keyframes blink-buf {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.4; }
}
@keyframes phys-spin {
  to { transform: rotate(360deg); }
}
@keyframes phys-buf-pulse {
  0%, 100% { filter: brightness(0.95); }
  50% { filter: brightness(1.12); }
}

/* —— Responsive —— */
@media (max-width: 1100px) {
  .receiver-grid,
  .home-lower,
  .mine-layout {
    grid-template-columns: 1fr;
  }
  .device-body { grid-template-columns: 1fr; }
  .speaker { min-height: 220px; }
  .speaker-frame,
  .speaker-mesh { min-height: 220px; }
  .dock-meta { display: none; }
}

@media (max-width: 768px) {
  .radio-page {
    padding-bottom: calc(var(--rx-dock-h) + var(--rx-mobile-nav) + env(safe-area-inset-bottom, 0px) + 16px);
  }
  .rx-dock {
    bottom: calc(var(--rx-mobile-nav) + env(safe-area-inset-bottom, 0px));
    padding-bottom: 8px;
  }
  .desktop-only { display: none !important; }
  .rx-header {
    padding: 12px 14px 6px;
    gap: 10px;
  }
  .pill-nav {
    order: 3;
    width: 100%;
    justify-content: stretch;
  }
  .pill { flex: 1; text-align: center; padding: 8px 8px; }
  .brand-cn { font-size: 16px; letter-spacing: 0.1em; }
  .rx-main { padding: 4px 14px 28px; }
  .hero { padding-top: 8px; }
  .hero-stats {
    width: 100%;
    border-left: 0;
    padding-left: 0;
    border-top: 1px solid #cbbba5;
    padding-top: 16px;
  }
  .preview-list { grid-template-columns: 1fr; }
  .phys-keys { grid-template-columns: repeat(4, 1fr); }
  .phys-key span { display: none; }
  .device-chassis { border-radius: 28px; padding: 8px; }
  .device-face { border-radius: 22px; padding: 14px; }
  .device-foot { display: none; }
  .info-panel { padding: 16px; border-radius: 22px; }
  .info-avatar { width: 64px; height: 64px; border-radius: 16px; }
  .dir-hero { padding: 22px 18px; border-radius: 24px; }
  .station-grid { grid-template-columns: 1fr; }
  .dock-inner { padding: 10px 12px; }
}

@media (min-width: 769px) {
  .rx-header,
  .rx-main { padding-left: 40px; padding-right: 40px; }
  .rx-dock { padding-left: 24px; padding-right: 24px; }
}
</style>
