import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  Notification,
  shell,
  Tray
} from 'electron'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import * as store from './store'
import { Discovery } from './discovery'
import { TransferServer } from './server'
import { ControlServer } from './control'
import { expandPaths, sendFiles } from './sender'
import type {
  AppState,
  DeviceInfo,
  HistoryItem,
  IncomingRequest,
  PickedFile,
  SelfInfo,
  SendResult,
  Settings,
  TransferState
} from '@shared/types'

let win: BrowserWindow | null = null
let tray: Tray | null = null
let server: TransferServer | null = null
let discovery: Discovery | null = null
let control: ControlServer | null = null
let quitting = false
let devicesCache: DeviceInfo[] = []
const transfers = new Map<string, TransferState>()
const incomingPending = new Map<string, IncomingRequest>()

function resourcePath(...parts: string[]): string {
  return path.join(app.getAppPath(), 'resources', ...parts)
}

function localIp(): string {
  let fallback = '127.0.0.1'
  try {
    const ifaces = os.networkInterfaces()
    for (const list of Object.values(ifaces)) {
      for (const info of list || []) {
        if (info.family !== 'IPv4' || info.internal) continue
        if (info.address.startsWith('169.254.')) continue
        fallback = info.address
        if (/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(info.address)) return info.address
      }
    }
  } catch {
    /* ignore */
  }
  return fallback
}

function getSelf(): SelfInfo {
  const s = store.getSettings()
  return {
    id: s.uid,
    name: s.deviceName,
    platform: process.platform,
    ip: localIp(),
    port: server?.actualPort || s.port,
    fingerprint: store.fingerprintOf(s.uid)
  }
}

function sendToWin(channel: string, payload: unknown): void {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload)
}

function upsertTransfer(t: TransferState): void {
  transfers.set(t.id, t)
  if (transfers.size > 60) {
    const oldest = [...transfers.values()].sort((a, b) => a.createdAt - b.createdAt)[0]
    if (oldest) transfers.delete(oldest.id)
  }
  sendToWin('transfer:update', t)
}

function pushHistory(item: HistoryItem): void {
  const list = store.addHistory(item)
  sendToWin('history:update', list)
}

function ensureDir(dir: string): void {
  try {
    fs.mkdirSync(dir, { recursive: true })
  } catch (e) {
    console.error('[main] cannot create dir', dir, e)
  }
}

function notifyIncoming(r: IncomingRequest): void {
  if (!store.getSettings().notifications) return
  if (!Notification.isSupported()) return
  try {
    const n = new Notification({
      title: `LanDrop · ${r.fromName}`,
      body: `${r.files.length} file(s) · ${r.files[0]?.name || ''}`,
      silent: false
    })
    n.on('click', () => {
      if (win) {
        win.show()
        win.focus()
      }
    })
    n.show()
  } catch {
    /* ignore */
  }
}

async function startNetworking(port: number): Promise<void> {
  server = new TransferServer({
    self: getSelf,
    isTrusted: store.isTrusted,
    autoAcceptTrusted: () => store.getSettings().autoAcceptTrusted,
    downloadsDir: () => store.getSettings().downloadDir,
    onIncoming: (r) => {
      incomingPending.set(r.requestId, r)
      sendToWin('incoming:request', r)
      notifyIncoming(r)
    },
    onIncomingResolved: (p) => {
      incomingPending.delete(p.requestId)
      sendToWin('incoming:resolved', p)
    },
    onTransfer: upsertTransfer,
    onHistory: pushHistory
  })
  const actual = await server.start(port)
  if (actual !== port) console.log(`[main] port ${port} busy, using ${actual}`)
  discovery = new Discovery(
    actual,
    getSelf,
    store.isTrusted,
    () => store.getSettings().discoverable === 'trusted'
  )
  discovery.on('update', (list: DeviceInfo[]) => {
    devicesCache = list
    sendToWin('devices:update', list)
  })
  discovery.start()
}

