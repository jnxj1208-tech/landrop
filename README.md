# LanDrop · 局域网文件传输助手

> AirDrop 风格的跨平台局域网传文件工具 — 基于 **Electron + React + TypeScript**，支持 **macOS / Windows**。无需账号、不上传云端，同一 Wi-Fi 下即开即传。

[![Build](https://github.com/jnxj1208-tech/landrop/actions/workflows/build.yml/badge.svg)](https://github.com/jnxj1208-tech/landrop/actions/workflows/build.yml)
![Platform](https://img.shields.io/badge/platform-macOS%20%7C%20Windows-2563eb)
![License](https://img.shields.io/badge/license-MIT-green)

![LanDrop 界面总览](docs/preview.png)

## 功能特性

- **自动发现**：UDP 广播（端口 `53317`）自动发现同一局域网内的在线设备，显示设备名、平台与在线状态
- **发送文件 / 文件夹**：拖拽文件到窗口，或用「选择文件 / 选择文件夹」加入发送队列；支持一次发给多台设备
- **接收请求确认**：对方发来文件时弹出确认窗口，展示发送方、文件清单与总大小，支持 PIN 码校验与倒计时
- **可信设备**：信任过的设备免确认直传，可随时撤销；内置设备指纹展示
- **仅可信设备可见模式**：开启后本机不会出现在未信任设备的发现列表中
- **实时进度**：逐文件传输进度、速度、剩余时间，支持取消
- **传输历史**：按发送 / 接收筛选、搜索、排序，可打开文件所在目录或清空记录
- **主题切换**：白天 / 黑夜 / 跟随系统，实时生效
- **多语言**：简体中文 / 繁體中文 / English，可在设置中切换，也可跟随系统语言
- **加载动画**：启动 Splash 脉冲动画、设备扫描雷达波纹、不确定进度条、按钮内 Spinner 等
- **系统托盘**：关闭窗口最小化到托盘，右键可显示主窗口或退出
- **命令行 CLI**：`node cli/landrop.mjs send <文件> --to <ip|设备名>`，零依赖脚本，脚本 / Agent 可直接调用；发送方无需安装桌面端
- **本机控制接口（AI 自动化）**：桌面端在 `127.0.0.1:53318` 提供带令牌的本地 HTTP API，可查询设备、发起传输、列出并应答来件请求，详见 [docs/PROTOCOL.md](docs/PROTOCOL.md)

## 界面

| 页面 | 说明 |
| --- | --- |
| 首页 Home | 拖放区、发送队列、选择目标设备、本机信息卡、扫描雷达 |
| 附近设备 Devices | 在线设备卡片列表，可发送文件或设为可信设备 |
| 传输 Transfers | 进行中的传输（进度 / 速度 / 取消）与已完成列表 |
| 历史 History | 全部收发记录，支持筛选、搜索与排序 |
| 可信设备 Trusted | 已信任设备管理、设备指纹与安全说明 |
| 设置 Settings | 设备名称、端口、下载目录、主题、语言、发现与信任开关 |

## 技术栈

- **Electron 45** + **electron-vite 5** + **Vite 7**
- **React 19** + **TypeScript 5.9**
- **lucide-react** 图标库
- **electron-builder** 打包（Windows NSIS / macOS zip）

## 项目结构

```
src/
├── main/          # 主进程：窗口、托盘、IPC、UDP 发现（discovery.ts）
│                  #         HTTP 收发服务（server.ts / sender.ts）、本地控制接口（control.ts）、本地存储（store.ts）
├── preload/       # contextBridge 暴露 window.landrop API
├── renderer/      # 渲染层：React 页面、主题、多语言、样式
│   └── src/
│       ├── pages/         Home / Devices / Transfers / HistoryPage / TrustedPage / SettingsPage
│       ├── components.tsx 通用组件（Spinner / Switch / Radar / BootSplash / Toasts …）
│       ├── IncomingModal.tsx  接收确认弹窗
│       ├── i18n.tsx       三语言字典与 Provider
│       └── styles.css     主题变量（[data-theme=light|dark]）与全部样式
└── shared/types.ts 主进程与渲染层共享类型
cli/landrop.mjs     零依赖命令行工具（list / info / send）
docs/PROTOCOL.md    线协议、CLI 与本机控制接口文档
```

## 开发

需要 Node.js 22+。

```bash
npm install
npm run dev          # 启动开发模式（热更新）
npm run typecheck    # TypeScript 检查（node + web）
npm run build        # 构建 main / preload / renderer 到 build-out/
```

## 命令行与自动化（CLI / 本机控制接口）

```bash
node cli/landrop.mjs list                                  # UDP 发现局域网设备
node cli/landrop.mjs info --to 192.168.0.199:53317         # 查询设备信息
node cli/landrop.mjs send ./report.pdf ./assets --to 192.168.0.199   # 发送文件 / 文件夹（--to 也可写设备名或 ID）
```

- `stdout` 输出 JSON，进度写到 `stderr`；退出码 `0` 成功、`2` 对方拒绝/超时。发送方不需要装 LanDrop。
- 桌面端设置页「AI 与本机自动化」里开启的**本机控制接口**监听 `http://127.0.0.1:53318`（仅回环地址，需令牌，令牌见设置页或 `control.json`），
  提供 `GET /api/info`、`GET /api/devices`、`GET /api/transfers`、`GET /api/incoming`、`POST /api/send`、`POST /api/incoming/respond`。
- 完整的发现、请求、上传协议与接口示例见 **[docs/PROTOCOL.md](docs/PROTOCOL.md)**。

## 本地打包

```bash
npm run dist:win     # Windows: release/LanDrop-1.1.0-win-x64-setup.exe
npm run dist:mac     # macOS:   release/LanDrop-1.1.0-mac-x64.zip / -arm64.zip
```

> 打包产物未做代码签名：Windows 首次运行需在 SmartScreen 提示中选择「更多信息 → 仍要运行」；macOS 需右键 → 打开。

## CI 构建产物（GitHub Actions）

每次推送到 `main`、打 `v*` 标签或手动触发 `workflow_dispatch`，`.github/workflows/build.yml` 会并行执行：

| Job | Runner | 产物 |
| --- | --- | --- |
| Windows x64 | `windows-latest` | `LanDrop-<version>-win-x64-setup.exe` |
| macOS x64 + arm64 | `macos-15-intel` | `LanDrop-<version>-mac-x64.zip`、`LanDrop-<version>-mac-arm64.zip` |

下载方式：打开仓库的 **Actions** 页面 → 选择最新的 **Build** 运行 → 在底部 **Artifacts** 中下载 `LanDrop-windows` / `LanDrop-macos`（保留 14 天）。

## 网络与隐私

- 所有传输仅在本地局域网内进行，不经过任何服务器。
- 发现使用 UDP 53317 广播；文件传输使用本机 HTTP 服务（默认端口 `53317`，可在设置中修改）。
- 收到的文件默认保存到 `~/Downloads/LanDrop`，可在设置中更改。
- 设置、历史与可信设备列表仅保存在本机用户数据目录的 `landrop-data.json`；本机控制接口的端口与令牌写在同目录的 `control.json`。

## English

LanDrop is an AirDrop-style LAN file transfer assistant built with Electron, React and TypeScript for macOS and Windows. It discovers nearby devices via UDP broadcast, transfers files or folders over local HTTP with per-file progress, supports trusted devices with optional PIN verification and a trusted-only visibility mode, and ships with light / dark / system themes, Simplified Chinese / Traditional Chinese / English localization, and polished loading animations.

Builds are produced automatically by GitHub Actions — download the Windows installer or macOS zips from the latest **Build** run's **Artifacts**.

## License

[MIT](LICENSE)