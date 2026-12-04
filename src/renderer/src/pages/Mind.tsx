import { useState, type ReactElement } from 'react'
import type { Item, MoodLog } from '@shared/types'
import { useData } from '../lib/hooks'
import { guard, setZiko, store } from '../lib/store'
import { byDay, insights } from '../lib/insights'
import { navigate } from '../lib/router'

const MOODS = [
  { v: -2, e: '😞', l: 'Very low' },
  { v: -1, e: '😕', l: 'Low' },
  { v: 0, e: '😐', l: 'Okay' },
  { v: 1, e: '🙂', l: 'Good' },
  { v: 2, e: '😄', l: 'Great' }
]

function Scale({ label, value, set, lo, hi }: { label: string; value: number | null; set: (v: number) => void; lo: string; hi: string }): ReactElement {
  return (
    <div>
      <div className="small muted" style={{ marginBottom: 4 }}>
        {label} <span style={{ float: 'right' }}>{lo} → {hi}</span>
      </div>
      <div className="scale">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} className={value === n ? 'on' : ''} style={{ fontSize: 14 }} onClick={() => set(n)}>
            {n}
          </button>
        ))}
      </div>
    </div>
  )
}

export function MoodCheckin({ compact }: { compact?: boolean }): ReactElement {
  const [mood, setMood] = useState<number | null>(null)
  const [energy, setEnergy] = useState<number | null>(null)
  const [stress, setStress] = useState<number | null>(null)
  const [sleep, setSleep] = useState('')
  const [note, setNote] = useState('')
  const save = async (): Promise<void> => {
    const r = await guard(
      window.one.mood.add({ mood, energy, stress, sleepHours: sleep ? Number(sleep) : null, note }),
      'Thanks for checking in 💙'
    )
    if (r) {
      store.set({ mood: r })
      setZiko(mood !== null && mood >= 1 ? 'happy' : 'love')
      setMood(null)
      setEnergy(null)
      setStress(null)
      setSleep('')
      setNote('')
    }
  }
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <div className="scale">
        {MOODS.map((m) => (
          <button key={m.v} title={m.l} aria-label={m.l} className={mood === m.v ? 'on' : ''} onClick={() => setMood(m.v)}>
            {m.e}
          </button>
        ))}
      </div>
      <Scale label="Energy" value={energy} set={setEnergy} lo="drained" hi="charged" />
      {!compact && <Scale label="Stress" value={stress} set={setStress} lo="calm" hi="very stressed" />}
      <div className="row">
        <label className="field grow">
          Sleep last night (hours)
          <input className="in" type="number" min={0} max={16} step={0.5} value={sleep} onChange={(e) => setSleep(e.target.value)} />
        </label>
        {!compact && (
          <label className="field grow">
            Note
            <input className="in" value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
        )}
      </div>
      <button className="btn primary" disabled={mood === null && energy === null && stress === null && !sleep} onClick={() => void save()}>
        Check in
      </button>
    </div>
  )
}

function Chart({ days }: { days: ReturnType<typeof byDay> }): ReactElement {
  const W = 640
  const H = 160
  const n = days.length
  const x = (i: number): number => 30 + (i * (W - 40)) / Math.max(1, n - 1)
  const series: { key: keyof (typeof days)[0]; color: string; lo: number; hi: number; label: string }[] = [
    { key: 'mood', color: '#49e6ff', lo: -2, hi: 2, label: 'Mood' },
    { key: 'energy', color: '#7cffb2', lo: 1, hi: 5, label: 'Energy' },
    { key: 'stress', color: '#ff5c8a', lo: 1, hi: 5, label: 'Stress' },
    { key: 'sleep', color: '#ffd166', lo: 3, hi: 10, label: 'Sleep' }
  ]
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H + 24}`} width="100%" role="img" aria-label="Mood, energy, stress and sleep over the last 14 days">
        {[0, 0.5, 1].map((g) => (
          <line key={g} x1={30} x2={W - 10} y1={10 + g * H} y2={10 + g * H} stroke="#262b36" />
        ))}
        {series.map((s) => {
          const pts = days
            .map((d, i) => (d[s.key] === null ? null : [x(i), 10 + H - (((d[s.key] as number) - s.lo) / (s.hi - s.lo)) * H]))
            .filter(Boolean) as number[][]
          return (
            <g key={s.key}>
              <polyline fill="none" stroke={s.color} strokeWidth={2.5} points={pts.map((p) => p.join(',')).join(' ')} />
              {pts.map((p, i) => (
                <circle key={i} cx={p[0]} cy={p[1]} r={3} fill={s.color} />
              ))}
            </g>
          )
        })}
        {days.map((d, i) =>
          i % 2 === 0 ? (
            <text key={i} x={x(i)} y={H + 24} fill="#8b93a5" fontSize={10} textAnchor="middle">
              {d.day}
            </text>
          ) : null
        )}
      </svg>
      <div className="chips">
        {series.map((s) => (
          <span key={s.key} className="chip" style={{ color: s.color }}>
            ● {s.label}
          </span>
        ))}
      </div>
    </div>
  )
}

export function Mind(): ReactElement {
  const [logs] = useData(() => window.one.mood.list(new Date(Date.now() - 30 * 86400000).toISOString()), [], [] as MoodLog[])
  const [items] = useData(() => window.one.items.list({ limit: 500 }), [], [] as Item[])
  const days = byDay(logs, 14)
  const tips = insights(logs, items)
  const askZiko = async (): Promise<void> => {
    const s = await window.one.chat.create('How am I doing?')
    store.set({ chatSessionId: s.id })
    navigate('/ask')
    void window.one.chat.send(
      s.id,
      'Look at my mood, energy, stress and sleep logs for the last 30 days (get_moods) and my tasks and decisions. Tell me honestly how I am doing, any patterns you see, and 2-3 small suggestions.'
    )
  }
  return (
    <div className="page">
      <h1>Mind</h1>
      <p className="sub">Your second brain also looks after you. Check in once or twice a day; Ziko also picks up your mood from what you dump.</p>
      <div className="grid2">
        <div className="card">
          <h3>Check in</h3>
          <MoodCheckin />
        </div>
        <div className="card">
          <div className="row">
            <h3 className="grow">Patterns</h3>
            <button className="btn" onClick={() => void askZiko()}>
              Ask Ziko
            </button>
          </div>
          <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6 }}>
            {tips.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </div>
      </div>
      <div className="card" style={{ marginTop: 14 }}>
        <h3>Last 14 days</h3>
        <Chart days={days} />
      </div>
      <div className="card" style={{ marginTop: 14 }}>
        <h3>Log</h3>
        <table className="t">
          <thead>
            <tr>
              <th>When</th>
              <th>Mood</th>
              <th>Energy</th>
              <th>Stress</th>
              <th>Sleep</th>
              <th>Source</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {[...logs].reverse().slice(0, 50).map((l) => (
              <tr key={l.id}>
                <td>{new Date(l.at).toLocaleString()}</td>
                <td>{l.mood === null ? '' : MOODS.find((m) => m.v === l.mood)?.e}</td>
                <td>{l.energy ?? ''}</td>
                <td>{l.stress ?? ''}</td>
                <td>{l.sleepHours ?? ''}</td>
                <td className="muted">{l.source === 'detected' ? `detected: ${l.note}` : l.note || 'check-in'}</td>
                <td>
                  <button className="btn ghost small" aria-label="Delete entry" onClick={() => void guard(window.one.mood.remove(l.id))}>
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
