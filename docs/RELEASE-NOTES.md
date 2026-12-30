# 柠檬音乐 v1.2.18.16

当前定制基线。`package.json` / `package-lock.json` / `fpk/manifest` 版本均为 `1.2.18.16`（纯数字点分），飞牛应用中心显示名为纯 **柠檬音乐**，`appname = lemon-music` 保持不变。

## 主要变更（相对 v1.2.18-D1）
- **歌单严格查重**：同歌名 + 同歌手才判重；Live / 现场 / Remix / DJ / 伴奏等版本视为不同歌曲；不同歌手翻唱同名歌不再误判。
- **网络歌单增量同步**：只追加本地歌单缺失曲目，已存在曲目同步网络元数据（歌名/歌手/专辑/ID/封面），不覆盖本地标题与文件路径。
- **打开卡顿根治**：`?all=1` 强 ETag/304、前端全量曲库缓存与请求去重、`createTrackMatchIndex()` O(1) 身份索引、批量同步期间抑制逐次 `user-data` 回写、`/api/about` 版本检查缓存。
- **音源探测时间衰减**：近期失败现算、成功打断、超 24h 陈旧失败不计，格子降级 `unknown`。
- **文件管理提速**：列表优先读 `library_index`，库内文件零 `stat`；定时同步排除 `quark/音乐/music/` 空壳路径。
- **LOGO 与打包**：站内 LOGO 改本地内联 data URI；`build_lemon_fpk.py` 增加二进制保护与 CRLF 前后双检（`--check-crlf` 可复检历史包）。
- **功能精简**：移除网络电台 / 播客 / 情绪地图模块及相关路由与页面。

## 产物
- ARM：`lemon-music-1.2.18.16-arm.fpk`（sha256 `fd7984716bb0fd0544fe33032d25f907e2a24294762ce091503c4337d8877565`）
- x86：`lemon-music-1.2.18.16-x86.fpk`（sha256 `eef9e63a2c190ab5a03336191c20e40dac469159b58bc05d9431efa969c2f6a1`）

---

# 柠檬音乐 v1.2.18-D1（同步上游最新版-D1）

相对上游 **v1.2.18** 的飞牛 OS 定制更新；已包含 v1.2.18 的签名 FPK、Radio Browser 本地索引、ALAC / Atmos 自动转码与升级修复。

## 定制变更
- 应用内自动更新默认关闭（`isInAppUpdateAllowed()` 默认 `false`），避免定制包被上游签名包覆盖；设置 `LEMON_ALLOW_INAPP_UPDATE=1` 可开启。
- `package.json` / `package-lock.json` 版本为 `1.2.18-d1`；FPK 清单版本保持纯 `1.2.18`，显示名标注「同步上游最新版-D1」。

## 修复
- **网盘挂载访问慢导致整个应用卡死**：音乐库扫描、目录列举、路径探测、标签读取中的同步文件操作会阻塞 Node.js 主线程；WebDAV / FUSE / 远程 NAS 挂载下单次操作可能耗时数秒，导致 Web 页面与 WebSocket 无响应。现在这些重 I/O 统一改走独立工作线程与异步文件 API，主线程不再被慢盘拖住；单个任务超时会自动终止并重建工作线程，并保留主线程回退路径。
- **FLAC 标签读取极慢**：曲库扫描改为只读文件头解析 STREAMINFO 与 VORBIS 注释，慢挂载上单首标签从 20+ 秒降到约 0.7–1.2 秒；`LEMON_FAST_META=0` 可关闭回退。
- **全库重复遍历慢盘**：新增目录 mtime 快照，未变化的目录直接复用文件清单、零次 `readdir`；`LEMON_DIR_MTIME_CACHE=0` 可关闭，`LEMON_DIR_SNAPSHOT_TTL_MS` 默认 6 小时。
- 目录枚举恢复串行 `readdir` + 每 32 目录让出；并发枚举会打满 WebDAV/FUSE 挂载，已确认不可取。
- `LEMON_SCAN_DIRS_TIMEOUT_MS` 默认放宽到 2 小时，避免慢盘全库扫描超过通用超时后回退主线程重复扫一遍。
- 后台监测加入慢挂载自适应：单次检测耗时超阈值时自动拉长检测间隔，盘速恢复后自动回到正常间隔。
- 播放主链路（`play/local`、封面/转码流的 `stat`）改为异步探测，避免慢挂载上单次请求卡住服务。
- 移除此前添加的 OpenList STRM 功能及相关路由/工具代码。
- 新增「下载分组 → 拼音归类」：按歌手名的拼音首字母（大写）建 `A`-`Z` / `other` 目录，并在其下按「歌手 / 专辑」分两级，如 `Z/周杰伦/七里香`、`C/陈奕迅/专辑`；多歌手进 `Q/群星`，无歌手进 `other/专辑`。只影响新下载，不移动已有文件。

## 配置
- 新增环境变量 `LEMON_IO_WORKER`、`LEMON_IO_WORKER_TIMEOUT_MS`、`LEMON_SLOW_MOUNT_THRESHOLD_MS`、`LEMON_SLOW_MOUNT_INTERVAL_MS`、`LEMON_SYNC_CACHE_TTL_MS`、`LEMON_FAST_META`、`LEMON_DIR_MTIME_CACHE`、`LEMON_DIR_SNAPSHOT_TTL_MS`、`LEMON_SCAN_DIRS_TIMEOUT_MS`，详见 `.env.example`；另有 `LEMON_ALLOW_INAPP_UPDATE`（定制版默认 `0`）。

# 柠檬音乐 v1.2.17.29.3

相对 **v1.2.17.29.1** 的功能与体验更新。

## 更新内容

### 音乐库 / Web
- 收藏艺人卡片、最近 / 最多播放入口与曲库展示打磨
- 页面切换卡顿优化：路由 CSS 就绪再展示、曲库 hydrate 延后
- 搜索历史记录；头像缓存与 `ETag` 刷新更稳

### 电台
- 公共目录取消收藏需确认；搜索历史
- 网页全屏 + 屏幕全屏：紧凑顶栏、图标筛选、保留 Tab 与底栏布局
- Subsonic `getCoverArt` 支持 `rb-` / `ir-` 电台封面（见 [docs/radio.md](https://github.com/jia070310/lemon-muisc/blob/main/docs/radio.md)、[docs/subsonic.md](https://github.com/jia070310/lemon-muisc/blob/main/docs/subsonic.md)）

### 下载 / 格式
- m4a / Atmos 等按容器正确识别，避免误当无损 FLAC

### Subsonic / OpenSubsonic
- 最多播放、最近播放等歌曲级列表与封面能力完善
- 电台封面客户端对接说明写入文档

### 文档
- README 介绍全平台 [箭头音乐（Amcfy）](https://www.amcfy.com/)：经 Subsonic 接入柠檬（iOS / Android / TV / 车机 / Windows / macOS / 鸿蒙 / Linux）

## 安装 / 更新

- x86：`lemon-music-1.2.17.29.3-x86.fpk`
- ARM：`lemon-music-1.2.17.29.3-arm.fpk`
