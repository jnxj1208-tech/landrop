import { useMemo } from 'react'
import { ArrowDown, ArrowUp, Check, FolderOpen } from 'lucide-react'
import type { AppState, TransferState } from '@shared/types'
import { useI18n } from '../i18n'
import { FileTypeIcon, ProgressBar } from '../components'
import { formatBytes, formatSpeed } from '../format'

interface Props {
  state: AppState
}

function transferProgress(tr: TransferState): number {
  const total = tr.files.reduce((a, f) => a + f.size, 0)
  const done = tr.files.reduce((a, f) => a + Math.min(f.transferred || 0, f.size || 0), 0)
  if (tr.status === 'completed') return 100
  return total > 0 ? Math.min(100, (done / total) * 100) : 0
}

export function Transfers({ state }: Props): React.JSX.Element {
  const { t, lang } = useI18n()
  const { transfers, history } = state

  const active = useMemo(
    () => transfers.filter((x) => x.status === 'active' || x.status === 'requesting' || x.status === 'failed' || x.status === 'declined'),
    [transfers]
  )

  const startOfDay = useMemo(() => {
    const d = new Date()
    d.setHours(0, 0, 0, 0)
    return d.getTime()
  }, [])

  const doneToday = useMemo(
    () => history.filter((h) => h.date >= startOfDay && h.status === 'completed'),
    [history, startOfDay]
  )
  const doneTodayBytes = doneToday.reduce((a, h) => a + h.size, 0)

  const statusText = (tr: TransferState): string => {
    switch (tr.status) {
      case 'requesting':
        return lang === 'en' ? 'Requesting…' : lang === 'zh-TW' ? '正在傳送請求…' : '正在发送请求…'
      case 'declined':
        return t('transfers.declined')
      case 'failed':
        return t('transfers.failed')
      case 'completed':
        return t('transfers.completed')
      default:
        return t('transfers.inProgress')
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{t('transfers.title')}</h1>
          <p className="subtitle">{t('transfers.subtitle')}</p>
        </div>
      </div>

      <div className="stats-row">
        <div className="card stat-card">
          <span className="muted small">{t('transfers.activeNow')}</span>
          <strong>{active.filter((a) => a.status === 'active' || a.status === 'requesting').length}</strong>
        </div>
        <div className="card stat-card">
          <span className="muted small">{t('transfers.completedToday')}</span>
          <strong>{doneToday.length}</strong>
        </div>
        <div className="card stat-card">
          <span className="muted small">{t('transfers.transferred')}</span>
          <strong>
            {formatBytes(doneTodayBytes).split(' ')[0]} <em>{formatBytes(doneTodayBytes).split(' ')[1]}</em>
          </strong>
        </div>
      </div>

      {active.length === 0 && doneToday.length === 0 ? (
        <div className="card empty-card big">
          <p className="empty-title">{t('transfers.emptyTitle')}</p>
          <p className="muted">{t('transfers.emptyHint')}</p>
        </div>
      ) : null}

      {active.length > 0 ? (
        <>
          <div className="section-head">
            <h3>{t('transfers.inProgress')}</h3>
          </div>
          <div className="tr-list">
            {active.map((tr) => {
              const cur = tr.files[Math.min(tr.fileIndex, tr.files.length - 1)] || { name: '', size: 0, transferred: 0 }
              const pct = transferProgress(tr)
              const running = tr.status === 'active' || tr.status === 'requesting'
              return (
                <div key={tr.id} className="card tr-card fade-in">
                  <div className="row between gap-12">
                    <div className="row gap-12 grow ellipsis">
                      <FileTypeIcon name={cur.name} size={20} />
                      <div className="grow ellipsis">
                        <div className="tr-name ellipsis">{cur.name}</div>
                        <div className="muted small row gap-6">
                          {tr.direction === 'sent' ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
                          <span>{tr.deviceName}</span>
                          {tr.files.length > 1 ? (
                            <span>
                              · {tr.fileIndex + 1}/{tr.files.length}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </div>
                    <div className="row gap-10">
                      {tr.status === 'active' ? <span className="tr-pct">{Math.round(pct)}%</span> : null}
                      <span
                        className={
                          'badge ' +
                          (tr.status === 'failed' || tr.status === 'declined' ? 'badge-red' : tr.status === 'active' ? 'badge-blue' : 'badge-gray')
                        }
                      >
                        {tr.status === 'active' ? `${formatBytes(tr.speed)}/s` : statusText(tr)}
                      </span>
                    </div>
                  </div>
                  {running ? (
                    <div className={'tr-progress' + (tr.status === 'requesting' ? ' indeterminate' : '')}>
                      <ProgressBar value={tr.status === 'requesting' ? 100 : pct} />
                    </div>
                  ) : null}
                  <div className="row between muted small">
                    <span>
                      {tr.status === 'active'
                        ? formatSpeed(tr.speed)
                        : tr.status === 'requesting'
                          ? t('transfers.waitingAccept')
                          : tr.error || statusText(tr)}
                    </span>
                    <span>{tr.status === 'active' && tr.etaSec != null ? t('transfers.eta', { s: tr.etaSec }) : ''}</span>
                  </div>
                </div>
              )
            })}
          </div>
        </>
      ) : null}

      {doneToday.length > 0 ? (
        <>
          <div className="section-head">
            <h3>{t('transfers.completed')}</h3>
          </div>
          <ul className="done-list">
            {doneToday.slice(0, 8).map((h) => (
              <li key={h.id} className="card done-row fade-in">
                <span className="done-check">
                  <Check size={14} />
                </span>
                <FileTypeIcon name={h.name} size={18} />
                <div className="grow ellipsis">
                  <div className="ellipsis">{h.name}</div>
                  <div className="muted small">
                    {h.deviceName} · {formatBytes(h.size)}
                  </div>
                </div>
                <button type="button" className="link" onClick={() => void window.landrop.showInFolder(h.path || '')}>
                  <FolderOpen size={15} /> {t('transfers.openFolder')}
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  )
}