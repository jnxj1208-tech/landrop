import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeftRight,
  Clock,
  Home as HomeIcon,
  MonitorSmartphone,
  Settings as SettingsIcon,
  ShieldCheck,
  Wifi
} from 'lucide-react'
import type { AppState, IncomingRequest, TransferState } from '@shared/types'
import { I18nProvider, guessLang, useI18n } from './i18n'
import { Avatar, BootSplash, Toasts, type ToastItem } from './components'
import { IncomingModal } from './IncomingModal'
import { Home } from './pages/Home'
import { Devices } from './pages/Devices'
import { Transfers } from './pages/Transfers'
import { HistoryPage } from './pages/HistoryPage'
import { TrustedPage } from './pages/TrustedPage'
import { SettingsPage } from './pages/SettingsPage'

export type Page = 'home' | 'devices' | 'transfers' | 'history' | 'trusted' | 'settings'

function upsertTransfer(list: TransferState[], t: TransferState): TransferState[] {
  const idx = list.findIndex((x) => x.id === t.id)
  const next = idx >= 0 ? list.map((x) => (x.id === t.id ? t : x)) : [t, ...list]
  return next.sort((a, b) => b.createdAt - a.createdAt).slice(0, 60)
}

export default function App(): React.JSX.Element {
  const [state, setState] = useState<AppState | null>(null)
  const [page, setPage] = useState<Page>('home')
  const [incoming, setIncoming] = useState<IncomingRequest[]>([])
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const toastSeq = useRef(0)

  const toast = useCallback((kind: ToastItem['kind'], text: string): void => {
    toastSeq.current += 1
    const id = `t${Date.now()}-${toastSeq.current}`
    setToasts((q) => [...q.slice(-3), { id, kind, text }])
    setTimeout(() => setToasts((q) => q.filter((x) => x.id !== id)), 3800)
  }, [])

  const dismissToast = useCallback((id: string): void => {
    setToasts((q) => q.filter((x) => x.id !== id))
  }, [])

  useEffect(() => {
    let alive = true
    void window.landrop.getState().then((s) => {
      if (alive) setState(s)
    })
    const offs = [
      window.landrop.onDevices((devices) => setState((s) => (s ? { ...s, devices } : s))),
      window.landrop.onTransfer((tr) => setState((s) => (s ? { ...s, transfers: upsertTransfer(s.transfers, tr) } : s))),
      window.landrop.onIncoming((r) =>
        setIncoming((q) => (q.some((x) => x.requestId === r.requestId) ? q : [...q, r]))
      ),
      window.landrop.onIncomingResolved((p) => setIncoming((q) => q.filter((x) => x.requestId !== p.requestId))),
      window.landrop.onHistory((history) => setState((s) => (s ? { ...s, history } : s))),
      window.landrop.onSettings((settings) => setState((s) => (s ? { ...s, settings } : s))),
      window.landrop.onSelf((self) => setState((s) => (s ? { ...s, self } : s))),
      window.landrop.onTrusted((trusted) => setState((s) => (s ? { ...s, trusted } : s)))
    ]
    return () => {
      alive = false
      offs.forEach((off) => off())
    }
  }, [])

  // 主题：light / dark / system，跟随系统时监听系统配色变化
  const theme = state?.settings.theme ?? 'system'
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = (): void => {
      const resolved = theme === 'system' ? (mq.matches ? 'dark' : 'light') : theme
      document.documentElement.dataset.theme = resolved
      document.documentElement.style.colorScheme = resolved
    }
    apply()
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [theme])

  const lang = state?.settings.language ?? guessLang()
  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])

  return (
    <I18nProvider lang={lang}>
      {state ? (
        <Shell
          state={state}
          page={page}
          setPage={setPage}
          incoming={incoming}
          toast={toast}
          toasts={toasts}
          dismissToast={dismissToast}
        />
      ) : (
        <BootSplash text={lang === 'en' ? 'Starting LanDrop…' : lang === 'zh-TW' ? '正在啟動 LanDrop…' : '正在启动 LanDrop…'} />
      )}
    </I18nProvider>
  )
}

