# 柠檬音乐 飞牛 OS 定制版 · 功能与修改全记录

**定制版本**：`v1.2.17.29.9`（版本号沿用 `.9`）
**基线版本**：上游 `v1.2.17.29.3`
**适用平台**：飞牛 OS x86 / ARM（FPK），依赖飞牛应用中心 Node.js v22
**性质**：个人定制构建，非上游官方发布。上游项目 [jia070310/lemon-muisc](https://github.com/jia070310/lemon-muisc)。

本文档完整记录从上游基线到定制版 `.9` 的**全部新增功能与修改功能**，以及对应的配置项、验证结论和改动文件。

---

## 一、背景：要解决的核心问题

音乐库目录挂在网盘 / WebDAV / FUSE / 远程 NAS 挂载上时，文件操作（列目录 `readdir`、取属性 `stat`、读标签）单次可能耗时数秒甚至数十秒。上游实现在 Node.js 主线程做这些同步操作，导致：

- 打开音乐库、同步本地、刷新页面时整个 Web 页面与 WebSocket 长时间无响应；
- 全库扫描在慢挂载上耗时几十分钟，且超时后回退主线程重复扫描，耗时翻倍；
- 播放、封面、转码链路被单次慢 `stat` 卡住。

定制版围绕「**不让慢盘阻塞主线程**」和「**不做重复 I/O**」两条主线重写了扫描、缓存与元数据读取链路，并新增了按歌手拼音首字母归类新下载文件的能力。

---

## 二、新增功能

### 2.1 独立 I/O 工作线程（慢挂载不卡死）

- 音乐库扫描、目录列举、路径探测、标签读取中的重 I/O 统一迁入独立工作线程（`ioWorker.js` / `ioBridge.js`）与异步文件 API，主线程不再被慢盘阻塞。
- 单个任务超过 `LEMON_IO_WORKER_TIMEOUT_MS` 会自动终止并重建工作线程，同时保留主线程回退路径，避免一次超时拖垮整个服务。
- 可用 `LEMON_IO_WORKER=0` 强制关闭工作线程（一般不建议）。

### 2.2 串行目录枚举（去并发化）

- 目录枚举采用上游的串行 `readdir` + 每 32 个目录让出一次事件循环的实现。
- **实测结论**：并发枚举会在 WebDAV / FUSE 挂载上同时打满同一后端，顶层 `ls` 都要数秒，反而使全部列举变慢甚至超时；因此不采用并发方案。该取舍写入 `.env.example` 注释以防后续误改。

### 2.3 慢挂载自适应后台监测

- 后台扫描单次检测耗时超过阈值（`LEMON_SLOW_MOUNT_THRESHOLD_MS`）时自动拉长检测间隔（`LEMON_SLOW_MOUNT_INTERVAL_MS`），盘速恢复后自动回到正常间隔，减少反复遍历慢盘。

### 2.4 同步缓存（打开页面不扫盘）

- 一次全量比对成功后，在 TTL（默认 30 分钟）内「同步本地 / 打开音乐库」直接复用 `library_index`，不再逐文件 walk / stat 慢盘，页面秒开。
- 新增文件仍由后台监测（指纹比对）发现；点「刷新库」强制真比对。
- `LEMON_SYNC_CACHE_TTL_MS=0` 可禁用缓存，每次都真比对。
- 实现分布于 `libraryIndexState.js`、`libraryCache.js`、`libraryScanJob.js`、`libraryAutoWatch.js`。

### 2.5 FLAC 文件头快速标签读取

- 曲库扫描的 FLAC 标签读取改为只读文件头（前 64KB）：从 `STREAMINFO` 计算时长、从 `VORBIS_COMMENT` 读取标题 / 歌手 / 专辑、识别内嵌封面，不再用 `music-metadata` 顺序读完整文件。
- 慢挂载上单首标签读取实测从 **20+ 秒降到 0.7–1.2 秒**。
- 仅影响曲库扫描的 lite 模式，写标签 / 手动读取完整元数据仍走完整解析；`LEMON_FAST_META=0` 可关闭回退。
- 关键修正：`STREAMINFO` 总采样数高位取 `d[13] & 0x0f`（曾误用 `d[12] & 0x0f` 导致时长计算错误），已修复。

### 2.6 目录 mtime 增量扫描快照

- 首次全量扫描后把「目录路径 → mtime + 文件清单」保存为快照（`dirMtimeCache.js`）。
- 后续扫描只 `stat` 已知目录比对 mtime，未变化的子树跳过 `readdir`，慢挂载全库扫描由十几分钟降到秒级。
- I/O 实测：只读剖析中 `readdir` 占 99.6%（83.1 秒），`stat` 仅 0.4%（0.3 秒），是该方案的直接依据。
- 与同步缓存互补：同步缓存让「打开页面」不扫盘，目录快照让「真扫描」也不重复遍历未变目录。
- `LEMON_DIR_MTIME_CACHE=0` 可关闭；`LEMON_DIR_SNAPSHOT_TTL_MS` 控制快照强制重建周期（默认 6 小时）。

### 2.7 扫描超时放宽

- `LEMON_SCAN_DIRS_TIMEOUT_MS` 默认由 30 分钟放宽到 **2 小时**（`7200000` ms），避免慢盘全库遍历（曾实测约 40 分钟）超过通用超时后回退主线程再跑一遍、造成双倍耗时。

### 2.8 拼音归类下载分组（新）

- 在「设置 → 试听下载 → 下载分组」下拉菜单新增「拼音归类」选项。
- 规则：**按歌手名的拼音首字母（大写）** 归类，路径为 `首字母 / 歌手 / 专辑 / 歌曲`：
  - `Z/周杰伦/七里香/`、`C/陈奕迅/专辑/`
  - 多位歌手 → `Q/群星/`；无歌手 → `other/专辑/`
  - 专辑名为空或「未知专辑」时不建专辑层
- 英文歌手取字母（`B/Beyond`），数字 / 符号开头归 `other`；中文取拼音首字母，边界字按 `zh-CN` 拼音序实测取每字母的最小排序字，避免同音字误分（曾发现「七里香」因边界字选错归到 `P`，已修复为 `Q`）。
- 零第三方依赖：优先 `Intl.Collator('zh-CN')` 拼音排序 + 边界字比较，裁剪版 ICU 自动退到内置常用字表（含常见歌手姓氏兜底）；两条路径均有实测回归测试（145 个歌手名覆盖 A–Z / other）。
- **只影响新下载**，已有文件不移动。
- 仍沿用既有规则：保留歌单文件夹前缀、防止目录套娃、老的「不分组 / 按歌手 / 按专辑 / 按歌手-专辑」方式不受影响。

---

## 三、修改功能

### 3.1 播放与路径链路异步化

- 播放主链路 `play/local`、封面 / 转码流的 `stat` 改为异步探测（`play.js`、`paths.js`、`filePaths.js`），避免慢挂载上单次请求卡住服务。
- 写标签 / 曲库相关路由（`tag.js`、`library.js`）改为复用新的异步元数据与路径工具。

### 3.2 曲库扫描管线重构

- `audioScan.js`、`ioWorker.js`、`libraryCache.js`、`libraryScanJob.js`、`libraryAutoWatch.js` 串联为「工作线程枚举 → 快速标签 → 增量快照 → 同步缓存」的完整链路。
- `scan-start` 保持非阻塞秒回，实际扫描后台进行，避免 HTTP 请求超时。

### 3.3 移除 OpenList STRM 功能

- 撤销此前添加的整套 STRM 功能：删除 `server/utils/strm.js` 及相关路由 / 工具代码与测试，`library_index` 不再依赖 STRM 字段，播放链路移除 STRM 代理逻辑。最终包与运行版本均无 STRM 残留。

### 3.4 文档与版本同步

- `package.json` / `package-lock.json` 版本统一为 `1.2.17.29.9`。
- `README.md`、`docs/RELEASE-NOTES.md`、`docs/github-release.md` 与本文档同步到 `.9` 最终状态。

---

## 四、配置项总览

全部配置项见 `.env.example`，汇总如下（均为可选，默认值已针对慢挂载调优）：

| 环境变量 | 默认值 | 作用 |
|---|---|---|
| `LEMON_IO_WORKER` | `1` | 重 I/O 工作线程开关，`0` 关闭 |
| `LEMON_IO_WORKER_TIMEOUT_MS` | `300000` | 单任务超时（ms），超时终止并重建线程 |
| `LEMON_SCAN_DIRS_TIMEOUT_MS` | `7200000` | 目录枚举专用超时（ms），默认 2 小时 |
| `LEMON_SLOW_MOUNT_THRESHOLD_MS` | `5000` | 慢挂载判定阈值（ms） |
| `LEMON_SLOW_MOUNT_INTERVAL_MS` | `900000` | 慢挂载时的后台检测间隔（ms） |
| `LEMON_SYNC_CACHE_TTL_MS` | `1800000` | 同步缓存有效期（ms），`0` 禁用 |
| `LEMON_FAST_META` | `1` | FLAC 头快速标签，`0` 回退完整解析 |
| `LEMON_DIR_MTIME_CACHE` | `1` | 目录 mtime 增量快照，`0` 关闭 |
| `LEMON_DIR_SNAPSHOT_TTL_MS` | `21600000` | 快照强制重建周期（ms），默认 6 小时 |

---

## 五、验证结论

- **单元测试**：本地完整套件（新增后）89 项 87 通过，2 项为上游既有的无关失败（`buildPodcastExportPayload`、`server page caps`）；拼音相关 10/10 通过。
- **前端构建**：`npm run build` 通过，设置页可正常加载「拼音归类」选项。
- **飞牛 OS20（ARM，192.168.0.20）**：快速标签与快照机制验证通过，网盘曲目从 0 增至 54，服务无卡死。
- **飞牛OS107（x86，192.168.0.107）**：快速标签单首约 1.2 秒；快照命中时扫描 0.5 秒、`scanned=0`；拼音归类落盘路径与预期完全一致（`Z/周杰伦/七里香`、`C/陈奕迅/富士山下`、`Q/群星`、`other/专辑`），服务 HTTP 200，无 STRM 残留。
- **歌手首字母核对**：135 位常见歌手 + OS107 实际曲库 16 位歌手逐项核对，ICU 主路径全部正确；裁剪版 ICU 兜底字表已补齐 40+ 常见姓氏首字。

---

## 六、改动文件清单

从上游基线到定制 `.9` 共 28 个文件变更（不含 node_modules / dist / 数据库 / 运行时快照）：

- **新增**：`server/utils/pinyinInitial.js`、`server/utils/pinyinInitial.test.js`、`server/utils/dirMtimeCache.js`、`server/utils/dirMtimeCache.test.js`、`server/meta.fasthead.test.js`、`server/utils/ioBridge.test.js`、`server/utils/syncCache.test.js`
- **核心逻辑**：`server/meta.js`、`server/utils/audioScan.js`、`server/utils/ioWorker.js`、`server/utils/ioBridge.js`、`server/utils/libraryCache.js`、`server/utils/libraryScanJob.js`、`server/utils/libraryIndexState.js`、`server/utils/libraryAutoWatch.js`、`server/utils/filePaths.js`、`server/utils/downloadPath.js`
- **路由**：`server/routes/library.js`、`server/routes/paths.js`、`server/routes/play.js`、`server/routes/tag.js`
- **前端**：`src/views/Settings.vue`
- **配置 / 文档**：`.env.example`、`package.json`、`package-lock.json`、`README.md`、`docs/RELEASE-NOTES.md`、`docs/github-release.md`、本文档

完整差异可由累积补丁 `lemon_music_v1.2.17.29.9_串行扫描修复_完整补丁.patch` 复现。

---

## 七、安装 / 更新

- x86：`lemon-music-1.2.17.29.9-x86.fpk`
- ARM：`lemon-music-1.2.17.29.9-arm.fpk`

在飞牛应用中心选择「手动安装」上传对应架构的 FPK。卸载可选择保留配置，不会删除音乐库文件。

仅供个人合法使用。
