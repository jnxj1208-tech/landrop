import { useEffect, useState } from 'react'
import { Copy, FolderOpen, Globe, KeyRound, Laptop, Languages, Monitor, Moon, Sun, Terminal } from 'lucide-react'
import type { AppState, Lang, Settings, ThemeMode } from '@shared/types'
import { LANGS, useI18n } from '../i18n'
import { Segmented, Switch } from '../components'

interface Props {
  state: AppState
  toast: (kind: 'info' | 'success' | 'error', text: string) => void
}

export function SettingsPage({ state, toast }: Props): React.JSX.Element {
  const { t } = useI18n()
  const s = state.settings
  const [name, setName] = useState(s.deviceName)
  const [portText, setPortText] = useState(String(s.port))

  useEffect(() => {
    setName(s.deviceName)
    setPortText(String(s.port))
  }, [s.deviceName, s.port])

  const update = async (patch: Partial<Settings>, notify = false): Promise<void> => {
    await window.landrop.updateSettings(patch)
    if (notify) toast('success', t('toast.settingsSaved'))
  }

  const commitName = (): void => {
    const v = name.trim()
    if (!v) {
      setName(s.deviceName)
      return
    }
    if (v !== s.deviceName) void update({ deviceName: v }, true)
  }

  const commitPort = (): void => {
    const n = Number(portText)
    if (!Number.isInteger(n) || n < 1024 || n > 65535) {
      setPortText(String(s.port))
      return
    }
    if (n !== s.port) void update({ port: n }, true)
  }

  const browse = async (): Promise<void> => {
    const dir = await window.landrop.chooseDownloadDir()
    if (dir && dir !== s.downloadDir) void update({ downloadDir: dir }, true)
  }

  const controlPort = state.controlPort || 53318

  const copyToken = async (): Promise<void> => {
    try {
      await window.landrop.copyText(s.controlToken)
      toast('success', t('settings.copied'))
    } catch {
      toast('error', t('settings.copy'))
    }
  }

  const toggleRow = (
    title: string,
    hint: string,
    checked: boolean,
    onChange: (v: boolean) => void
  ): React.JSX.Element => (
    <div className="toggle-row">
      <div>
        <div className="opt-title">{title}</div>
        <div className="muted small">{hint}</div>
      </div>
      <Switch checked={checked} onChange={onChange} />
    </div>
  )

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{t('settings.title')}</h1>
          <p className="subtitle">{t('settings.subtitle')}</p>
        </div>
        <span className="muted small foot-note">{t('settings.autoSaved')}</span>
      </div>

      <div className="settings-grid">
        <div className="card form-card">
          <div className="card-head">
            <h3>{t('settings.thisDevice')}</h3>
          </div>

          <label className="field">
            <span>{t('settings.deviceName')}</span>
            <div className="input-ico">
              <Laptop size={16} />
              <input
                className="input"
                value={name}
                maxLength={40}
                onChange={(e) => setName(e.target.value)}
                onBlur={commitName}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                }}
              />
            </div>
          </label>

          <label className="field">
            <span>{t('settings.downloadFolder')}</span>
            <div className="input-row">
              <div className="input-ico grow">
                <FolderOpen size={16} />
                <input className="input" value={s.downloadDir} readOnly onClick={() => void window.landrop.openDownloadDir()} />
              </div>
              <button type="button" className="btn btn-soft" onClick={() => void browse()}>
                {t('common.browse')}
              </button>
            </div>
          </label>

          <label className="field">
            <span>{t('settings.port')}</span>
            <div className="input-ico">
              <Globe size={16} />
              <input
                className="input"
                inputMode="numeric"
                value={portText}
                onChange={(e) => setPortText(e.target.value.replace(/\D/g, '').slice(0, 5))}
                onBlur={commitPort}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                }}
              />
            </div>
            <span className="muted small">{t('settings.portHint')}</span>
          </label>

          <div className="field">
            <span>{t('settings.whoCanDiscover')}</span>
            <Segmented<'everyone' | 'trusted'>
              value={s.discoverable}
              onChange={(v) => void update({ discoverable: v })}
              options={[
                { value: 'everyone', label: t('settings.everyone') },
                { value: 'trusted', label: t('settings.trustedOnly') }
              ]}
            />
            <span className="muted small">{t('settings.trustedOnlyHint')}</span>
          </div>
        </div>

        <div className="settings-col">
          <div className="card form-card">
            <div className="card-head">
              <h3>{t('settings.receiving')}</h3>
            </div>
            {toggleRow(t('settings.autoAccept'), t('settings.autoAcceptHint'), s.autoAcceptTrusted, (v) =>
              void update({ autoAcceptTrusted: v })
            )}
            {toggleRow(t('settings.notifications'), t('settings.notificationsHint'), s.notifications, (v) =>
              void update({ notifications: v })
            )}
          </div>

          <div className="card form-card">
            <div className="card-head">
              <h3>{t('settings.app')}</h3>
            </div>
            {toggleRow(t('settings.launchAtStartup'), t('settings.launchHint'), s.launchAtStartup, (v) =>
              void update({ launchAtStartup: v })
            )}
            {toggleRow(t('settings.minimizeToTray'), t('settings.minimizeHint'), s.minimizeToTray, (v) =>
              void update({ minimizeToTray: v })
            )}
          </div>

          <div className="card form-card">
            <div className="card-head">
              <h3>{t('settings.automation')}</h3>
            </div>
            {toggleRow(t('settings.controlApi'), t('settings.controlApiHint'), s.controlApi, (v) =>
              void update({ controlApi: v })
            )}
            {s.controlApi && (
              <>
                <label className="field">
                  <span>{t('settings.controlAddr')}</span>
                  <div className="input-ico">
                    <Terminal size={16} />
                    <input className="input mono" value={`http://127.0.0.1:${controlPort}`} readOnly />
                  </div>
                </label>
                <label className="field">
                  <span>{t('settings.controlToken')}</span>
                  <div className="input-row">
                    <div className="input-ico grow">
                      <KeyRound size={16} />
                      <input className="input mono" value={s.controlToken} readOnly />
                    </div>
                    <button type="button" className="btn btn-soft" onClick={() => void copyToken()}>
                      <Copy size={14} /> {t('settings.copy')}
                    </button>
                  </div>
                  <span className="muted small">{t('settings.controlTokenHint')}</span>
                </label>
              </>
            )}
          </div>

          <div className="card form-card">
            <div className="card-head">
              <h3>
                {t('settings.appearance')}
              </h3>
            </div>
            <div className="field">
              <span className="row gap-8">
                <Sun size={15} /> {t('settings.theme')}
              </span>
              <Segmented<ThemeMode>
                value={s.theme}
                onChange={(v) => void update({ theme: v })}
                options={[
                  { value: 'light', label: t('settings.light'), icon: <Sun size={14} /> },
                  { value: 'dark', label: t('settings.dark'), icon: <Moon size={14} /> },
                  { value: 'system', label: t('settings.system'), icon: <Monitor size={14} /> }
                ]}
              />
            </div>
            <div className="field">
              <span className="row gap-8">
                <Languages size={15} /> {t('settings.language')}
              </span>
              <Segmented<Lang>
                value={s.language}
                onChange={(v) => void update({ language: v })}
                options={LANGS.map((l) => ({ value: l.id, label: l.label }))}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}