async function restartNetworking(port: number): Promise<void> {
  try {
    discovery?.stop()
    discovery = null
    await server?.stop()
    server = null
  } catch (e) {
    console.error('[main] stop networking failed', e)
  }
  await startNetworking(port)
  sendToWin('self:update', getSelf())
}

function controlInfoPath(): string {
  return path.join(app.getPath('userData'), 'control.json')
}

/** 把本机控制接口的端口与令牌写入 userData/control.json，方便本机脚本读取 */
function writeControlInfo(): void {
  const file = controlInfoPath()
  try {
    if (control) {
      fs.writeFileSync(
        file,
        JSON.stringify(
          {
            enabled: true,
            port: control.actualPort,
            address: `http://127.0.0.1:${control.actualPort}`,
            token: store.getSettings().controlToken
          },
          null,
          2
        ),
        'utf8'
      )
    } else if (fs.existsSync(file)) {
      fs.unlinkSync(file)
    }
  } catch (e) {
    console.error('[main] write control.json failed', e)
  }
}

async function startControl(): Promise<void> {
  if (control) return
  if (!store.getSettings().controlApi) return
  const srv = new ControlServer({
    token: () => store.getSettings().controlToken,
    self: getSelf,
    devices: () => devicesCache,
    transfers: () => [...transfers.values()].sort((a, b) => b.createdAt - a.createdAt),
    incoming: () => [...incomingPending.values()],
    send: sendFromControl,
    respondIncoming: (requestId, accept, pin) =>
      server ? server.respondIncoming(requestId, accept, pin) : { ok: false, error: 'not_found' }
  })
  try {
    const actual = await srv.start(53318)
    control = srv
    console.log(`[main] local control API on http://127.0.0.1:${actual}`)
    writeControlInfo()
  } catch (e) {
    console.error('[main] control API failed to start', e)
  }
}

async function stopControl(): Promise<void> {
  if (!control) return
  const srv = control
  control = null
  await srv.stop()
  writeControlInfo()
}

async function fetchRemoteDevice(ip: string, port: number): Promise<DeviceInfo> {
  const fallback: DeviceInfo = {
    id: `ip-${ip}-${port}`,
    name: ip,
    platform: 'unknown',
    ip,
    port,
    lastSeen: Date.now(),
    trusted: false
  }
  try {
    const r = await fetch(`http://${ip}:${port}/api/info`, { signal: AbortSignal.timeout(2000) })
    if (!r.ok) return fallback
    const info = (await r.json()) as { id?: string; name?: string; platform?: string; port?: number }
    return {
      id: String(info.id || fallback.id),
      name: String(info.name || fallback.name).slice(0, 64),
      platform: String(info.platform || 'unknown'),
      ip,
      port: Number(info.port) || port,
      lastSeen: Date.now(),
      trusted: store.isTrusted(String(info.id || ''))
    }
  } catch {
    return fallback
  }
}

/** 控制接口里的目标解析：设备 ID / 设备名（精确或包含）/ IPv4[:port] */
async function resolveDeviceTarget(target: string): Promise<DeviceInfo | null> {
  const t = String(target || '').trim()
  if (!t) return null
  const ipMatch = /^(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{1,5}))?$/.exec(t)
  if (ipMatch) {
    const ip = ipMatch[1]
    const port = Number(ipMatch[2] || 53317)
    const cached = devicesCache.find((d) => d.ip === ip && d.port === port)
    if (cached) return cached
    return fetchRemoteDevice(ip, port)
  }
  const byId = devicesCache.find((d) => d.id === t)
  if (byId) return byId
  const lower = t.toLowerCase()
  const byName = devicesCache.find((d) => d.name.toLowerCase() === lower)
  if (byName) return byName
  const byPartial = devicesCache.find((d) => d.name.toLowerCase().includes(lower))
  return byPartial || null
}

