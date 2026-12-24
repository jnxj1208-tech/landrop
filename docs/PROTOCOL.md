# LanDrop 协议文档（PROTOCOL）

LanDrop 不使用任何云端服务，设备发现与文件传输全部发生在本地局域网内。本文档描述线协议（v1），
以及供脚本 / Agent 使用的 **CLI** 与 **本机控制接口（Local Control API）**。

- 默认端口：`53317`（TCP + UDP 共用；若被占用，HTTP 会从 `53317` 起依次 +1 尝试，实际端口以设备广播 / `/api/info` 为准）
- 编码：JSON 为 UTF-8；上传文件为原始二进制流
- 鉴权：设备间的协议**没有**强制鉴权（局域网可信模型）；本机控制接口使用令牌鉴权
- 约束：单次请求最多 500 个文件；`/api/request` 长轮询最长 120 秒；设备广播每 2 秒一次，9 秒未收到视为离线

---

## 1. 设备发现（UDP 广播）

LanDrop 每 2 秒向 `255.255.255.255` 以及各网卡的子网广播地址发送 UDP 广播（目标端口 = 本机 HTTP 端口，默认 `53317`）：

```json
{
  "magic": "LANDROP",
  "v": 1,
  "id": "96B179CF1DA5",
  "name": "DESKTOP-EFGUGLL",
  "platform": "win32",
  "port": 53317,
  "trustedOnly": false
}
```

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `magic` | string | 固定 `"LANDROP"` |
| `v` | number | 协议版本，目前为 `1` |
| `id` | string | 设备 UID（12 位十六进制，首次启动随机生成后持久化） |
| `name` | string | 设备名（≤ 64 字符） |
| `platform` | string | `win32` / `darwin` / `linux` / … |
| `port` | number | 该设备 HTTP 服务端口 |
| `trustedOnly` | boolean | `true` 时只对己方信任列表内的设备可见（未信任方会丢弃此广播） |
| `reply` | boolean，可选 | 单播回应标记；收到 `reply: true` 的广播不再回复，避免风暴 |

**单播应答**：收到一条 `reply` 非真的广播后，设备会向发送方 `ip:port` 单播一条带 `"reply": true` 的相同结构广播，让新上线设备立刻看到自己。
**主动探测**：新加入的设备可以自己发一条 `LANDROP` 广播（`port` 填自己用来收应答的 UDP 端口），局域网内设备会单播回复到该端口（CLI 的 `landrop list` 即如此实现）。

> 发现依赖 UDP 广播，跨网段 / 部分 VPN / 开启 AP 隔离的网络不可用；此时可直接用 IP 直连（见下文 HTTP API）。

---

## 2. 设备间 HTTP API（TCP，默认 53317）

所有接口不带路径前缀，返回 JSON。

### 2.1 `GET /api/info`

查询设备身份，可用来探测某个 IP:端口是否为 LanDrop：

```json
{ "id": "E80D3EF1047A", "name": "mMacBook-Pro-2", "platform": "darwin", "port": 53317 }
```

### 2.2 `POST /api/request` —— 发起传输请求（长轮询）

请求体：

```json
{
  "fromId": "CLI0001A2B3C4",
  "fromName": "landrop-cli",
  "fromPlatform": "win32",
  "files": [
    { "name": "report.pdf", "size": 102400 },
    { "name": "assets/logo.png", "size": 2048 }
  ],
  "totalSize": 104448,
  "pin": "0420"
}
```

- `name` 为文件的**相对路径**（文件夹内文件用 `/` 分隔，接收端会按目录层级落盘并做非法字符清洗）。
- `pin` 可选，4 位数字；对方在弹窗中需要输入相同的 PIN 才会通过。
- 服务端会**挂起该请求最多 120 秒**，等待接收端用户在界面点击「接收并下载」或「拒绝」：

| 结果 | 响应 | 说明 |
| --- | --- | --- |
| 接受 | `200 {"accepted": true, "token": "<uuid>"}` | 用该 token 调用 `/api/upload` |
| 拒绝 / 超时 | `200 {"accepted": false}` | 对方点了拒绝，或 120s 内未处理 |
| 参数错误 | `400 {"accepted": false, "error": "bad_json" \| "bad_request"}` | 缺 `fromId` / `files` 为空等 |

**自动接收**：如果接收端已把 `fromId` 加入信任设备列表，并且开启了「自动接收信任设备的文件」设置，则 `/api/request` 会立即返回 `accepted: true`，不会弹窗。
注意：`fromId` 由发送方自行填写，协议层不校验其真实性——这是一种基于“可信局域网 + 自愿声明”的弱信任模型（详见第 4 节）。

