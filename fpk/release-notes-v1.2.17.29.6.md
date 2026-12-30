# 柠檬音乐 v1.2.17.29.6

基于上游 **v1.2.17.29.3** 源码的飞牛 OS 定制版，聚焦网盘 / 慢挂载场景的曲库访问优化。

## 更新内容

### OpenList STRM 音乐库
- 支持把 OpenList 生成的 `.strm` 目录直接添加为音乐库，扫描只读取本地几十字节的 STRM 文本，不访问远端音频文件头，曲库打开与刷新近乎瞬时
- STRM 直链在入库时写入本地索引；播放走缓存直链的 HTTP(S) 流式代理，透传 `Range` / `Content-Range`、重定向与 MIME，支持拖动进度
- 标题与歌手从文件名解析（兼容 `歌名.mp3.strm` 与 `歌名.strm`）；同目录同名 `.lrc` 作为歌词，`cover.jpg` / `folder.jpg` / 同名图片作为封面
- 相对路径 STRM 可用 `LEMON_STRM_BASE_URL` 指向 OpenList 服务地址；诊断接口：`GET /api/library/strm/status`、`POST /api/library/strm/probe`

### 网盘 / 慢挂载 I/O
- 目录遍历、文件头探测、元数据扫描迁入独立 I/O worker，页面与播放不再被慢盘阻塞
- 后台扫描检测到单次耗时过长时自动拉长检测间隔，避免反复触发网盘挂载
- 新增 `LEMON_IO_WORKER*` / `LEMON_SLOW_MOUNT*` 可调参数，详见 `.env.example`

### 稳定性
- STRM 元数据与慢挂载适配均不依赖 Docker；继续使用飞牛应用中心的 Node.js v22
- 标签写入对远端 STRM 明确拒绝，本地情绪分析跳过 STRM，避免误写远端文件

## 安装 / 更新

- x86：`lemon-music-1.2.17.29.6-x86.fpk`
- ARM：`lemon-music-1.2.17.29.6-arm.fpk`

飞牛 OS 应用中心 → 手动安装对应架构 FPK。依赖应用中心 **Node.js v22**；卸载可选择保留应用配置，不会删除音乐库文件。

## 免责声明

仅供个人合法使用，请遵守当地法律与平台条款。本版本为定制构建，非上游 jia070310/lemon-muisc 官方发布。