async function sendFromControl(
  target: string,
  paths: string[],
  opts: { pin?: string }
): Promise<SendResult> {
  const device = await resolveDeviceTarget(target)
  if (!device) return { ok: false, error: 'device_not_found' }
  return sendFiles(device, paths, opts || {}, {
    self: getSelf,
    onTransfer: upsertTransfer,
    onHistory: pushHistory
  })
}

function applyLoginItem(enabled: boolean): void {
  try {
    app.setLoginItemSettings({ openAtLogin: enabled })
  } catch {
    /* ignore */
  }
}

function setupTray(enabled: boolean): void {
  if (!enabled) {
    if (tray) {
      tray.destroy()
      tray = null
    }
    return
  }
  if (tray) return
  try {
    const img = nativeImage.createFromPath(resourcePath('icon.png')).resize({ width: 16, height: 16 })
    tray = new Tray(img)
    tray.setToolTip('LanDrop')
    tray.setContextMenu(
      Menu.buildFromTemplate([
        {
          label: 'Show LanDrop',
          click: () => {
            win?.show()
            win?.focus()
          }
        },
        {
          label: 'Quit',
          click: () => {
            quitting = true
            app.quit()
          }
        }
      ])
    )
    tray.on('click', () => {
      win?.show()
      win?.focus()
    })
  } catch (e) {
    console.error('[main] tray setup failed', e)
    tray = null
  }
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 1080,
    minHeight: 720,
    show: false,
    backgroundColor: '#0B1220',
    autoHideMenuBar: true,
    icon: resourcePath('icon.png'),
    title: 'LanDrop',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  win.once('ready-to-show', () => win?.show())
  win.on('close', (e) => {
    if (!quitting && store.getSettings().minimizeToTray && tray) {
      e.preventDefault()
      win?.hide()
    }
  })
  win.on('closed', () => {
    win = null
  })

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) {
    win.loadURL(devUrl)
  } else {
    win.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
}

function buildState(): AppState {
  return {
    settings: store.getSettings(),
    self: getSelf(),
    devices: devicesCache,
    history: store.getHistory(),
    trusted: store.getTrusted(),
    transfers: [...transfers.values()].sort((a, b) => b.createdAt - a.createdAt),
    controlPort: control?.actualPort || 0
  }
}

function applySettings(patch: Partial<Settings>): Settings {
  const prev = store.getSettings()
  const next = store.patchSettings(patch)
  if (patch.theme !== undefined) nativeTheme.themeSource = next.theme
  if (patch.launchAtStartup !== undefined) applyLoginItem(next.launchAtStartup)
  if (patch.minimizeToTray !== undefined) setupTray(next.minimizeToTray)
  if (patch.downloadDir !== undefined) ensureDir(next.downloadDir)
  if (patch.port !== undefined && next.port !== prev.port && server && server.actualPort !== next.port) {
    void restartNetworking(next.port)
  }
  if (patch.discoverable !== undefined) discovery?.refresh()
  if (patch.controlApi !== undefined) {
    void (next.controlApi ? startControl() : stopControl())
  }
  if (patch.deviceName !== undefined) {
    discovery?.refresh()
    sendToWin('self:update', getSelf())
  }
  sendToWin('settings:update', next)
  return next
}

