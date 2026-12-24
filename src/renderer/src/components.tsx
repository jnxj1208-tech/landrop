import type { ReactNode } from 'react'
import {
  Check,
  File,
  FileArchive,
  FileImage,
  FileSpreadsheet,
  FileText,
  Film,
  Laptop,
  Monitor,
  Music,
  Presentation,
  Smartphone
} from 'lucide-react'
import { fileKind, platformLabel, isMac, isMobile } from './format'

export function Spinner({ dark = false, size = 18 }: { dark?: boolean; size?: number }): React.JSX.Element {
  return (
    <span
      className={'spinner' + (dark ? ' dark' : '')}
      style={{ width: size, height: size, borderWidth: Math.max(2, Math.round(size / 7)) }}
    />
  )
}

export function PlatformIcon({ platform, size = 14 }: { platform: string; size?: number }): React.JSX.Element {
  if (isMac(platform)) return <Laptop size={size} />
  if (isMobile(platform)) return <Smartphone size={size} />
  return <Monitor size={size} />
}

export function PlatformBadge({ platform }: { platform: string }): React.JSX.Element {
  return (
    <span className="badge badge-blue">
      <PlatformIcon platform={platform} size={12} />
      {platformLabel(platform)}
    </span>
  )
}

export function Avatar({ name, size = 46 }: { name: string; size?: number }): React.JSX.Element {
  const letter = (name || '?').trim().charAt(0).toUpperCase()
  return (
    <div className="avatar" style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}>
      {letter}
      <i className="avatar-dot" />
    </div>
  )
}

export function FileTypeIcon({ name, size = 20 }: { name: string; size?: number }): React.JSX.Element {
  const kind = fileKind(name)
  const Icon =
    kind === 'image'
      ? FileImage
      : kind === 'video'
        ? Film
        : kind === 'audio'
          ? Music
          : kind === 'archive'
            ? FileArchive
            : kind === 'doc'
              ? FileText
              : kind === 'sheet'
                ? FileSpreadsheet
                : kind === 'slides'
                  ? Presentation
                  : File
  return (
    <span className={`file-ico file-ico-${kind}`}>
      <Icon size={size} />
    </span>
  )
}

export function Switch({
  checked,
  onChange
}: {
  checked: boolean
  onChange: (v: boolean) => void
}): React.JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className={'switch' + (checked ? ' on' : '')}
      onClick={() => onChange(!checked)}
    >
      <span className="knob" />
    </button>
  )
}

export interface SegOption<T extends string> {
  value: T
  label: string
  icon?: ReactNode
}

export function Segmented<T extends string>({
  value,
  options,
  onChange
}: {
  value: T
  options: SegOption<T>[]
  onChange: (v: T) => void
}): React.JSX.Element {
  return (
    <div className="seg" role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={o.value === value}
          className={o.value === value ? 'active' : ''}
          onClick={() => onChange(o.value)}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function ProgressBar({ value }: { value: number }): React.JSX.Element {
  const pct = Math.max(0, Math.min(100, value))
  return (
    <div className="progress" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <i style={{ width: `${pct}%` }} />
    </div>
  )
}

/** 扫描设备的雷达动画 */
export function Radar({ text }: { text: string }): React.JSX.Element {
  return (
    <div className="radar-wrap">
      <div className="radar">
        <span className="ring r1" />
        <span className="ring r2" />
        <span className="ring r3" />
        <span className="radar-dot" />
        <span className="radar-sweep" />
      </div>
      <p className="radar-text">{text}</p>
    </div>
  )
}

export function BootSplash({ text }: { text: string }): React.JSX.Element {
  return (
    <div className="splash">
      <div className="splash-logo">
        <span className="pulse-ring p1" />
        <span className="pulse-ring p2" />
        <span className="pulse-ring p3" />
        <span className="splash-mark">
          <svg width="46" height="46" viewBox="0 0 48 48" fill="none">
            <path d="M10 27c0-8 6-14 14-14s14 6 14 14" stroke="#fff" strokeWidth="4" strokeLinecap="round" />
            <path d="M17 30c0-4 3-7 7-7s7 3 7 7" stroke="#fff" strokeWidth="4" strokeLinecap="round" />
            <circle cx="24" cy="34" r="3.2" fill="#fff" />
          </svg>
        </span>
      </div>
      <h1 className="splash-title">LanDrop</h1>
      <p className="splash-sub">
        <Spinner size={14} /> {text}
      </p>
      <div className="splash-bar">
        <i />
      </div>
    </div>
  )
}

export interface ToastItem {
  id: string
  kind: 'info' | 'success' | 'error'
  text: string
}

export function Toasts({ items, onDismiss }: { items: ToastItem[]; onDismiss: (id: string) => void }): React.JSX.Element {
  return (
    <div className="toast-wrap">
      {items.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`} onClick={() => onDismiss(t.id)}>
          {t.kind === 'success' ? <Check size={16} /> : null}
          <span>{t.text}</span>
        </div>
      ))}
    </div>
  )
}