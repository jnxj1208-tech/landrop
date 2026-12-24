import { useMemo, useState } from 'react'
import { HelpCircle, RefreshCw, Search, Send, ShieldCheck, ShieldOff } from 'lucide-react'
import type { AppState } from '@shared/types'
import { useI18n } from '../i18n'
import { Avatar, PlatformBadge, Radar, Spinner } from '../components'
import type { Page } from '../App'

interface Props {
  state: AppState
  go: (p: Page) => void
  toast: (kind: 'info' | 'success' | 'error', text: string) => void
}

export function Devices({ state, toast, go }: Props): React.JSX.Element {
  const { t } = useI18n()
  const { devices } = state
  const [query, setQuery] = useState('')
  const [refreshing, setRefreshing] = useState(false)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return devices
    return devices.filter((d) => d.name.toLowerCase().includes(q) || d.ip.includes(q))
  }, [devices, query])

  const refresh = (): void => {
    if (refreshing) return
    setRefreshing(true)
    void window.landrop.refreshDevices()
    setTimeout(() => setRefreshing(false), 1200)
  }

  const sendTo = async (deviceId: string, name: string): Promise<void> => {
    const files = await window.landrop.pickFiles()
    if (files.length === 0) return
    toast('info', t('toast.sendStarted', { name }))
    go('transfers')
    const res = await window.landrop.sendFiles(
      deviceId,
      files.map((f) => f.path),
      {}
    )
    if (!res.ok) {
      if (res.error === 'declined') toast('error', t('toast.sendDeclined', { name }))
      else if (res.error === 'device_offline') toast('error', t('toast.deviceOffline'))
      else toast('error', t('toast.sendFailed', { reason: res.error || 'unknown' }))
    }
  }

  const trust = async (id: string, name: string, trusted: boolean): Promise<void> => {
    if (trusted) {
      await window.landrop.revokeTrusted(id)
      toast('info', t('toast.revoked', { name }))
    } else {
      await window.landrop.trustDevice(id)
      toast('success', t('toast.trusted', { name }))
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{t('devices.title')}</h1>
          <p className="subtitle">{t('devices.subtitle', { n: devices.length })}</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={refresh}>
          {refreshing ? <Spinner size={15} /> : <RefreshCw size={15} />} {t('common.refresh')}
        </button>
      </div>

      <div className="search-row">
        <div className="search-box">
          <Search size={16} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('devices.searchPlaceholder')}
          />
        </div>
      </div>

      {devices.length === 0 ? (
        <div className="card scan-card big">
          <Radar text={t('devices.emptyTitle')} />
          <p className="muted">{t('devices.emptyHint')}</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="card empty-card">
          <p className="muted">{t('devices.helpTitle')}</p>
        </div>
      ) : (
        <div className="dev-grid">
          {filtered.map((d) => (
            <div key={d.id} className="card dev-card fade-in">
              <div className="dev-card-top">
                <Avatar name={d.name} size={46} />
                <span className="badge badge-green-dot">
                  <i className="dot" />
                  {t('common.online')}
                </span>
              </div>
              <div className="dev-name">{d.name}</div>
              <div className="row gap-8 wrap">
                <PlatformBadge platform={d.platform} />
                <span className="muted small mono">{d.ip}</span>
              </div>
              <div className="dev-card-actions">
                <button type="button" className="btn btn-primary grow" onClick={() => void sendTo(d.id, d.name)}>
                  <Send size={15} /> {t('common.sendFiles')}
                </button>
                <button
                  type="button"
                  className={'btn btn-sm ' + (d.trusted ? 'btn-ghost' : 'btn-ghost')}
                  title={d.trusted ? t('devices.untrust') : t('common.trust')}
                  onClick={() => void trust(d.id, d.name, d.trusted)}
                >
                  {d.trusted ? <ShieldOff size={15} /> : <ShieldCheck size={15} />}
                </button>
              </div>
              <div className="row between muted small">
                {d.trusted ? (
                  <span className="badge badge-green">
                    <ShieldCheck size={12} /> {t('common.trusted')}
                  </span>
                ) : (
                  <span>:{d.port}</span>
                )}
                <button type="button" className="link small" onClick={() => void trust(d.id, d.name, d.trusted)}>
                  {d.trusted ? t('devices.untrust') : t('devices.trust')}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="card help-card">
        <span className="help-ico">
          <HelpCircle size={22} />
        </span>
        <div className="grow">
          <strong>{t('devices.helpTitle')}</strong>
          <p className="muted small">{t('devices.helpHint')}</p>
        </div>
        <button type="button" className="btn btn-ghost" onClick={refresh}>
          <RefreshCw size={15} /> {t('common.refresh')}
        </button>
      </div>
    </div>
  )
}