function registerIpc(): void {
  ipcMain.handle('state:get', () => buildState())

  ipcMain.handle('settings:update', (_e, patch: Partial<Settings>) => applySettings(patch))

  ipcMain.handle('dialog:pickFiles', async (): Promise<PickedFile[]> => {
    if (!win) return []
    const r = await dialog.showOpenDialog(win, {
      title: 'LanDrop',
      properties: ['openFile', 'multiSelections']
    })
    if (r.canceled) return []
    const out: PickedFile[] = []
    for (const p of r.filePaths) {
      try {
        const st = fs.statSync(p)
        if (st.isFile()) out.push({ path: p, name: path.basename(p), size: st.size })
      } catch {
        /* skip */
      }
    }
    return out
  })

  ipcMain.handle('dialog:pickFolder', async (): Promise<PickedFile[]> => {
    if (!win) return []
    const r = await dialog.showOpenDialog(win, {
      title: 'LanDrop',
      properties: ['openDirectory', 'multiSelections']
    })
    if (r.canceled || r.filePaths.length === 0) return []
    return expandPaths(r.filePaths).map((f) => ({ path: f.abs, name: f.name, size: f.size }))
  })

  ipcMain.handle('dialog:chooseDownloadDir', async () => {
    if (!win) return null
    const r = await dialog.showOpenDialog(win, {
      title: 'LanDrop',
      defaultPath: store.getSettings().downloadDir,
      properties: ['openDirectory', 'createDirectory']
    })
    return r.canceled || r.filePaths.length === 0 ? null : r.filePaths[0]
  })

  ipcMain.handle('transfer:send', async (_e, deviceId: string, paths: string[], opts: { pin?: string }): Promise<SendResult> => {
    const device = devicesCache.find((d) => d.id === deviceId)
    if (!device) return { ok: false, error: 'device_offline' }
    return sendFiles(device, paths, opts || {}, {
      self: getSelf,
      onTransfer: upsertTransfer,
      onHistory: pushHistory
    })
  })

  ipcMain.handle('incoming:respond', (_e, requestId: string, accept: boolean, pin?: string) =>
    server ? server.respondIncoming(requestId, accept, pin) : { ok: false, error: 'not_found' }
  )

  ipcMain.handle('device:trust', (_e, deviceId: string) => {
    const d = devicesCache.find((x) => x.id === deviceId)
    if (!d) return store.getTrusted()
    const list = store.addTrusted({
      id: d.id,
      name: d.name,
      platform: d.platform,
      fingerprint: store.fingerprintOf(d.id),
      lastConnected: Date.now()
    })
    sendToWin('trusted:update', list)
    discovery?.refresh()
    sendToWin('devices:update', discovery ? discovery.list() : devicesCache)
    return list
  })

  ipcMain.handle('device:revoke', (_e, deviceId: string) => {
    const list = store.removeTrusted(deviceId)
    sendToWin('trusted:update', list)
    discovery?.refresh()
    sendToWin('devices:update', discovery ? discovery.list() : devicesCache)
    return list
  })

  ipcMain.handle('history:clear', () => {
    const list = store.clearHistory()
    sendToWin('history:update', list)
    return list
  })

  ipcMain.handle('path:open', async (_e, p: string) => {
    if (p) await shell.openPath(p)
  })

  ipcMain.handle('downloads:open', async () => {
    const dir = store.getSettings().downloadDir
    ensureDir(dir)
    await shell.openPath(dir)
  })

  ipcMain.handle('path:showInFolder', async (_e, p: string) => {
    if (p && fs.existsSync(p)) shell.showItemInFolder(p)
    else {
      const dir = store.getSettings().downloadDir
      ensureDir(dir)
      await shell.openPath(dir)
    }
  })

  ipcMain.handle('clipboard:write', (_e, text: string) => {
    clipboard.writeText(String(text || ''))
    return true
  })

  ipcMain.handle('devices:refresh', () => {
    discovery?.refresh()
    return true
  })
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
    }
  })

  app.whenReady().then(async () => {
    store.initStore()
    const s = store.getSettings()
    ensureDir(s.downloadDir)
    nativeTheme.themeSource = s.theme
    applyLoginItem(s.launchAtStartup)

    registerIpc()
    try {
      await startNetworking(s.port)
    } catch (e) {
      console.error('[main] networking failed to start', e)
    }
    await startControl()
    createWindow()
    setupTray(s.minimizeToTray)

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
      else win?.show()
    })
  })

  app.on('before-quit', () => {
    quitting = true
    discovery?.stop()
    void server?.stop()
    void control?.stop()
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}