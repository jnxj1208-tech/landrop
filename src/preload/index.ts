import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type {
  DeviceInfo,
  HistoryItem,
  IncomingRequest,
  LandropApi,
  SelfInfo,
  Settings,
  TransferState,
  TrustedDevice
} from '@shared/types'

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_e: unknown, payload: T): void => cb(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api: LandropApi = {
  getState: () => ipcRenderer.invoke('state:get'),
  updateSettings: (patch: Partial<Settings>) => ipcRenderer.invoke('settings:update', patch),
  pickFiles: () => ipcRenderer.invoke('dialog:pickFiles'),
  pickFolder: () => ipcRenderer.invoke('dialog:pickFolder'),
  chooseDownloadDir: () => ipcRenderer.invoke('dialog:chooseDownloadDir'),
  pathForFile: (file: File) => {
    try {
      return webUtils.getPathForFile(file)
    } catch {
      return ''
    }
  },
  sendFiles: (deviceId, paths, opts) => ipcRenderer.invoke('transfer:send', deviceId, paths, opts),
  respondIncoming: (requestId, accept, pin) => ipcRenderer.invoke('incoming:respond', requestId, accept, pin),
  trustDevice: (deviceId) => ipcRenderer.invoke('device:trust', deviceId),
  revokeTrusted: (deviceId) => ipcRenderer.invoke('device:revoke', deviceId),
  refreshDevices: () => ipcRenderer.invoke('devices:refresh'),
  clearHistory: () => ipcRenderer.invoke('history:clear'),
  openPath: (p) => ipcRenderer.invoke('path:open', p),
  openDownloadDir: () => ipcRenderer.invoke('downloads:open'),
  showInFolder: (p) => ipcRenderer.invoke('path:showInFolder', p),
  copyText: (text) => ipcRenderer.invoke('clipboard:write', text),
  onDevices: (cb: (devices: DeviceInfo[]) => void) => subscribe<DeviceInfo[]>('devices:update', cb),
  onTransfer: (cb: (t: TransferState) => void) => subscribe<TransferState>('transfer:update', cb),
  onIncoming: (cb: (r: IncomingRequest) => void) => subscribe<IncomingRequest>('incoming:request', cb),
  onIncomingResolved: (cb: (p: { requestId: string; accepted: boolean }) => void) =>
    subscribe<{ requestId: string; accepted: boolean }>('incoming:resolved', cb),
  onHistory: (cb: (h: HistoryItem[]) => void) => subscribe<HistoryItem[]>('history:update', cb),
  onSettings: (cb: (s: Settings) => void) => subscribe<Settings>('settings:update', cb),
  onSelf: (cb: (s: SelfInfo) => void) => subscribe<SelfInfo>('self:update', cb),
  onTrusted: (cb: (t: TrustedDevice[]) => void) => subscribe<TrustedDevice[]>('trusted:update', cb)
}

contextBridge.exposeInMainWorld('landrop', api)