### 2.3 `POST /api/upload?token=<token>&index=<n>`

- `token`：`/api/request` 返回的 token；`index`：`files` 数组中从 0 开始的下标。
- 请求体 = 文件的**原始字节**，必须带 `Content-Length`，建议 `Content-Type: application/octet-stream`。
- 每个文件单独请求一次；多个文件可顺序上传，也可用不同 `index` 并发上传。

| 状态码 | 响应 | 说明 |
| --- | --- | --- |
| `200` | `{"ok": true}` | 接收完成并已写入接收端下载目录（默认 `~/Downloads/LanDrop`，可在设置中修改；重名自动加 ` (1)`） |
| `404` | `{"ok": false, "error": "bad_token"}` | token 无效 / 已用完 / index 越界 |
| `500` | `{"ok": false, "error": "write_failed"}` | 写盘失败（半截文件会被删除） |

所有文件上传完成后 token 立即失效。接收端会同步写入传输历史并通知其界面。

### 2.4 一次完整传输（时序）

```
发送方                                             接收方
  │  (UDP 广播发现，或直接使用 IP:端口)                │
  │── GET /api/info ──────────────────────────────▶│
  │◀──────────────────── {id,name,platform,port} ──│
  │── POST /api/request {fromId, files, pin?} ────▶│  弹出「收到传输请求」
  │     （长轮询，最多 120 秒）                       │  用户点「接收并下载」
  │◀──────────── {accepted:true, token:"<uuid>"} ──│
  │── POST /api/upload?token=…&index=0 (原始字节) ─▶│  落盘 + 写历史
  │◀──────────────────────────── {ok:true} ────────│
  │── POST /api/upload?token=…&index=1 … ─────────▶│
```

### 2.5 错误一览

| 场景 | 现象 |
| --- | --- |
| 对方未运行 / 端口被防火墙拦 | `connect ECONNREFUSED` / `EHOSTUNREACH` / 超时 |
| 对方拒绝或 120s 未处理 | `/api/request` 返回 `{"accepted": false}` |
| token 过期（对端 App 重启） | `/api/upload` 返回 `404 bad_token` |
| PIN 错误 | 接收端弹窗提示重试，发送端持续等待直到正确或超时 |

---

## 3. CLI（`cli/landrop.mjs`）

零依赖脚本，Node.js ≥ 18。任何能执行命令的 Agent 都可以用它直接传文件；发送方**不需要安装 LanDrop 桌面端**。

```bash
# 发现局域网内的 LanDrop 设备
node cli/landrop.mjs list [--timeout 2.5]

# 查询设备信息
node cli/landrop.mjs info --to 192.168.0.199:53317

# 发送文件 / 文件夹（--to 支持 ip[:port] / 设备名 / 设备 ID）
node cli/landrop.mjs send ./report.pdf ./assets --to 192.168.0.199
node cli/landrop.mjs send a.txt --to "mMacBook-Pro-2" --pin 0420 --name "构建机"

# 以下内容会写入传输记录、显示在对方弹窗与历史中
```

- `stdout` 始终输出 JSON（便于程序解析）；进度与日志写到 `stderr`。
- 退出码：`0` 成功、`1` 出错、`2` 对方拒绝或等待超时。
- CLI 自身身份保存在 `~/.landrop-cli.json`（`fromId` 首次生成后固定）。
- 指定 IP 时默认端口 `53317`，可写成 `ip:port`。若不知道 IP，用设备名通过 UDP 发现解析。

示例（PowerShell / bash 通用）：

```bash
node cli/landrop.mjs send ./a.txt --to 192.168.0.199 | jq .
```

---

## 4. 安全说明

- 设备间协议为**明文 HTTP + UDP 广播**，无加密、无签名，仅适用于可信的家庭 / 办公局域网；不要在公共 Wi-Fi 上传输敏感文件。
- 「信任设备」与「自动接收」基于发送方自报的 `fromId` 字符串，可被伪造；`pin` 只是 4 位弱口令。信任机制用于防误触和降低打扰，不是强身份认证。
- 接收端会清洗文件名（去除 `..`、`< > : " | ? *` 与控制字符，Windows 保留名加前缀），文件只能写入接收端设置的下载目录。
- 本机控制接口（下文）只绑定 `127.0.0.1` 且要求令牌；**不要把该端口通过反向代理 / 端口转发暴露到局域网或公网**。

---

## 5. 本机控制接口（Local Control API，供 Agent 驱动桌面端）

