import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, CloudUpload, FilePlus2, FolderPlus, KeyRound, Send, Wifi, X } from 'lucide-react'
import type { AppState, PickedFile } from '@shared/types'
import { useI18n } from '../i18n'
import { Avatar, FileTypeIcon, PlatformBadge, PlatformIcon, Radar, Spinner, Switch } from '../components'
import { formatBytes, randomPin } from '../format'
import type { Page } from '../App'

interface Props {
  state: AppState
  go: (p: Page) => void
  toast: (kind: 'info' | 'success' | 'error', text: string) => void
}

export function Home({ state, go, toast }: Props): React.JSX.Element {
  const { t } = useI18n()
  const { devices, self, settings, history } = state
  const [queue, setQueue] = useState<PickedFile[]>([])
  const [targetId, setTargetId] = useState('')
  const [pinOn, setPinOn] = useState(false)
  const [pin, setPin] = useState(randomPin())
  const [dragOver, setDragOver] = useState(false)

  useEffect(() => {
    if (devices.length === 0) {
      if (targetId) setTargetId('')
      return
    }
    if (!devices.some((d) => d.id === targetId)) setTargetId(devices[0].id)
  }, [devices, targetId])

  const target = devices.find((d) => d.id === targetId) || null
  const total = useMemo(() => queue.reduce((a, f) => a + f.size, 0), [queue])

  const addFiles = (list: PickedFile[]): void => {
    if (list.length) setQueue((q) => [...q, ...list])
  }
  const pickFiles = async (): Promise<PickedFile[]> => {
    const list = await window.landrop.pickFiles()
    addFiles(list)
    return list
  }
  const pickFolder = async (): Promise<void> => {
    addFiles(await window.landrop.pickFolder())
  }

  const onDrop = (e: React.DragEvent): void => {
    e.preventDefault()
    setDragOver(false)
    const files = Array.from(e.dataTransfer.files || [])
    const items: PickedFile[] = []
    for (const f of files) {
      const p = window.landrop.pathForFile(f)
      if (p) items.push({ path: p, name: f.name, size: f.size })
    }
    if (items.length) addFiles(items)
    else toast('error', t('toast.noFiles'))
  }

  const send = (): void => {
    if (!target || queue.length === 0) return
    const devName = target.name
    const paths = queue.map((q) => q.path)
    void window.landrop
      .sendFiles(target.id, paths, { pin: pinOn ? pin : undefined })
      .then((res) => {
        if (!res.ok) {
          if (res.error === 'declined') toast('error', t('toast.sendDeclined', { name: devName }))
          else if (res.error === 'device_offline') toast('error', t('toast.deviceOffline'))
          else if (res.error === 'no_files') toast('error', t('toast.noFiles'))
          else toast('error', t('toast.sendFailed', { reason: res.error || 'unknown' }))
        }
      })
    toast('info', t('toast.sendStarted', { name: devName }))
    setQueue([])
    setPinOn(false)
    setPin(randomPin())
    go('transfers')
  }

  const visibleTitle = settings.discoverable === 'trusted' ? t('home.visibleHidden') : t('home.visibleTitle')
  const visibleHint = settings.discoverable === 'trusted' ? t('home.visibleHintHidden') : t('home.visibleHint')

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{t('home.title')}</h1>
          <p className="subtitle">{t('home.subtitle')}</p>
        </div>
        <div className="pill">
          <Wifi size={15} /> LAN · {self.ip}
        </div>
      </div>

      <div className="home-grid">
        <div className="home-main">
          <div
            className={'dropzone' + (dragOver ? ' over' : '')}
            onDragOver={(e) => {
              e.preventDefault()
              setDragOver(true)
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={onDrop}
          >
            <div className="drop-ico">
              <CloudUpload size={30} />
            </div>
            <h2>{t('home.dropTitle')}</h2>
            <p className="muted">{t('home.dropHint')}</p>
            <div className="row gap-12 center">
              <button type="button" className="btn btn-primary" onClick={() => void pickFiles()}>
                <FilePlus2 size={16} /> {t('home.sendFile')}
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => void pickFolder()}>
                <FolderPlus size={16} /> {t('home.sendFolder')}
              </button>
            </div>
          </div>

          {queue.length > 0 ? (
            <div className="card queue-card fade-in">
              <div className="card-head">
                <div>
                  <h3>{t('home.queueTitle')}</h3>
                  <span className="muted small">
                    {t('home.queueCount', { n: queue.length })} · {formatBytes(total)}
                  </span>
                </div>
                <button type="button" className="link danger" onClick={() => setQueue([])}>
                  {t('home.clearAll')}
                </button>
              </div>
              <ul className="queue-list">
                {queue.map((f, i) => (
                  <li key={`${f.path}-${i}`}>
                    <FileTypeIcon name={f.name} size={18} />
                    <span className="ellipsis grow">{f.name}</span>
                    <span className="muted small">{formatBytes(f.size)}</span>
                    <button
                      type="button"
                      className="icon-btn"
                      title={t('common.close')}
                      onClick={() => setQueue((q) => q.filter((_, idx) => idx !== i))}
                    >
                      <X size={15} />
                    </button>
                  </li>
                ))}
              </ul>
              <div className="queue-opts">
                <div className="opt-row">
                  <div className="row gap-10">
                    <KeyRound size={17} className="accent" />
                    <div>
                      <div className="opt-title">{t('home.pinProtection')}</div>
                      <div className="muted small">{t('home.pinHint')}</div>
                    </div>
                  </div>
                  <div className="row gap-12">
                    {pinOn ? <span className="pin-chip">{pin}</span> : null}
                    <Switch checked={pinOn} onChange={setPinOn} />
                  </div>
                </div>
                <div className="opt-col">
                  <span className="opt-title">{t('home.sendTo')}</span>
                  <div className="chips">
                    {devices.length === 0 ? (
                      <span className="muted small">{t('home.noDevicesShort')}</span>
                    ) : (
                      devices.map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          className={'device-chip' + (d.id === targetId ? ' active' : '')}
                          onClick={() => setTargetId(d.id)}
                        >
                          <span className="chip-ava">{(d.name || '?').charAt(0).toUpperCase()}</span>
                          <span className="ellipsis">{d.name}</span>
                          <PlatformIcon platform={d.platform} size={12} />
                        </button>
                      ))
                    )}
                  </div>
                </div>
                <button type="button" className="btn btn-primary btn-block" disabled={!target} onClick={send}>
                  <Send size={16} /> {t('home.sendBtn', { n: queue.length })}
                </button>
              </div>
            </div>
          ) : null}

          <div className="section-head">
            <h3>{t('home.nearbyDevices')}</h3>
            <button type="button" className="link" onClick={() => go('devices')}>
              {t('home.seeAll')} <ArrowRight size={14} />
            </button>
          </div>

          {devices.length === 0 ? (
            <div className="card scan-card">
              <Radar text={t('home.scanning')} />
            </div>
          ) : (
            <div className="dev-cards">
              {devices.slice(0, 3).map((d) => (
                <div key={d.id} className="card dev-card fade-in">
                  <div className="dev-card-top">
                    <Avatar name={d.name} size={44} />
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
                  <div className="row between">
                    {d.trusted ? (
                      <span className="badge badge-green">{t('common.trusted')}</span>
                    ) : (
                      <span className="muted small">{d.port}</span>
                    )}
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        setTargetId(d.id)
                        if (queue.length === 0) void pickFiles()
                      }}
                    >
                      <Send size={14} /> {t('common.sendFiles')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <aside className="home-side">
          <div className="card self-card">
            <div className="between">
              <span className="self-label">{t('home.thisDevice')}</span>
              <span className="badge badge-online">
                <i className="dot" />
                {t('common.online')}
              </span>
            </div>
            <div className="row gap-12">
              <Avatar name={self.name} size={46} />
              <div>
                <div className="self-name">{self.name}</div>
                <PlatformBadge platform={self.platform} />
              </div>
            </div>
            <div className="self-stats">
              <div>
                <span className="small">{t('home.ipAddress')}</span>
                <strong>{self.ip}</strong>
              </div>
              <div>
                <span className="small">{t('home.port')}</span>
                <strong>{self.port}</strong>
              </div>
            </div>
            <div className="self-foot">
              <span className="small">{t('home.discoverable')}</span>
              <strong>{visibleTitle}</strong>
            </div>
          </div>

          <div className="card vis-card">
            <div className="between">
              <span className="badge badge-green-dot">
                <i className="dot" />
                {visibleTitle}
              </span>
            </div>
            <p className="muted small">{visibleHint}</p>
            <div className="row between muted small mono">
              <span>{self.ip}</span>
              <span>:{self.port}</span>
            </div>
          </div>

          <div className="card recent-card">
            <div className="card-head">
              <h3>{t('home.recentTransfers')}</h3>
            </div>
            {history.length === 0 ? (
              <p className="muted small">{t('home.noRecent')}</p>
            ) : (
              <ul className="recent-list">
                {history.slice(0, 3).map((h) => (
                  <li key={h.id}>
                    <FileTypeIcon name={h.name} size={18} />
                    <div className="grow ellipsis">
                      <div className="ellipsis">{h.name}</div>
                      <span className="muted small">
                        {h.direction === 'sent' ? '↑' : '↓'} {h.deviceName}
                      </span>
                    </div>
                    <span className="muted small">{formatBytes(h.size)}</span>
                  </li>
                ))}
              </ul>
            )}
            <button type="button" className="link" onClick={() => go('history')}>
              {t('home.viewHistory')}
            </button>
          </div>
        </aside>
      </div>
    </div>
  )
}