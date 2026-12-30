# 柠檬音乐 飞牛 OS 定制版 · 功能与修改全记录

**定制版本**：`v1.2.18.16`（当前基线）
**基线版本**：上游 `v1.2.18`（D1 之后持续定制迭代至 `1.2.18.16`）
**适用平台**：飞牛 OS x86 / ARM（FPK），依赖飞牛应用中心 Node.js v22
**性质**：个人定制构建，非上游官方发布。上游项目 [jia070310/lemon-muisc](https://github.com/jia070310/lemon-muisc)。

本文档记录从上游 `v1.2.18` 起的**全部新增功能与修改功能**，以及从 `.3` 基线一路沉淀下来的慢挂载优化、配置项、验证结论和改动文件。

> **版本说明**：`package.json` / `package-lock.json` / `fpk/manifest` 版本号统一为纯数字点分 `1.2.18.16`（飞牛安装器按版本比较，每次打包末位递增）；飞牛应用中心显示名为纯「柠檬音乐」，`appname = lemon-music` 保持不变。D1 时期的括号后缀与 `1.2.18-d1` 已废弃。
>
> **D1 之后的演进**：移除网络电台 / 播客 / 情绪地图模块；打开卡顿根治（强 ETag/304、前端缓存与 O(1) 身份索引、about 缓存）；音源探测时间衰减；文件管理 DB 优先提速与定时同步排除空壳路径；歌单严格查重（同歌名+同歌手、版本敏感）与网络歌单增量同步；站内 LOGO 本地内联 data URI 与打包脚本二进制/CRLF 双检。详见 [docs/RELEASE-NOTES.md](RELEASE-NOTES.md)。

---

## 一、本次同步的 upstream v1.2.18 内容

定制版已重新基于上游 `v1.2.18`，因此包含该版的全部 upstream 功能：

- **开发者签名 FPK**：上游 CI 使用 fnpack 1.3.3 与开发者证书签名，开发者名称统一为 `jia07`；应用包名登记后支持应用内静默升级。
- **公共目录本地索引**：服务端静默缓存 Radio Browser 元数据到 SQLite，Web / Subsonic 搜索与热门目录优先读本地索引，降低外网超时；搜索结果回写索引，页面显示缓存数量与本页本地 / 外网来源条数。
- **ALAC / 杜比 Atmos M4A 可播**：补全 `moov` 探测与转码并发保护，浏览器无法直出的格式自动转码。
- **升级修复**：修正已有向导参数时误判升级失败的问题；`LEMON_ALLOW_INAPP_UPDATE=0` 可关闭静默升级。
- 版本号改为纯 `x.y.z`（承接原 `1.2.17.29.4` / `1.2.17-294`）。

---

## 二、从 .3 基线沉淀下来的定制功能

### 2.1 独立 I/O 工作线程（慢挂载不卡死）

- 音乐库扫描、目录列举、路径探测、标签读取中的重 I/O 统一迁入独立工作线程（`ioWorker.js` / `ioBridge.js`）与异步文件 API，主线程不再被慢盘阻塞。
- 单个任务超过 `LEMON_IO_WORKER_TIMEOUT_MS` 会自动终止并重建工作线程，同时保留主线程回退路径。
- `LEMON_IO_WORKER=0` 可强制关闭工作线程（一般不建议）。

### 2.2 串行目录枚举（去并发化）

- 采用上游的串行 `readdir` + 每 32 个目录让出一次事件循环的实现。
- **实测结论**：并发枚举会在 WebDAV / FUSE 挂载上打满同一后端，反而使全部列举变慢甚至超时；该取舍已写入 `.env.example` 注释以防误改。

### 2.3 慢挂载自适应后台监测

- 单次检测耗时超过 `LEMON_SLOW_MOUNT_THRESHOLD_MS` 时自动拉长检测间隔（`LEMON_SLOW_MOUNT_INTERVAL_MS`），盘速恢复后自动回到正常间隔。

### 2.4 同步缓存（打开页面不扫盘）

- 一次全量比对成功后，TTL（默认 30 分钟）内「同步本地 / 打开音乐库」直接复用 `library_index`，不再逐文件 walk / stat 慢盘。
- 新增文件仍由后台监测发现；点「刷新库」强制真比对；`LEMON_SYNC_CACHE_TTL_MS=0` 可禁用。

### 2.5 FLAC 文件头快速标签读取

- 曲库扫描改为只读文件头（前 64KB）：从 `STREAMINFO` 计算时长、从 `VORBIS_COMMENT` 读取标题 / 歌手 / 专辑、识别内嵌封面。
- 慢挂载上单首标签读取实测从 **20+ 秒降到 0.7–1.2 秒**。
- 仅影响曲库扫描 lite 模式，写标签 / 完整元数据仍走完整解析；`LEMON_FAST_META=0` 可关闭回退。
- 修正 `STREAMINFO` 总采样数高位取 `d[13] & 0x0f`（曾误用 `d[12] & 0x0f`）。

### 2.6 目录 mtime 增量扫描快照

- 首次全量扫描后把「目录路径 → mtime + 文件清单」保存为快照（`dirMtimeCache.js`）。
- 后续扫描只 `stat` 已知目录比对 mtime，未变化的子树跳过 `readdir`。
- I/O 实测：`readdir` 占 99.6%（83.1 秒），`stat` 仅 0.4%（0.3 秒），是该方案的直接依据。
- `LEMON_DIR_MTIME_CACHE=0` 可关闭；`LEMON_DIR_SNAPSHOT_TTL_MS` 默认 6 小时。

### 2.7 扫描超时放宽

- `LEMON_SCAN_DIRS_TIMEOUT_MS` 默认由 30 分钟放宽到 **2 小时**（`7200000` ms），避免慢盘全库遍历超过通用超时后回退主线程重复扫描。

### 2.8 拼音归类下载分组

- 入口：设置 → 试听下载 → 下载分组 → 新增「拼音归类」。
- 规则：**按歌手名的拼音首字母（大写）** 归类，路径为 `首字母 / 歌手 / 专辑 / 歌曲`：
  - `Z/周杰伦/七里香/`、`C/陈奕迅/专辑/`
  - 多位歌手 → `Q/群星/`；无歌手 → `other/专辑/`
  - 专辑为空或「未知专辑」时不建专辑层
- 英文歌手取字母（`B/Beyond`），数字 / 符号开头归 `other`；中文取拼音首字母，边界字按 `zh-CN` 拼音序实测取每字母最小排序字（「七里香」已修正为 `Q`）。
- 零第三方依赖：优先 `Intl.Collator('zh-CN')` + 边界字，裁剪版 ICU 自动退到内置常用字表；145 个歌手名的 A–Z / other 回归测试。
- **只影响新下载**，已有文件不移动。保留歌单文件夹前缀、防止目录套娃；原四种分组方式不受影响。

---

## 三、修改功能

### 3.1 播放与路径链路异步化（与上游 ALAC 转码改动共存）

- `play/local`、封面 / 转码流的 `stat` 改为异步探测（`play.js`、`paths.js`、`filePaths.js`），避免慢挂载上单次请求卡住服务。
- 本次同步中，定制的异步探测与上游 `v1.2.18` 的 ALAC / Atmos 自动转码改动已完成三方合并，两套改动均保留。

### 3.2 曲库扫描管线重构

- `audioScan.js`、`ioWorker.js`、`libraryCache.js`、`libraryScanJob.js`、`libraryAutoWatch.js` 串联为「工作线程枚举 → 快速标签 → 增量快照 → 同步缓存」链路。
- `scan-start` 非阻塞秒回，实际扫描后台进行。

### 3.3 移除 OpenList STRM 功能

- 删除 `server/utils/strm.js` 及相关路由 / 工具代码与测试；`library_index` 不再依赖 STRM 字段，播放链路无 STRM 代理逻辑。

### 3.4 应用内自动更新默认关闭（D1 定制）

- 上游签名版默认开启静默升级；定制包若被上游签名包自动覆盖会丢失定制功能。
- D1 将 `isInAppUpdateAllowed()` 默认值改为 `false`，仅当显式设置 `LEMON_ALLOW_INAPP_UPDATE=1` 时开启。已在本机 / 测试机验证返回 `false`。

### 3.5 文档与版本同步

- `package.json` / `package-lock.json` 版本为 `1.2.18-d1`。
- `fpk/manifest` 版本保持 `1.2.18`，显示名改为「柠檬音乐 (同步上游最新版-D1)」。
- `README.md`、`docs/RELEASE-NOTES.md`、`docs/github-release.md` 与本文档同步到 D1。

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
| `LEMON_ALLOW_INAPP_UPDATE` | `0`（定制版） | 应用内静默升级，`1` 开启 |

---

## 五、验证结论（D1）

- **单元测试**：本地完整套件 89 项 87 通过，2 项为上游既有的无关失败（`buildPodcastExportPayload`、`server page caps`）；拼音 10/10、慢挂载相关 8/8 通过。
- **前端构建**：`npm run build` 通过，设置页含「拼音归类」选项。
- **飞牛 OS20（ARM，192.168.0.20）**：D1 已同步并重启，HTTP 200；`package.json` 版本 `1.2.18-d1`；拼音 10/10、快速标签 / 快照 7/7 通过。
- **飞牛OS107（x86，192.168.0.107）**：D1 已同步并重启，HTTP 200；拼音 10/10、慢挂载相关 8/8 通过；应用内更新默认返回 `false`；上游 `radioBrowserIndex.js` / `radioBrowserWarm.js` / `audioFormat.js` 均存在；落盘路径 `Z/周杰伦/七里香`、`C/陈奕迅/富士山下`、`Q/群星`、`other/起步专辑`。
- **歌手首字母核对**：135 位常见歌手 + OS107 实际曲库 16 位歌手逐项核对，ICU 主路径全部正确；裁剪版 ICU 兜底字表已补齐 40+ 常见姓氏首字。

---

## 六、改动文件清单

从上游 `v1.2.18` 到定制 D1 的差异可由累积补丁 `lemon_music_v1.2.18-D1_同步上游最新版_完整补丁.patch` 复现（不含 node_modules / dist / 数据库 / 运行时快照 / 二进制图片）。主要改动：

- **新增（定制）**：`server/utils/pinyinInitial.js`、`server/utils/pinyinInitial.test.js`、`server/utils/dirMtimeCache.js`、`server/utils/dirMtimeCache.test.js`、`server/meta.fasthead.test.js`、`server/utils/ioBridge.test.js`、`server/utils/syncCache.test.js`
- **核心逻辑**：`server/meta.js`、`server/utils/audioScan.js`、`server/utils/ioWorker.js`、`server/utils/ioBridge.js`、`server/utils/libraryCache.js`、`server/utils/libraryScanJob.js`、`server/utils/libraryIndexState.js`、`server/utils/libraryAutoWatch.js`、`server/utils/filePaths.js`、`server/utils/downloadPath.js`、`server/utils/fnosUpdater.js`
- **路由**：`server/routes/library.js`、`server/routes/paths.js`、`server/routes/play.js`、`server/routes/tag.js`
- **前端**：`src/views/Settings.vue`
- **配置 / 文档**：`.env.example`、`package.json`、`package-lock.json`、`fpk/manifest`、`README.md`、`docs/RELEASE-NOTES.md`、`docs/github-release.md`、本文档

---

## 七、安装 / 更新

- x86：`lemon-music-1.2.18-x86.fpk`（清单版本 1.2.18，显示名含 D1）
- ARM：`lemon-music-1.2.18-arm.fpk`

在飞牛应用中心选择「手动安装」上传对应架构的 FPK。卸载可选择保留配置，不会删除音乐库文件。

仅供个人合法使用。