桌面端在 `127.0.0.1:53318`（被占用时依次 +1，实际端口见下）启动一个只监听本机回环地址的 HTTP 接口，
让本机脚本 / Agent 复用正在运行的 LanDrop 的网络能力：发现设备、发送文件、看到并自动应答收到的请求。

- **开关**：设置 → 「AI 与本机自动化」→ 开启本机控制接口（默认开启）
- **令牌**：同一处「访问令牌」，也可在 `control.json` 读取
  - Windows：`%APPDATA%\LanDrop\control.json`
  - macOS：`~/Library/Application Support/LanDrop/control.json`
  - 内容：`{ "enabled": true, "port": 53318, "address": "http://127.0.0.1:53318", "token": "<48 位十六进制>" }`
- **鉴权**：除 `GET /health` 外，所有请求必须带以下任一请求头，否则返回 `401 {"ok":false,"error":"unauthorized"}`：
  - `x-landrop-token: <token>`
  - `Authorization: Bearer <token>`

| 方法与路径 | 请求体 | 响应 | 说明 |
| --- | --- | --- | --- |
| `GET /health` | — | `{ok:true, app:"LanDrop", controlPort}` | 存活检查（无需令牌） |
| `GET /api/info` | — | `{ok:true, self:{id,name,platform,ip,port,fingerprint}, controlPort}` | 本机身份 |
| `GET /api/devices` | — | `{ok:true, devices:[DeviceInfo]}` | 当前发现的在线设备（`id/name/platform/ip/port/trusted/lastSeen`） |
| `GET /api/transfers` | — | `{ok:true, transfers:[TransferState]}` | 本次运行期间的活动与历史传输状态 |
| `GET /api/incoming` | — | `{ok:true, incoming:[IncomingRequest]}` | 正在等待处理的来件请求（`requestId/fromId/fromName/fromIp/files/totalSize/expiresAt/hasPin/trusted`） |
| `POST /api/send` | `{to:"<设备ID \| 设备名 \| ip[:port]>", paths:["C:\\a\\b.txt", …], pin?:"0420"}` | `{ok:true}` 或 `{ok:false, error}` | 用桌面端身份发送文件/文件夹（`paths` 是本机绝对路径）。`device_not_found` 表示目标不在线且无法按 IP 解析；`declined` 表示对方拒绝/超时 |
| `POST /api/incoming/respond` | `{requestId:"…", accept:true\|false, pin?:"0420"}` | `{ok:true}` / `{ok:false, error:"wrong_pin" \| "expired" \| "not_found"}` | 代替用户在界面上点「接收 / 拒绝」，桌面端弹窗会同步关闭 |

示例（bash；Windows PowerShell 把 `$TOKEN` 换成变量即可）：

```bash
TOKEN=$(python3 -c "import json,os;print(json.load(open(os.path.expanduser('~/Library/Application Support/LanDrop/control.json')))['token'])")

# 1. 看有哪些在线设备
curl -s -H "x-landrop-token: $TOKEN" http://127.0.0.1:53318/api/devices

# 2. 用桌面端身份发文件（设备名 / ID / ip:port 均可）
curl -s -X POST http://127.0.0.1:53318/api/send \
  -H "x-landrop-token: $TOKEN" -H "Content-Type: application/json" \
  -d '{"to":"mMacBook-Pro-2","paths":["/Users/admin/Desktop/report.pdf"]}'

# 3. 自动接住别人发来的文件
curl -s -H "x-landrop-token: $TOKEN" http://127.0.0.1:53318/api/incoming
curl -s -X POST http://127.0.0.1:53318/api/incoming/respond \
  -H "x-landrop-token: $TOKEN" -H "Content-Type: application/json" \
  -d '{"requestId":"<上一步拿到的 requestId>","accept":true}'
```

### 两条自动化路径怎么选

| 场景 | 推荐方式 |
| --- | --- |
| Agent 在**任意机器**上，只负责“发文件” | `cli/landrop.mjs send …`（或按第 2 节自己实现 HTTP 调用），对方桌面端弹窗确认（或已信任自动收） |
| Agent 与 LanDrop 桌面端在**同一台机器**，希望复用桌面端身份 / 网络 / 历史，或需要替用户接收文件 | 本机控制接口（第 5 节） |
| 需要“无人值守接收” | 发送端加入信任设备并开启「自动接收信任设备的文件」，或由本机控制接口轮询 `/api/incoming` 后 `POST /api/incoming/respond` |

---

## 6. 版本

- 协议版本 `v = 1`（广播中的 `v` 字段）；`/api/info`、`/api/request`、`/api/upload` 自 1.0.0 起保持兼容。
- 本机控制接口自 1.1.0 起提供。