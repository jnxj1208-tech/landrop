import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, FolderOpen, Search, Trash2 } from 'lucide-react'
import type { AppState, HistoryItem } from '@shared/types'
import { useI18n } from '../i18n'
import { FileTypeIcon, Segmented } from '../components'
import { formatBytes, formatDateTime } from '../format'

interface Props {
  state: AppState
  toast: (kind: 'info' | 'success' | 'error', text: string) => void
}

type Tab = 'all' | 'sent' | 'received'

export function HistoryPage({ state, toast }: Props): React.JSX.Element {
  const { t, lang } = useI18n()
  const [tab, setTab] = useState<Tab>('all')
  const [query, setQuery] = useState('')

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    return state.history.filter((h) => {
      if (tab !== 'all' && h.direction !== tab) return false
      if (q && !h.name.toLowerCase().includes(q) && !h.deviceName.toLowerCase().includes(q)) return false
      return true
    })
  }, [state.history, tab, query])

  const statusBadge = (h: HistoryItem): React.JSX.Element => {
    if (h.status === 'completed') return <span className="badge badge-green">{t('history.completed')}</span>
    if (h.status === 'declined') return <span className="badge badge-amber">{t('history.declined')}</span>
    return <span className="badge badge-red">{t('history.failed')}</span>
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{t('history.title')}</h1>
          <p className="subtitle">{t('history.subtitle')}</p>
        </div>
        <button
          type="button"
          className="btn btn-danger-ghost"
          disabled={state.history.length === 0}
          onClick={() => {
            void window.landrop.clearHistory()
            toast('info', t('toast.historyCleared'))
          }}
        >
          <Trash2 size={15} /> {t('history.clear')}
        </button>
      </div>

      <div className="history-toolbar">
        <div className="seg-fit">
          <Segmented<Tab>
            value={tab}
            onChange={setTab}
            options={[
              { value: 'all', label: t('history.all') },
              { value: 'sent', label: t('history.sent') },
              { value: 'received', label: t('history.received') }
            ]}
          />
        </div>
        <div className="search-box grow">
          <Search size={16} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('history.searchPlaceholder')} />
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="card empty-card big">
          <p className="empty-title">{t('history.emptyTitle')}</p>
          <p className="muted">{t('history.emptyHint')}</p>
        </div>
      ) : (
        <div className="card table-card">
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th>{t('history.colFile')}</th>
                  <th>{t('history.colDirection')}</th>
                  <th>{t('history.colDevice')}</th>
                  <th>{t('history.colSize')}</th>
                  <th>{t('history.colDate')}</th>
                  <th>{t('history.colStatus')}</th>
                  <th className="right">{t('history.colActions')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 200).map((h) => (
                  <tr key={h.id}>
                    <td>
                      <div className="row gap-10">
                        <FileTypeIcon name={h.name} size={17} />
                        <span className="cell-name ellipsis">{h.name}</span>
                      </div>
                    </td>
                    <td>
                      {h.direction === 'sent' ? (
                        <span className="badge badge-blue">
                          <ArrowUp size={12} /> {t('history.sent')}
                        </span>
                      ) : (
                        <span className="badge badge-green">
                          <ArrowDown size={12} /> {t('history.received')}
                        </span>
                      )}
                    </td>
                    <td>{h.deviceName}</td>
                    <td className="nowrap">{formatBytes(h.size)}</td>
                    <td className="nowrap muted">{formatDateTime(h.date, lang, t)}</td>
                    <td>{statusBadge(h)}</td>
                    <td className="right">
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => void window.landrop.showInFolder(h.path || '')}>
                        <FolderOpen size={14} /> {t('history.openLocation')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <p className="muted small foot-note">{t('history.showing', { n: rows.length, total: state.history.length })}</p>
    </div>
  )
}