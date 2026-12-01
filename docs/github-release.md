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
