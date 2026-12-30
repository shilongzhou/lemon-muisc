# 柠檬音乐 v1.2.18.13

## 本版重点
- **网盘挂载封面读取提速**：`readEmbeddedCover()` 改为「定长读文件头 + 格式直解优先」——FLAC 单次读取前 1MB、MP3 前 2MB，直接解析内嵌 PICTURE / ID3v2 封面；仅当直解失败时才回退到 music-metadata 全文件流式扫描。

## 原理
- 此前提取封面统一走 music-metadata 的流式全文件扫描。在 WebDAV / FUSE 网盘挂载上，这会产生大量小 `read()` 网络往返，导致封面加载缓慢（实测单个 52KB 封面约需 2 秒）。
- 而内嵌封面几乎都在文件头 1MB 内。改为一次 `readSync` 读头部后本地解析，纯解析耗时约 0.5ms，大幅减少网络往返次数。
- 封面缓存机制（内存 + 磁盘、7 天 TTL、singleflight、并发闸门）保持不变，命中时仍只读 CONFIG 盘，不碰音乐盘。

## 兼容 / 回退
- 返回结构 `{ buffer, mime }` 不变，调用方（`/api/tag/cover`、Subsonic、刮削）无需改动。
- 非常规布局（如封面在文件尾部的 m4a/wav/ape 等）仍由 music-metadata 兜底处理，功能不回退。

## 安装 / 更新
- x86：`lemon-music-1.2.18.13-x86.fpk`
- ARM：`lemon-music-1.2.18.13-arm.fpk`

请通过 **应用中心 → 手动安装** 上传对应架构的定制包。卸载可选择保留配置，不会删除音乐库文件。

仅供个人合法使用。
