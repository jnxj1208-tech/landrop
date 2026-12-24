import { app } from 'electron'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import type { HistoryItem, Settings, TrustedDevice } from '@shared/types'

interface StoreData {
  settings: Settings
  history: HistoryItem[]
  trusted: TrustedDevice[]
}

let data: StoreData | null = null
let filePath = ''
let saveTimer: NodeJS.Timeout | null = null

function randomUid(): string {
  return crypto.randomBytes(6).toString('hex').toUpperCase()
}

function defaults(): StoreData {
  const settings: Settings = {
    uid: randomUid(),
    deviceName: (os.hostname() || 'LanDrop Device').replace(/\.local$/i, ''),
    downloadDir: path.join(app.getPath('downloads'), 'LanDrop'),
    port: 53317,
    discoverable: 'everyone',
    autoAcceptTrusted: true,
    notifications: true,
    launchAtStartup: false,
    minimizeToTray: true,
    theme: 'system',
    language: 'zh-CN',
    controlApi: true,
    controlToken: crypto.randomBytes(24).toString('hex')
  }
  return { settings, history: [], trusted: [] }
}

export function initStore(): void {
  filePath = path.join(app.getPath('userData'), 'landrop-data.json')
  const d = defaults()
  let loaded: Partial<StoreData> | null = null
  try {
    loaded = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<StoreData>
  } catch {
    loaded = null
  }
  data = {
    settings: {
      ...d.settings,
      ...(loaded?.settings || {}),
      uid: loaded?.settings?.uid || d.settings.uid,
      controlToken: loaded?.settings?.controlToken || d.settings.controlToken
    },
    history: Array.isArray(loaded?.history) ? (loaded!.history as HistoryItem[]) : [],
    trusted: Array.isArray(loaded?.trusted) ? (loaded!.trusted as TrustedDevice[]) : []
  }
  flush()
}

export function flush(): void {
  if (!data) return
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8')
  } catch (e) {
    console.error('[store] failed to save', e)
  }
}

function scheduleSave(): void {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    saveTimer = null
    flush()
  }, 300)
}

export function getSettings(): Settings {
  return data!.settings
}

export function patchSettings(patch: Partial<Settings>): Settings {
  const cur = data!.settings
  data!.settings = {
    ...cur,
    ...patch,
    uid: cur.uid,
    port: clampPort(patch.port ?? cur.port)
  }
  scheduleSave()
  return data!.settings
}

function clampPort(p: number): number {
  const n = Math.round(Number(p) || 0)
  if (Number.isNaN(n) || n < 1024 || n > 65535) return 53317
  return n
}

export function getHistory(): HistoryItem[] {
  return data!.history
}

export function addHistory(item: HistoryItem): HistoryItem[] {
  data!.history.unshift(item)
  data!.history = data!.history.slice(0, 500)
  scheduleSave()
  return data!.history
}

export function clearHistory(): HistoryItem[] {
  data!.history = []
  scheduleSave()
  return data!.history
}

export function getTrusted(): TrustedDevice[] {
  return data!.trusted
}

export function isTrusted(id: string): boolean {
  return data!.trusted.some((t) => t.id === id)
}

export function addTrusted(t: TrustedDevice): TrustedDevice[] {
  if (!isTrusted(t.id)) data!.trusted.unshift(t)
  else data!.trusted = data!.trusted.map((x) => (x.id === t.id ? { ...x, ...t } : x))
  scheduleSave()
  return data!.trusted
}

export function removeTrusted(id: string): TrustedDevice[] {
  data!.trusted = data!.trusted.filter((t) => t.id !== id)
  scheduleSave()
  return data!.trusted
}

export function fingerprintOf(uid: string): string {
  return (uid.toUpperCase().match(/.{1,4}/g) || [uid]).join(' · ')
}