import type { Lang } from '@shared/types'

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '0 B'
  if (n < 1024) return `${Math.round(n)} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let v = n
  let i = -1
  do {
    v /= 1024
    i += 1
  } while (v >= 1024 && i < units.length - 1)
  return `${v >= 100 ? v.toFixed(0) : v.toFixed(1)} ${units[i]}`
}

export function formatSpeed(bytesPerSec: number): string {
  if (!bytesPerSec || bytesPerSec < 1) return ''
  return `${formatBytes(bytesPerSec)}/s`
}

export function platformLabel(p: string): string {
  switch (p) {
    case 'darwin':
      return 'macOS'
    case 'win32':
      return 'Windows'
    case 'linux':
      return 'Linux'
    case 'ios':
      return 'iOS'
    case 'android':
      return 'Android'
    default:
      return p ? p.charAt(0).toUpperCase() + p.slice(1) : 'Unknown'
  }
}

export type FileKind = 'image' | 'video' | 'audio' | 'archive' | 'doc' | 'sheet' | 'slides' | 'file'

export function fileKind(name: string): FileKind {
  const ext = (name.split('.').pop() || '').toLowerCase()
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'heic', 'tiff'].includes(ext)) return 'image'
  if (['mp4', 'mov', 'mkv', 'avi', 'webm', 'm4v'].includes(ext)) return 'video'
  if (['mp3', 'wav', 'flac', 'aac', 'm4a', 'ogg'].includes(ext)) return 'audio'
  if (['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz'].includes(ext)) return 'archive'
  if (['pdf', 'doc', 'docx', 'txt', 'md', 'rtf', 'pages'].includes(ext)) return 'doc'
  if (['xls', 'xlsx', 'csv', 'numbers'].includes(ext)) return 'sheet'
  if (['ppt', 'pptx', 'key'].includes(ext)) return 'slides'
  return 'file'
}

const pad = (n: number): string => String(n).padStart(2, '0')

function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

/** "Today, 10:24" / "Yesterday, 18:12" / "Dec 24, 09:14"（按界面语言本地化） */
export function formatDateTime(ts: number, lang: Lang, t: (k: 'time.today' | 'time.yesterday', v?: Record<string, string | number>) => string): string {
  const d = new Date(ts)
  const now = new Date()
  const yest = new Date(now.getTime() - 86400000)
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`
  if (isSameDay(d, now)) return `${t('time.today')}, ${time}`
  if (isSameDay(d, yest)) return `${t('time.yesterday')}, ${time}`
  try {
    const loc = lang === 'zh-CN' ? 'zh-CN' : lang === 'zh-TW' ? 'zh-TW' : 'en-US'
    const date = new Intl.DateTimeFormat(loc, { month: 'short', day: 'numeric' }).format(d)
    return `${date}, ${time}`
  } catch {
    return `${d.getMonth() + 1}/${d.getDate()} ${time}`
  }
}

export function formatRelative(ts: number, lang: Lang): string {
  const diff = Date.now() - ts
  if (diff < 60_000) return lang === 'en' ? 'just now' : lang === 'zh-TW' ? '剛剛' : '刚刚'
  if (diff < 3_600_000) {
    const n = Math.floor(diff / 60_000)
    return lang === 'en' ? `${n} min ago` : lang === 'zh-TW' ? `${n} 分鐘前` : `${n} 分钟前`
  }
  if (diff < 86_400_000) {
    const n = Math.floor(diff / 3_600_000)
    return lang === 'en' ? `${n} h ago` : lang === 'zh-TW' ? `${n} 小時前` : `${n} 小时前`
  }
  const d = new Date(ts)
  return `${d.getMonth() + 1}/${d.getDate()}`
}

export function randomPin(): string {
  return String(Math.floor(1000 + Math.random() * 9000))
}

export function isMac(platform: string): boolean {
  return platform === 'darwin'
}

export function isMobile(platform: string): boolean {
  return platform === 'ios' || platform === 'android'
}

export function divider(a: string, b: string): string {
  const x = a.toLowerCase()
  const y = b.toLowerCase()
  if (isMac(x)) return y === 'win32' ? 'win32' : x
  return x
}