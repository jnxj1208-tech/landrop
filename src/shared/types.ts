export type ThemeMode = 'light' | 'dark' | 'system'
export type Lang = 'zh-CN' | 'zh-TW' | 'en'

export interface Settings {
  uid: string
  deviceName: string
  downloadDir: string
  port: number
  discoverable: 'everyone' | 'trusted'
  autoAcceptTrusted: boolean
  notifications: boolean
  launchAtStartup: boolean
  minimizeToTray: boolean
  theme: ThemeMode
  language: Lang
  controlApi: boolean
  controlToken: string
}

export interface TrustedDevice {
  id: string
  name: string
  platform: string
  fingerprint: string
  lastConnected: number
}

export interface DeviceInfo {
  id: string
  name: string
  platform: string
  ip: string
  port: number
  lastSeen: number
  trusted: boolean
}

export interface HistoryItem {
  id: string
  name: string
  direction: 'sent' | 'received'
  deviceId: string
  deviceName: string
  size: number
  date: number
  status: 'completed' | 'failed' | 'declined'
  path?: string
}

export type TransferStatus =
  | 'requesting'
  | 'active'
  | 'completed'
  | 'failed'
  | 'declined'

export interface TransferFile {
  name: string
  size: number
  transferred: number
}

export interface TransferState {
  id: string
  direction: 'sent' | 'received'
  deviceId: string
  deviceName: string
  files: TransferFile[]
  fileIndex: number
  status: TransferStatus
  speed: number
  etaSec: number | null
  error?: string
  createdAt: number
}

export interface IncomingRequest {
  requestId: string
  fromId: string
  fromName: string
  fromPlatform: string
  fromIp: string
  files: { name: string; size: number }[]
  totalSize: number
  hasPin: boolean
  expiresAt: number
  trusted: boolean
}

export interface SelfInfo {
  id: string
  name: string
  platform: string
  ip: string
  port: number
  fingerprint: string
}

export interface AppState {
  settings: Settings
  self: SelfInfo
  devices: DeviceInfo[]
  history: HistoryItem[]
  trusted: TrustedDevice[]
  transfers: TransferState[]
  controlPort: number
}

export interface SendResult {
  ok: boolean
  error?: string
}

export interface RespondResult {
  ok: boolean
  error?: 'wrong_pin' | 'expired' | 'not_found'
}

export interface PickedFile {
  path: string
  name: string
  size: number
}

export interface LandropApi {
  getState(): Promise<AppState>
  updateSettings(patch: Partial<Settings>): Promise<Settings>
  pickFiles(): Promise<PickedFile[]>
  pickFolder(): Promise<PickedFile[]>
  chooseDownloadDir(): Promise<string | null>
  pathForFile(file: File): string
  sendFiles(deviceId: string, paths: string[], opts: { pin?: string }): Promise<SendResult>
  respondIncoming(requestId: string, accept: boolean, pin?: string): Promise<RespondResult>
  trustDevice(deviceId: string): Promise<void>
  revokeTrusted(deviceId: string): Promise<void>
  refreshDevices(): Promise<boolean>
  clearHistory(): Promise<void>
  openPath(p: string): Promise<void>
  openDownloadDir(): Promise<void>
  showInFolder(p: string): Promise<void>
  copyText(text: string): Promise<boolean>
  onDevices(cb: (devices: DeviceInfo[]) => void): () => void
  onTransfer(cb: (t: TransferState) => void): () => void
  onIncoming(cb: (r: IncomingRequest) => void): () => void
  onIncomingResolved(cb: (p: { requestId: string; accepted: boolean }) => void): () => void
  onHistory(cb: (h: HistoryItem[]) => void): () => void
  onSettings(cb: (s: Settings) => void): () => void
  onSelf(cb: (s: SelfInfo) => void): () => void
  onTrusted(cb: (t: TrustedDevice[]) => void): () => void
}