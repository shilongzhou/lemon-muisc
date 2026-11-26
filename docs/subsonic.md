# Subsonic / OpenSubsonic 接入说明

柠檬音乐提供 Subsonic 兼容接口，第三方播放器可浏览与播放**本机音乐库**（不含在线音源插件曲库）。

## 连接信息

| 项 | 值 |
| --- | --- |
| 服务根地址 | `http://<主机>:7983`（HTTPS 时用 `https://`） |
| REST 路径 | `/rest`（完整如 `http://<主机>:7983/rest`） |
| 用户名 | 柠檬登录用户名 |
| 密码 | 柠檬登录密码，或账号页设置的「连接密码」 |
| API Key | 设置 → 账号管理 → Subsonic 连接（OpenSubsonic） |

**怎么填：** 多数客户端（Symfonium、Amperfy、Ultrasonic、Flacbox 等）服务器栏只需填**服务根地址**，App 会自动请求 `/rest`，**不必**在路径里手写 `/rest`。仅当客户端明确要求「REST / API Base URL」时，再填带 `/rest` 的完整地址。

Web 端：**设置 → 账号管理 → Subsonic 连接** 可复制地址与 API Key。

## 鉴权（三种方式）

柠檬同时支持 Subsonic 经典鉴权与 OpenSubsonic API Key。客户端一般在「服务器类型 / 鉴权方式」里二选一或三选一；**不要混用**（例如填了 `apiKey` 就不要再带 `u`/`p`/`t`/`s`）。

| 方式 | 请求参数 | 客户端里通常怎么填 | 何时用 |
|------|----------|--------------------|--------|
| **1. 密码（明文 / enc）** | `u` + `p`（可选 `p=enc:` + 十六进制） | 用户名 + 密码；API 类型选 Legacy / Password | 最常见、最好排查 |
| **2. Token（t/s）** | `u` + `t` + `s` | 用户名 + 密码，但客户端内部会算 Token；API 类型选 Token / Subsonic | Flacbox 等默认 Token 的 App |
| **3. API Key** | 仅 `apiKey` | 只填 API Key（OpenSubsonic） | 支持 apiKey 的客户端，免用户名密码 |

### 1. 密码鉴权（`u` + `p`）

- **用户名**：柠檬登录用户名  
- **密码**：柠檬登录密码，**或**账号页设置的「Subsonic 连接密码」（两者任一正确即可）  
- `p` 可为明文，或 `enc:` + 密码的 hex 编码（协议兼容写法）

适合：Symfonium、Amperfy、Ultrasonic，以及 Flacbox 选择 **Legacy / 密码** 模式时。

```bash
curl -s "http://127.0.0.1:7983/rest/ping.view?u=USER&p=PASS&v=1.16.1&c=curl&f=json"
```

### 2. Token 鉴权（`u` + `t` + `s`）

协议规定：`t = md5(密码 + salt)`，`s` 为随机盐。

柠檬登录密码以 **scrypt** 入库，**无法**用原始登录密码校验 Token，因此：

- **必须先在「设置 → 账号管理 → Subsonic 协议」设置「连接密码」**
- 客户端里填的「密码」= 该连接密码（不是登录密码）
- 未设置连接密码时 Token 登录会失败（常见报错类似 1013 / Wrong username or password）

适合：Flacbox 等默认走 Token 的客户端。也可改用方式 1（密码）避开这一步。

### 3. API Key 鉴权（`apiKey`）

- 在账号页复制 **API Key**，客户端只填 Key，**不必**再填用户名/密码  
- 与 `u`/`p`/`t`/`s` **互斥**，不要同时传  
- 属 OpenSubsonic 扩展；不支持 apiKey 的老客户端请用方式 1 或 2  

账号页可「更换 API Key」使旧 Key 立即失效。

### 访客凭证（家人朋友）

设置页「Subsonic 连接 → 访客凭证」可为每位朋友单独发放一条凭证，**不影响**主 API Key / 主连接密码：

| 类型 | 客户端怎么填 | 说明 |
|------|--------------|------|
| **访客 API Key** | 只填该 Key | 可多条；免用户名密码；停用或删除后立即失效 |
| **访客连接密码** | 用户名 = 柠檬用户名，密码 = 该条连接密码 | 可多条且同时有效；支持密码鉴权与 Token（t/s）；停用或删除后立即失效 |

适合临时分享给家人朋友：对方用自己的凭证登录，你可随时停用，无需轮换主 Key / 主连接密码。多条连接密码与主连接密码可同时用于鉴权。

### 选型建议

1. 客户端支持 API Key → 优先方式 3  
2. 客户端只有密码框、或可选 Legacy → 方式 1（可用登录密码，无需另设连接密码）  
3. 客户端强制 Token → 先设连接密码，再用方式 2  

建议生产环境走 **HTTPS**；明文 `p=` 仅适合内网或测试。

## 统计说明

访问 `/rest` 且鉴权成功即计入当日 **Subsonic 协议用户数**（按柠檬登录用户去重），**不做**客户端名细分，也**不需要** `X-Lemon-Client`。协议本身仍要求带参数 `c=`（Subsonic 标准），仅作协议兼容，不参与柠檬侧按 App 拆分。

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
