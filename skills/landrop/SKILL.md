---
name: landrop
description: 用 LanDrop 在局域网（同一 Wi-Fi/网段）内给另一台电脑（macOS / Windows）发送文件或文件夹，发现附近设备，或接管本机 LanDrop 收/发文件。当用户说“把文件发给我的 Mac / Windows / 另一台电脑 / 同事”“局域网传文件”“像 AirDrop 一样传过去”“看看有没有人给我发文件 / 收一下文件 / 帮我把对方发来的接下来”“列出附近可传文件的设备”，或需要自动化地在局域网内收发文件时使用。不用于公网上传、云盘、邮件或聊天软件发消息。
---

# LanDrop 局域网文件传输

LanDrop 是局域网内的点对点文件传输工具（桌面端 macOS / Windows，协议 v1）。三条路径，按场景选一条：

| 场景 | 用什么 |
| --- | --- |
| 只负责把本机文件发给对方（最常用，发送方无需装 LanDrop） | 附带脚本 `scripts/landrop.mjs`（Node.js ≥ 18，零依赖） |
| 本机装了 LanDrop 桌面端（v1.1+），想复用桌面端身份/网络/历史，或替用户接住来件 | 本机控制接口 `http://127.0.0.1:53318` |
| 既无 Node 也不能用桌面端 | 用 `curl` 直接调设备间 HTTP API（见下文「直接调协议」） |

关键前提：**接收方电脑必须正在运行 LanDrop 桌面端**。默认需要对方在弹窗里点「接收并下载」，`/api/request` 最多等 120 秒；对方拒绝或超时会失败。发送方本机不需要运行 LanDrop，也不需要管理员权限。

## 1. CLI 发送（首选）

脚本位于本技能目录下的 `scripts/landrop.mjs`（也可以用仓库里的 `cli/landrop.mjs`）。所有命令 `stdout` 只输出 JSON，日志/进度走 `stderr`。

```bash
node "<技能目录>/scripts/landrop.mjs" list [--timeout 2.5]
node "<技能目录>/scripts/landrop.mjs" info --to 192.168.0.199[:53317]
node "<技能目录>/scripts/landrop.mjs" send <路径...> --to <ip[:port]|设备名|设备ID> [--pin 1234] [--name 发送方名称] [--timeout 130]
```

- `send` 支持多个文件、多个目录混合；目录会递归展开并保留相对路径，接收端按原目录层级落盘。
- `--to` 优先级：**已知 IP 就直接用 `ip[:port]`**（不依赖 UDP 广播，最可靠）；不知道 IP 才用设备名/设备 ID，此时会先做 2.5 秒 UDP 发现。
- `list` 返回的 `devices` 里**会包含本机自己**，按名称或 IP 排除。
- `--pin` 为 4 位数字，可选；对方弹窗需输入相同 PIN 才会通过。

返回约定（用于判断结果）：

| 退出码 | stdout JSON | 含义 |
| --- | --- | --- |
| `0` | `{"ok":true,"to":{...},"files":[{"name","size"}],"totalSize":N}` | 全部文件上传成功 |
| `2` | `{"ok":false,"error":"declined",...}` | 对方拒绝或 120s 内未点接收（不是网络故障） |
| `1` | `{"ok":false,"error":"..."}` | 参数/路径错误、找不到设备、连接失败等 |

`list` 成功返回 `{"ok":true,"devices":[{id,name,platform,ip,port,...}]}`；`info` 返回 `{"ok":true,"ip","port","info":{id,name,platform,port}}`。

示例：

```bash
# 1) 先看谁在线
node landrop.mjs list
# 2) 发送给指定 IP（对方桌面端会弹窗，提醒用户去点「接收」）
node landrop.mjs send ./report.pdf ./assets --to 192.168.0.199
# 3) 按设备名 + PIN 发送，并自定义对方看到的发送方名称
node landrop.mjs send a.txt --to "mMacBook-Pro-2" --pin 0420 --name "构建机"
```