interface ShellProps {
  state: AppState
  page: Page
  setPage: (p: Page) => void
  incoming: IncomingRequest[]
  toast: (kind: ToastItem['kind'], text: string) => void
  toasts: ToastItem[]
  dismissToast: (id: string) => void
}

function Shell({ state, page, setPage, incoming, toast, toasts, dismissToast }: ShellProps): React.JSX.Element {
  const { t } = useI18n()
  const { settings, self, devices, transfers } = state
  const activeCount = useMemo(
    () => transfers.filter((x) => x.status === 'active' || x.status === 'requesting').length,
    [transfers]
  )

  const nav: { id: Page; label: string; icon: React.ReactNode; badge?: number }[] = [
    { id: 'home', label: t('nav.home'), icon: <HomeIcon size={18} /> },
    { id: 'devices', label: t('nav.devices'), icon: <MonitorSmartphone size={18} /> },
    { id: 'transfers', label: t('nav.transfers'), icon: <ArrowLeftRight size={18} />, badge: activeCount || undefined },
    { id: 'history', label: t('nav.history'), icon: <Clock size={18} /> },
    { id: 'trusted', label: t('nav.trusted'), icon: <ShieldCheck size={18} /> },
    { id: 'settings', label: t('nav.settings'), icon: <SettingsIcon size={18} /> }
  ]

  const visibleTitle = settings.discoverable === 'trusted' ? t('home.visibleHidden') : t('home.visibleTitle')

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="logo">
          <span className="logo-mark">
            <svg width="24" height="24" viewBox="0 0 48 48" fill="none">
              <path d="M10 27c0-8 6-14 14-14s14 6 14 14" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" />
              <path d="M17 30c0-4 3-7 7-7s7 3 7 7" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" />
              <circle cx="24" cy="34" r="3.4" fill="#fff" />
            </svg>
          </span>
          <div>
            <strong>LanDrop</strong>
            <small>Local file transfer</small>
          </div>
        </div>

        <nav className="nav">
          {nav.map((n) => (
            <button
              key={n.id}
              type="button"
              className={'nav-item' + (page === n.id ? ' active' : '')}
              onClick={() => setPage(n.id)}
            >
              {n.icon}
              <span className="grow">{n.label}</span>
              {n.badge ? <span className="nav-badge">{n.badge}</span> : null}
            </button>
          ))}
        </nav>

        <div className="side-spacer" />

        <div className="side-card">
          <div className="row gap-8">
            <i className="dot dot-green" />
            <strong>{visibleTitle}</strong>
          </div>
          <p>{settings.discoverable === 'trusted' ? t('home.visibleHintHidden') : t('home.visibleHint')}</p>
          <div className="row between side-card-foot">
            <span>{self.ip}</span>
            <span>:{self.port}</span>
          </div>
        </div>

        <button type="button" className="side-device" onClick={() => setPage('settings')}>
          <Avatar name={self.name} size={36} />
          <div className="grow ellipsis">
            <div className="ellipsis">{self.name}</div>
            <small>
              <Wifi size={11} /> {t('common.online')}
            </small>
          </div>
        </button>
      </aside>

      <main className="main">
        {page === 'home' ? <Home state={state} go={setPage} toast={toast} /> : null}
        {page === 'devices' ? <Devices state={state} go={setPage} toast={toast} /> : null}
        {page === 'transfers' ? <Transfers state={state} /> : null}
        {page === 'history' ? <HistoryPage state={state} toast={toast} /> : null}
        {page === 'trusted' ? <TrustedPage state={state} toast={toast} go={setPage} /> : null}
        {page === 'settings' ? <SettingsPage state={state} toast={toast} /> : null}
      </main>

      {incoming.length > 0 ? (
        <IncomingModal
          key={incoming[0].requestId}
          req={incoming[0]}
          settings={settings}
          onRespond={(requestId, accept, pin) => window.landrop.respondIncoming(requestId, accept, pin)}
          onAutoAcceptChange={(v) => void window.landrop.updateSettings({ autoAcceptTrusted: v })}
        />
      ) : null}

      <Toasts items={toasts} onDismiss={dismissToast} />
    </div>
  )
}