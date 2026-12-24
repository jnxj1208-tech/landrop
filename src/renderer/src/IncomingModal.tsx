import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, KeyRound, ShieldCheck, X } from 'lucide-react'
import type { IncomingRequest, RespondResult, Settings } from '@shared/types'
import { useI18n } from './i18n'
import { Avatar, FileTypeIcon, PlatformBadge, Spinner } from './components'
import { formatBytes } from './format'

interface Props {
  req: IncomingRequest
  settings: Settings
  onRespond: (requestId: string, accept: boolean, pin?: string) => Promise<RespondResult>
  onAutoAcceptChange: (v: boolean) => void
}

export function IncomingModal({ req, settings, onRespond, onAutoAcceptChange }: Props): React.JSX.Element {
  const { t } = useI18n()
  const [pin, setPin] = useState('')
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState<'accept' | 'decline' | null>(null)
  const [now, setNow] = useState(Date.now())
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    if (req.hasPin) inputRef.current?.focus()
  }, [req.hasPin, req.requestId])

  const remaining = Math.max(0, Math.ceil((req.expiresAt - now) / 1000))
  const mmss = useMemo(() => {
    const m = Math.floor(remaining / 60)
    const s = remaining % 60
    return `${m}:${String(s).padStart(2, '0')}`
  }, [remaining])

  const accept = async (): Promise<void> => {
    if (busy) return
    if (req.hasPin && pin.length !== 4) {
      setError(true)
      inputRef.current?.focus()
      return
    }
    setBusy('accept')
    const res = await onRespond(req.requestId, true, req.hasPin ? pin : undefined)
    if (!res.ok) {
      setError(true)
      setPin('')
      setBusy(null)
      inputRef.current?.focus()
    }
  }

  const decline = async (): Promise<void> => {
    if (busy) return
    setBusy('decline')
    await onRespond(req.requestId, false)
    setBusy(null)
  }

  const total = req.totalSize || req.files.reduce((a, f) => a + f.size, 0)

  return (
    <div className="modal-overlay">
      <div className="modal incoming-modal" role="dialog" aria-modal="true">
        <div className="incoming-head">
          <div>
            <h2>{t('incoming.title')}</h2>
            <p className="subtitle">{t('incoming.subtitle', { name: req.fromName })}</p>
          </div>
          <span className={'expire-pill' + (remaining <= 15 ? ' urgent' : '')}>{t('incoming.expires', { t: mmss })}</span>
        </div>

        <div className="incoming-sender">
          <Avatar name={req.fromName} size={52} />
          <div className="incoming-sender-info">
            <div className="row gap-8">
              <strong className="big-name">{req.fromName}</strong>
              <PlatformBadge platform={req.fromPlatform} />
              {req.trusted ? (
                <span className="badge badge-green">
                  <ShieldCheck size={12} /> {t('common.trustedDevice')}
                </span>
              ) : null}
            </div>
            <span className="muted mono">{req.fromIp || '—'}</span>
          </div>
          <div className="incoming-total">
            <span className="muted small">{t('incoming.totalSize')}</span>
            <strong>{formatBytes(total)}</strong>
          </div>
        </div>

        <ul className="incoming-files">
          {req.files.slice(0, 8).map((f, i) => (
            <li key={i}>
              <FileTypeIcon name={f.name} size={18} />
              <span className="ellipsis">{f.name}</span>
              <span className="muted">{formatBytes(f.size)}</span>
            </li>
          ))}
          {req.files.length > 8 ? <li className="muted more">+{req.files.length - 8}</li> : null}
        </ul>

        {req.hasPin ? (
          <div className="pin-block">
            <p className="pin-label">{t('incoming.enterPin', { name: req.fromName })}</p>
            <div className={'pin-box' + (error ? ' shake' : '')}>
              <input
                ref={inputRef}
                className="pin-input"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={4}
                value={pin}
                placeholder="••••"
                onChange={(e) => {
                  const v = e.target.value.replace(/\D/g, '').slice(0, 4)
                  setPin(v)
                  if (error) setError(false)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void accept()
                }}
                aria-label="PIN"
              />
              <KeyRound size={18} className="pin-ico" />
            </div>
            {error ? <p className="pin-error">{t('incoming.pinError')}</p> : null}
          </div>
        ) : null}

        <label className="check-line">
          <input
            type="checkbox"
            checked={settings.autoAcceptTrusted}
            onChange={(e) => onAutoAcceptChange(e.target.checked)}
          />
          <span>{t('incoming.autoAccept')}</span>
        </label>

        <div className="incoming-actions">
          <button type="button" className="btn btn-ghost btn-danger grow" disabled={busy !== null} onClick={() => void decline()}>
            {busy === 'decline' ? <Spinner dark size={16} /> : <X size={16} />} {t('incoming.decline')}
          </button>
          <button type="button" className="btn btn-primary grow" disabled={busy !== null || remaining <= 0} onClick={() => void accept()}>
            {busy === 'accept' ? <Spinner size={16} /> : <Check size={16} />}{' '}
            {busy === 'accept' ? t('incoming.sending') : t('incoming.accept')}
          </button>
        </div>
        <p className="incoming-foot muted small">{t('incoming.footer', { dir: settings.downloadDir })}</p>
      </div>
    </div>
  )
}