# Subsonic / OpenSubsonic 接入说明

柠檬音乐提供 Subsonic 兼容接口，第三方播放器可浏览与播放**本机音乐库**（不含在线音源插件曲库）。

## 连接信息

| 项 | 值 |
| --- | --- |
| 服务根地址 | `http://<主机>:7983`（HTTPS 时用 `https://`） |
| REST 路径 | `/rest`（完整如 `http://<主机>:7983/rest`） |
| 用户名 | 柠檬登录用户名 |
| 密码 | 柠檬登录密码，或账号页设置的「连接密码」 |
| API Key | 设置 → 账号管理 → Subsonic 协议（OpenSubsonic） |

Web 端：**设置 → 账号管理 → Subsonic 协议** 可复制地址与 API Key。

## 鉴权

1. **明文 / enc 密码**（`u` + `p`）：可用登录密码，或已设置的连接密码。
2. **Token**（`u` + `t` + `s`）：`t = md5(连接密码 + salt)`。因登录密码为 scrypt 存储，**Token 鉴权必须先设置连接密码**。
3. **API Key**（`apiKey`）：OpenSubsonic 客户端可只填 API Key。

建议生产环境走 HTTPS；明文密码仅适合内网或测试。

## 已实现接口（MVP）

- 系统：`ping`、`getLicense`、`getOpenSubsonicExtensions`、`tokenInfo`、`getUser`
- 浏览：`getMusicFolders`、`getIndexes`、`getArtists`、`getArtist`、`getAlbum`、`getSong`、`getAlbumList` / `getAlbumList2`、`getMusicDirectory`
- 检索：`search2` / `search3`（空 query / `*` 返回全库，供「全部歌曲」）、`getRandomSongs`
- 媒体：`stream`、`download`、`getCoverArt`
- 歌词：`getLyrics`、`getLyricsBySongId`（读文件内嵌标签 + 同名 `.lrc`；流媒体不会改原文件）
- 歌单：`getPlaylists`、`getPlaylist`、`createPlaylist`、`updatePlaylist`、`deletePlaylist`
- 收藏：`star`、`unstar`、`getStarred` / `getStarred2`
- 播放记录：`scrobble`（写入最近播放 / 播放统计）

占位：`getAlbumInfo`、`getArtistInfo`、`getGenres`、`getScanStatus`（返回空或未扫描）。

## 快速自测

```bash
# 将 USER/PASS 换成你的账号；f=json 便于查看
curl -s "http://127.0.0.1:7983/rest/ping.view?u=USER&p=PASS&v=1.16.1&c=curl&f=json"

curl -s "http://127.0.0.1:7983/rest/getMusicFolders.view?u=USER&p=PASS&v=1.16.1&c=curl&f=json"

curl -s "http://127.0.0.1:7983/rest/getAlbumList2.view?u=USER&p=PASS&v=1.16.1&c=curl&f=json&type=newest&size=5"
```

## 说明与限制

- 仅映射本地 SQLite 音乐库索引与用户歌单/收藏。
- APE / DSD 等需转码的格式：当前 `stream` 直出原文件，部分客户端可能无法播放。
- 与原生 `/api`、`/api/v1` 并存，互不影响。