本机没装 Node 时，不要硬等：改用下一节控制接口，或直接用 `curl` 调协议。

## 2. 本机控制接口（与桌面端同机时）

桌面端在 `127.0.0.1:53318`（占用则 +1）提供仅回环访问的 HTTP API，默认开启（设置 → 「AI 与本机自动化」）。

1. 先 `GET http://127.0.0.1:53318/health` 探活（免令牌）。若不通，读 `control.json` 拿真实地址与令牌：
   - macOS：`~/Library/Application Support/LanDrop/control.json`
   - Windows：`%APPDATA%\LanDrop\control.json`
   - 结构：`{"enabled":true,"port":53318,"address":"http://127.0.0.1:53318","token":"<48位十六进制>"}`
2. 之后所有请求带请求头 `x-landrop-token: <token>`（或 `Authorization: Bearer <token>`），否则 `401`。

| 方法与路径 | 请求体 | 说明 |
| --- | --- | --- |
| `GET /health` | — | 存活检查，免令牌 |
| `GET /api/info` | — | 本机身份 `{self:{id,name,platform,ip,port,...},controlPort}` |
| `GET /api/devices` | — | 当前在线设备列表（含 `trusted`） |
| `GET /api/transfers` | — | 活动与历史传输状态 |
| `GET /api/incoming` | — | 等待处理的来件 `{incoming:[{requestId,fromId,fromName,fromIp,files,totalSize,expiresAt,hasPin,trusted}]}` |
| `POST /api/send` | `{"to":"<设备ID|设备名|ip[:port]>","paths":["<本机绝对路径>",...],"pin?":"0420"}` | 用桌面端身份发送；返回 `{ok:true}` 或 `{ok:false,error}`（`device_not_found` / `declined` 等） |
| `POST /api/incoming/respond` | `{"requestId":"...","accept":true|false,"pin?":"0420"}` | 代替用户点「接收/拒绝」；错误 `wrong_pin` / `expired` / `not_found` |

macOS / Linux（bash）：

```bash
CFG="$HOME/Library/Application Support/LanDrop/control.json"   # Windows: "$APPDATA/LanDrop/control.json"
TOKEN=$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["token"])' "$CFG")
BASE="http://127.0.0.1:53318"
curl -s -H "x-landrop-token: $TOKEN" "$BASE/api/devices"
curl -s -X POST "$BASE/api/send" -H "x-landrop-token: $TOKEN" -H "Content-Type: application/json" \
  -d '{"to":"mMacBook-Pro-2","paths":["/Users/me/Desktop/report.pdf"]}'
```

Windows（PowerShell）：

```powershell
$cfg = Get-Content "$env:APPDATA\LanDrop\control.json" -Raw | ConvertFrom-Json
$h = @{ 'x-landrop-token' = $cfg.token }
Invoke-RestMethod "$($cfg.address)/api/devices" -Headers $h
Invoke-RestMethod "$($cfg.address)/api/send" -Method Post -Headers $h -ContentType 'application/json' `
  -Body (@{ to = '192.168.0.198'; paths = @('C:\temp\report.pdf') } | ConvertTo-Json)
```

### 无人值守接收（代替用户接住来件）

来件请求只在接收端内存里等待 120 秒，过期即失败。需要自动接收时：先发一次请求触发弹窗（或让对方先发起），然后在接收端循环：

```bash
while true; do
  req=$(curl -s -H "x-landrop-token: $TOKEN" "$BASE/api/incoming")
  id=$(printf '%s' "$req" | python3 -c 'import json,sys;d=json.load(sys.stdin)["incoming"];print(d[0]["requestId"] if d else "")')
  [ -n "$id" ] && curl -s -X POST "$BASE/api/incoming/respond" -H "x-landrop-token: $TOKEN" \
      -H 'Content-Type: application/json' -d "{\"requestId\":\"$id\",\"accept\":true}" && break
  sleep 1
