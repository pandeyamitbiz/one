import { useEffect, useState, type ReactElement } from 'react'
import type { ClaudeHealth, Settings as S } from '@shared/types'
import { guard, store, useApp } from '../lib/store'
import { navigate } from '../lib/router'
import { listVoices, setPreferredVoice, speak } from '../voice/tts'
import { Ziko } from '../ziko/Ziko'
import { VoiceTraining } from '../components/VoiceTraining'
import { EXPRESSIONS, HATS, type Expr, type Hat, type Motion } from '../ziko/model'

const MOTIONS: Motion[] = ['sway', 'hop', 'spin', 'squish', 'nod', 'dance', 'sleep', 'shake']

export function ZikoGallery(): ReactElement {
  const [hat, setHat] = useState<Hat>('none')
  const [motion, setMotion] = useState<Motion>('sway')
  const [expr, setExpr] = useState<Expr>('happy')
  return (
    <div className="card">
      <h3>Meet Ziko</h3>
      <p className="small muted">
        Ziko picks its own look automatically: listening, thinking, speaking, done, error, reminders, sleepy at night, and your mood.
        Here you can see everything it can do.
      </p>
      <div className="row" style={{ alignItems: 'flex-start', gap: 20 }}>
        <Ziko size={170} expr={expr} motion={motion} hat={hat} />
        <div className="grow" style={{ display: 'grid', gap: 10 }}>
          <div className="chips">
            {MOTIONS.map((m) => (
              <button key={m} className={`chip${motion === m ? ' on' : ''}`} onClick={() => setMotion(m)}>
                {m}
              </button>
            ))}
          </div>
          <div className="chips">
            {HATS.map((h) => (
              <button key={h} className={`chip${hat === h ? ' on' : ''}`} onClick={() => setHat(h)}>
                {h}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', gap: 6, marginTop: 10 }}>
        {EXPRESSIONS.map((e) => (
          <button key={e} className={`btn${expr === e ? ' primary' : ''}`} style={{ padding: 4 }} onClick={() => setExpr(e)}>
            <Ziko size={56} expr={e} motion="sway" title={e} />
            <div className="small">{e}</div>
          </button>
        ))}
      </div>
    </div>
  )
}

export function Settings(): ReactElement {
  const s = useApp((x) => x.settings)
  const [health, setHealth] = useState<ClaudeHealth | null>(null)
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  const [lastBackup, setLastBackup] = useState<string | null>(null)

  useEffect(() => {
    void window.one.claude.health().then(setHealth)
    const load = (): void => setVoices(listVoices())
    load()
    window.speechSynthesis?.addEventListener('voiceschanged', load)
    return () => window.speechSynthesis?.removeEventListener('voiceschanged', load)
  }, [])

  if (!s) return <div className="page">Loading…</div>
  const set = async (patch: Partial<S>): Promise<void> => {
    const n = await guard(window.one.settings.set(patch))
    if (n) store.set({ settings: n })
  }

  return (
    <div className="page">
      <h1>Settings</h1>
      <p className="sub">Everything stays on this laptop. AI runs through your own Claude Code login.</p>

      <div className="card row" style={{ marginBottom: 14 }}>
        <div className="grow">
          <strong>Feature switches</strong>
          <div className="small muted">Voice, computer control, camera, reminders, backups and more now live on one page.</div>
        </div>
        <button className="btn" onClick={() => navigate('/features')}>
          Open Features
        </button>
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <h3>Claude Code</h3>
        {health ? (
          health.ok ? (
            <div>
              ✅ Connected: {health.version} <span className="muted small">({health.path})</span>
            </div>
          ) : (
            <div className="banner">{health.error}</div>
          )
        ) : (
          'Checking…'
        )}
        <div className="grid2" style={{ marginTop: 10 }}>
          <label className="field">
            Path to claude (leave empty to find it automatically)
            <input className="in" value={s.claudePath} onChange={(e) => void set({ claudePath: e.target.value })} />
          </label>
          <div className="row">
            <label className="field grow">
              Sorting model
              <select className="in" value={s.sortModel} onChange={(e) => void set({ sortModel: e.target.value })}>
                <option value="haiku">Haiku (fast)</option>
                <option value="sonnet">Sonnet</option>
              </select>
            </label>
            <label className="field grow">
              Chat model
              <select className="in" value={s.chatModel} onChange={(e) => void set({ chatModel: e.target.value })}>
                <option value="sonnet">Sonnet</option>
                <option value="opus">Opus (smartest)</option>
                <option value="haiku">Haiku (fastest)</option>
              </select>
            </label>
            <label className="field grow">
              Voice model
              <select className="in" value={s.voiceModel} onChange={(e) => void set({ voiceModel: e.target.value })}>
                <option value="haiku">Haiku (fastest)</option>
                <option value="sonnet">Sonnet</option>
              </select>
            </label>
          </div>
        </div>
        <button className="btn" style={{ marginTop: 8 }} onClick={() => void window.one.claude.health().then(setHealth)}>
          Check again
        </button>
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <h3>Folders Ziko can work in</h3>
        <p className="small muted">Ziko can read, search, create, edit, move and trash files here. Moves and deletes can be undone from Activity.</p>
        {s.approvedFolders.map((f) => (
          <div key={f} className="row" style={{ padding: '4px 0' }}>
            <span className="grow">📁 {f}</span>
            <button className="btn ghost danger" onClick={() => void set({ approvedFolders: s.approvedFolders.filter((x) => x !== f) })}>
              Remove
            </button>
          </div>
        ))}
        <button
          className="btn"
          onClick={async () => {
            const f = await window.one.folders.pick()
            if (f && !s.approvedFolders.includes(f)) void set({ approvedFolders: [...s.approvedFolders, f] })
          }}
        >
          + Add folder
        </button>
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <h3>Computer control</h3>
        <p className="small muted">
          Ziko can use its own Chrome window to check your calendar, schedule meetings, read mail and fill in forms for you. Reading is free.
          Anything that sends, saves, books, pays, posts or deletes needs your OK on a card first. Everything Ziko does is in Activity. Stop it any time with the
          Stop button on the card, from the tray menu, or with Ctrl+Alt+Esc.
        </p>
        <label className="row" style={{ marginBottom: 8 }}>
          <input type="checkbox" checked={s.computerEnabled} onChange={(e) => void set({ computerEnabled: e.target.checked })} />
          Let Ziko use Chrome for me
        </label>
        <label className="row" style={{ marginBottom: 8 }}>
          <input type="checkbox" checked={s.desktopInputEnabled} onChange={(e) => void set({ desktopInputEnabled: e.target.checked })} />
          Let Ziko see my whole screen and use the mouse and keyboard in other apps (asks every time)
        </label>
        <div className="row">
          <button className="btn" onClick={() => void guard(window.one.computer.openChrome(), 'Opened Ziko’s Chrome')}>
            Open Ziko’s Chrome to sign in
          </button>
          <span className="small muted">Sign in to Google (calendar, mail) once; Ziko never types passwords.</span>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <h3>Voice</h3>
        <label className="row" style={{ marginBottom: 8 }}>
          <input type="checkbox" checked={s.wakeWordEnabled} onChange={(e) => void set({ wakeWordEnabled: e.target.checked })} />
          Listen for “Hey Ziko” (detected on this laptop; nothing is sent anywhere until you say it)
        </label>
        <VoiceTraining />
        <label className="row" style={{ marginBottom: 8 }}>
          <input type="checkbox" checked={s.naturalVoice} onChange={(e) => void set({ naturalVoice: e.target.checked })} />
          Natural human voice (needs internet; the Windows voice below is used when offline). Only Ziko's reply text is sent for this.
        </label>
        <div className="grid2">
          <label className="field">
            Ziko's voice (you can also just ask: “Ziko, switch to a male voice”)
            <select className="in" value={s.voiceGender} onChange={(e) => void set({ voiceGender: e.target.value as S['voiceGender'] })}>
              <option value="female">Female</option>
              <option value="male">Male</option>
            </select>
          </label>
          <label className="field">
            Language I speak
            <select className="in" value={s.language} onChange={(e) => void set({ language: e.target.value as S['language'] })}>
              <option value="auto">Auto (English, Hindi, Hinglish)</option>
              <option value="en">English</option>
              <option value="hi">Hindi</option>
            </select>
          </label>
          <label className="field">
            Offline Windows voice (Hindi replies use a Hindi voice automatically)
            <select
              className="in"
              value={s.voiceName}
              onChange={(e) => {
                setPreferredVoice(e.target.value)
                void set({ voiceName: e.target.value })
              }}
            >
              <option value="">Automatic</option>
              {voices.map((v) => (
                <option key={v.name} value={v.name}>
                  {v.name} ({v.lang})
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="row" style={{ marginTop: 8 }}>
          <button className="btn" onClick={() => void speak("Hi! I'm Ziko. Main aapki madad ke liye hoon.", undefined, true)}>
            Test voice
          </button>
          <button className="btn" onClick={() => void speak('नमस्ते, मैं ज़ीको हूँ।', undefined, true)}>
            Test Hindi voice
          </button>
        </div>
        <p className="small muted">
          Tip: for nicer voices, install “Natural” voices and the Hindi language pack in Windows Settings → Time &amp; language → Speech. The
          first time you talk, One downloads a speech model (about 150 MB) once.
        </p>
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <h3>Backup and sync</h3>
        <label className="field">
          Daily backup folder (put it in OneDrive or Google Drive to keep a copy in the cloud)
          <div className="row">
            <input className="in" value={s.backupFolder} onChange={(e) => void set({ backupFolder: e.target.value })} />
            <button
              className="btn"
              onClick={async () => {
                const f = await window.one.folders.pick()
                if (f) void set({ backupFolder: f })
              }}
            >
              Choose
            </button>
          </div>
        </label>
        <label className="field">
          Phone and tablet sync folder (a folder shared with your phone by Syncthing or OneDrive; see docs/MOBILE.md)
          <div className="row">
            <input className="in" value={s.syncFolder} placeholder="Leave empty to turn sync off" onChange={(e) => void set({ syncFolder: e.target.value })} />
            <button
              className="btn"
              onClick={async () => {
                const f = await window.one.folders.pick()
                if (f) void set({ syncFolder: f })
              }}
            >
              Choose
            </button>
            <button className="btn" onClick={() => void guard(window.one.sync.now(), 'Synced')}>
              Sync now
            </button>
          </div>
        </label>
        <div className="row" style={{ marginTop: 8 }}>
          <button className="btn" onClick={async () => setLastBackup((await guard(window.one.backup.now(), 'Backed up')) ?? null)}>
            Back up now
          </button>
          <button className="btn" onClick={() => void guard(window.one.backup.exportJson(), 'Exported')}>
            Export everything (JSON)
          </button>
          <button className="btn" onClick={() => void guard(window.one.backup.importJson(), 'Imported')}>
            Import
          </button>
          {lastBackup && <span className="small muted">Saved to {lastBackup}</span>}
        </div>
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <h3>General</h3>
        <div className="grid2">
          <label className="field">
            Your name
            <input className="in" value={s.userName} onChange={(e) => void set({ userName: e.target.value })} />
          </label>
          <label className="field">
            Quick capture shortcut
            <input className="in" value={s.hotkey} onChange={(e) => void set({ hotkey: e.target.value })} />
          </label>
        </div>
        <label className="row" style={{ marginTop: 8 }}>
          <input type="checkbox" checked={s.startWithWindows} onChange={(e) => void set({ startWithWindows: e.target.checked })} />
          Start One with Windows (in the tray)
        </label>
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <h3>When Ziko wakes up by itself</h3>
        <p className="small muted">
          One lives in the tray and starts with Windows. It speaks reminders, heads-ups and your briefing on its own. Pick what, and when it should stay quiet.
          The switches for each are on the Features page.
        </p>
        <div className="grid2">
          <label className="field">
            Quiet hours start
            <input className="in" type="time" value={s.quietStart} onChange={(e) => void set({ quietStart: e.target.value })} />
          </label>
          <label className="field">
            Quiet hours end
            <input className="in" type="time" value={s.quietEnd} onChange={(e) => void set({ quietEnd: e.target.value })} />
          </label>
        </div>
        <p className="small muted" style={{ marginTop: 8 }}>
          {s.dndUntil && new Date(s.dndUntil) > new Date()
            ? `Do not disturb is on until ${new Date(s.dndUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. `
            : ''}
          Do not disturb is in the tray menu: right-click Ziko's icon near the clock.
        </p>
      </div>

      <ZikoGallery />
    </div>
  )
}
