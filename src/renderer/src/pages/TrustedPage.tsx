import { Check, Fingerprint, ShieldCheck, UserX } from 'lucide-react'
import type { AppState } from '@shared/types'
import { useI18n } from '../i18n'
import { Avatar, PlatformBadge } from '../components'
import { formatRelative } from '../format'
import type { Page } from '../App'

interface Props {
  state: AppState
  toast: (kind: 'info' | 'success' | 'error', text: string) => void
  go: (p: Page) => void
}

export function TrustedPage({ state, toast, go }: Props): React.JSX.Element {
  const { t, lang } = useI18n()
  const { trusted, self } = state

  const revoke = async (id: string, name: string): Promise<void> => {
    await window.landrop.revokeTrusted(id)
    toast('info', t('toast.revoked', { name }))
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{t('trusted.title')}</h1>
          <p className="subtitle">{t('trusted.subtitle')}</p>
        </div>
      </div>

      <div className="trusted-grid">
        <div className="card list-card">
          <div className="card-head">
            <h3>{t('trusted.listTitle')}</h3>
            <span className="badge badge-green">{t('trusted.count', { n: trusted.length })}</span>
          </div>
          {trusted.length === 0 ? (
            <div className="empty-inline">
              <p className="empty-title">{t('trusted.none')}</p>
              <p className="muted small">{t('trusted.noneHint')}</p>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => go('devices')}>
                {t('trusted.goDevices')}
              </button>
            </div>
          ) : (
            <ul className="trusted-list">
              {trusted.map((d) => (
                <li key={d.id}>
                  <Avatar name={d.name} size={44} />
                  <div className="grow">
                    <div className="row gap-8">
                      <strong>{d.name}</strong>
                      <PlatformBadge platform={d.platform} />
                    </div>
                    <div className="muted small mono">
                      {d.fingerprint} · {formatRelative(d.lastConnected, lang)}
                    </div>
                  </div>
                  <button type="button" className="btn btn-danger-ghost btn-sm" onClick={() => void revoke(d.id, d.name)}>
                    <UserX size={14} /> {t('trusted.revoke')}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="trusted-side">
          <div className="card security-card">
            <span className="security-ico">
              <ShieldCheck size={26} />
            </span>
            <h3>{t('trusted.securityTitle')}</h3>
            <p>{t('trusted.securityDesc')}</p>
            <ul>
              <li>
                <Check size={15} /> {t('trusted.sec1')}
              </li>
              <li>
                <Check size={15} /> {t('trusted.sec2')}
              </li>
              <li>
                <Check size={15} /> {t('trusted.sec3')}
              </li>
            </ul>
          </div>

          <div className="card finger-card">
            <div className="row gap-10">
              <Fingerprint size={18} className="accent" />
              <strong>{t('trusted.myDevice')}</strong>
            </div>
            <div className="fingerprint mono">{self.fingerprint}</div>
            <p className="muted small">{t('trusted.fingerprintHint')}</p>
          </div>
        </div>
      </div>
    </div>
  )
}