done
```

长期方案：把发送方设备加入信任列表并开启「自动接收信任设备的文件」，对端 `/api/request` 会立即通过，不再弹窗。注意信任判断基于发送方自报的 `fromId`，只是防误触，不是强认证。

## 3. 直接调协议（无 Node / 无桌面端时兜底）

接收端默认端口 `53317`（TCP+UDP；以 `/api/info` 或广播里的 `port` 为准），明文 HTTP，JSON 为 UTF-8：

1. `GET http://<接收方IP>:<端口>/api/info` → `{"id","name","platform","port"}`，确认是 LanDrop。
2. `POST /api/request`，体为 `{"fromId":"<≥12位字符串>","fromName":"agent","fromPlatform":"win32|darwin|linux","files":[{"name":"相对路径/文件名","size":字节数}],"totalSize":总字节数,"pin?":"0420"}`；长轮询最多 120 秒 → `{"accepted":true,"token":"<uuid>"}` 或 `{"accepted":false}`。
3. 对每个文件按 `index`（从 0 起）执行 `POST /api/upload?token=<token>&index=<n>`，请求体为该文件原始字节并带 `Content-Length`，`Content-Type: application/octet-stream` → `{"ok":true}`；`404 bad_token` 表示 token 失效/越界，`500 write_failed` 表示落盘失败。全部上传完 token 作废。
4. 单次请求最多 500 个文件。`files[].name` 用 `/` 分隔相对路径，接收端会按层级落盘并清洗非法字符。

UDP 发现：向 `255.255.255.255` 和子网广播地址的 UDP `53317` 发 `{"magic":"LANDROP","v":1,"id":"...","name":"...","platform":"...","port":<自己的UDP端口>,"trustedOnly":false}`，收集单播回复（`reply:true` 的包不再回）。跨网段/AP 隔离/VPN 下广播不可用，直接用 IP。

完整协议与 curl 示例见仓库 `docs/PROTOCOL.md`：https://github.com/jnxj1208-tech/landrop/blob/main/docs/PROTOCOL.md

## 4. 结果与排障

- 文件落在**接收端的下载目录**（默认 macOS `~/Downloads/LanDrop`，Windows `D:\...\LanDrop` 视设置而定，可在接收端设置页查看/修改）；重名自动加 ` (1)`。发送成功后告诉用户“已送达对方 LanDrop 下载目录”，不要声称知道对方精确落盘路径。
- 退出码 `2` / `error:"declined"`：对方没点接收或点了拒绝，或 PIN 不对。可请用户确认后重试；`--timeout 130` 已覆盖服务端 120 秒上限。
- `list` 为空或找不到设备名：常见原因是不同网段、AP 隔离、VPN、或对方只开授权可见。让用户提供对方 IP，直接用 `ip[:port]`。Windows 首次运行需允许专用网络防火墙；macOS 15+ 需在「隐私与安全性 → 本地网络」允许 LanDrop。
- 连接超时/EHOSTUNREACH 但对方确实在线：确认对方桌面端在运行、端口对得上（`info --to ip` 可验证 `/api/info`）。macOS 上若从 Finder 启动的 ad-hoc 签名 LanDrop 出站被本地网络权限拦截，改用终端直接运行 `/Applications/LanDrop.app/Contents/MacOS/LanDrop`，或改用本 CLI 发送（CLI 用系统 node 发起连接，不受 App 权限影响）。
- 控制接口 401：令牌读错或 App 重启后已更新，重新读 `control.json`；连不上 53318：确认桌面端在运行且设置里开了「AI 与本机自动化」，并读 `control.json` 的 `port`（可能顺延到 53319+）。
- 安全边界：协议是局域网明文，只用于可信网络；不要转发 53318，不要公网暴露；文件只能写入接收端下载目录。传输前确认用户确实要发送这些文件给这台设备。