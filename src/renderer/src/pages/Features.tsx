import type { ReactElement } from 'react'
import { FEATURES, FEATURE_GROUPS } from '@shared/features'
import { useApp } from '../lib/store'
import { pauseSensitive, setFeature } from '../lib/features'
import { Icon } from '../components/Icon'
import { Switch } from '../components/Switch'
import { ThemePicker } from '../components/ThemePicker'

export const SHORTCUTS: [string, string][] = [
  ['Ctrl+K', 'Quick find and commands (try “turn off voice”)'],
  ['Ctrl+Shift+Space', 'Quick capture from anywhere'],
  ['Ctrl+Alt+Esc', 'Stop Ziko right now'],
  ['Ctrl+/', 'Open this Features page'],
  ['Ctrl+,', 'Open Settings'],
  ['Alt+1 … 5', 'Today, Plan, Inbox, Ask Ziko, Tasks']
]

export function Features(): ReactElement {
  const s = useApp((x) => x.settings)
  if (!s) return <div className="page">Loading…</div>
  const anySensitive = FEATURES.some((f) => (f.sensitive || f.key === 'wakeWordEnabled' || f.key === 'cameraEnabled') && s[f.key])
  return (
    <div className="page">
      <h1>Features</h1>
      <p className="sub">Switch anything on or off. It works straight away, no restart, and One remembers. The tray icon has the same switches.</p>

      <div className="card privacy">
        <Icon name="shield" size={22} />
        <div className="grow">
          <strong>{anySensitive ? 'Some features can listen, watch or act for you' : 'Mic, camera and computer control are all off'}</strong>
          <div className="small muted">Ziko still asks before it sends, books, pays or deletes anything.</div>
        </div>
        <button className="btn" disabled={!anySensitive} onClick={() => void pauseSensitive()}>
          Turn them all off
        </button>
      </div>

      {FEATURE_GROUPS.map((g) => (
        <div className="card" key={g} style={{ marginTop: 14 }}>
          <h3>{g}</h3>
          {FEATURES.filter((f) => f.group === g).map((f) => (
            <div className="feat" key={f.key}>
              <span className={`feat-ico${s[f.key] ? ' on' : ''}`}>
                <Icon name={f.icon} />
              </span>
              <div className="grow">
                <div className="feat-name">
                  {f.label}
                  {f.sensitive && <span className="tag">asks before acting</span>}
                </div>
                <div className="small muted">{f.help}</div>
              </div>
              <span className="small muted feat-state" aria-hidden="true">
                {s[f.key] ? 'On' : 'Off'}
              </span>
              <Switch on={s[f.key]} label={f.label} onChange={(v) => void setFeature(f.key, v)} />
            </div>
          ))}
        </div>
      ))}

      <div className="card" style={{ marginTop: 14 }}>
        <h3>Appearance</h3>
        <ThemePicker />
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <h3>Keyboard shortcuts</h3>
        <table className="t">
          <tbody>
            {SHORTCUTS.map(([k, d]) => (
              <tr key={k}>
                <td style={{ width: 170 }}>
                  <kbd>{k}</kbd>
                </td>
                <td>{d}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
