# 柠檬音乐 v1.2.17.29.4

相对 **v1.2.17.29.3** 的小版本更新。

## 更新内容

### 关于 / 社区
- 关于页展示 **1 群 / 2 群**（群号复制、加群链接、各自二维码）
- 从 README 解析双群信息；二维码按群号分别缓存

### Subsonic / 电台
- `updateInternetRadioStation` / `createInternetRadioStation` 支持封面图 URL（柠檬扩展：`favicon` / `faviconUrl` / `cover` / `coverUrl` / `imageUrl`）
- 文档补充箭头等客户端「编辑电台自定义封面」说明（非单独媒体接口，展示仍走 `getCoverArt`）

### 日活
- 客户端心跳默认间隔改为 **30 分钟**（可用 `LEMON_DAU_HEARTBEAT_MS` 调整）

## 安装 / 更新

- x86：`lemon-music-1.2.17.29.4-x86.fpk`
- ARM：`lemon-music-1.2.17.29.4-arm.fpk`
