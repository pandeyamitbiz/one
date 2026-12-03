import { useState, type ReactElement } from 'react'
import type { Schedule } from '@shared/types'
import { useData } from '../lib/hooks'
import { guard } from '../lib/store'

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const PRESETS = [
  { name: 'Morning briefing', time: '08:00', days: [], prompt: 'Give me my morning briefing: overdue and due-today tasks, decisions to review, and a kind word based on my recent mood and sleep. Under 90 words.' },
  { name: 'Evening wind-down', time: '21:30', days: [], prompt: 'Summarize what I finished today, list what moves to tomorrow, and ask me (in the report) how my day felt.' },
  { name: 'Weekly review', time: '18:00', days: [5], prompt: 'Weekly review: what I completed this week, open decisions and their review dates, overdue tasks to drop or move, and mood/sleep patterns.' },
  { name: 'Tidy Downloads', time: '19:00', days: [0], prompt: 'Look in my Downloads folder. Move installers older than 30 days to One trash with trash_file, and group the remaining PDFs into Downloads\\PDFs with move_file. Report what you did.' }
]

function Editor({ s, onDone }: { s: Partial<Schedule>; onDone: () => void }): ReactElement {
  const [d, setD] = useState<Partial<Schedule>>(s)
  const save = async (): Promise<void> => {
    if (!d.name || !d.time || !d.prompt) return
    await guard(window.one.schedules.save({ ...d, name: d.name, time: d.time, prompt: d.prompt }), 'Schedule saved')
    onDone()
  }
  return (
    <div className="card" style={{ display: 'grid', gap: 10 }}>
      <div className="row">
        <label className="field grow">
          Name
          <input className="in" value={d.name ?? ''} onChange={(e) => setD({ ...d, name: e.target.value })} />
        </label>
        <label className="field">
          Time
          <input className="in" type="time" value={d.time ?? '08:00'} onChange={(e) => setD({ ...d, time: e.target.value })} />
        </label>
      </div>
      <div className="chips">
        {DAYS.map((n, i) => {
          const on = (d.days ?? []).includes(i)
          return (
            <button key={n} className={`chip${on ? ' on' : ''}`} onClick={() => setD({ ...d, days: on ? (d.days ?? []).filter((x) => x !== i) : [...(d.days ?? []), i] })}>
              {n}
            </button>
          )
        })}
        <span className="small muted">{(d.days ?? []).length ? '' : 'every day'}</span>
      </div>
      <label className="field">
        What should Ziko do?
        <textarea className="in" rows={3} value={d.prompt ?? ''} onChange={(e) => setD({ ...d, prompt: e.target.value })} />
      </label>
      <div className="row">
        <button className="btn primary" onClick={() => void save()}>
          Save
        </button>
        <button className="btn" onClick={onDone}>
          Cancel
        </button>
      </div>
    </div>
  )
}

export function Schedules(): ReactElement {
  const [list] = useData(() => window.one.schedules.list(), [], [] as Schedule[])
  const [edit, setEdit] = useState<Partial<Schedule> | null>(null)
  const [runningId, setRunning] = useState<string | null>(null)
  return (
    <div className="page">
      <div className="row">
        <h1 className="grow">Schedules</h1>
        <button className="btn primary" onClick={() => setEdit({ time: '08:00', days: [] })}>
          + New schedule
        </button>
      </div>
      <p className="sub">Jobs Ziko runs on its own at set times while One is running (it starts with Windows and lives in the tray). You get a notification with the result. You can also just say “every Monday at 9, …”.</p>
      {edit && <Editor s={edit} onDone={() => setEdit(null)} />}
      {!list.length && !edit && (
        <div className="card">
          <h3>Start with one of these</h3>
          <div className="chips">
            {PRESETS.map((p) => (
              <button key={p.name} className="chip" onClick={() => setEdit(p)}>
                {p.name} · {p.time}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="list" style={{ marginTop: 14 }}>
        {list.map((s) => (
          <div key={s.id} className="card" style={{ marginBottom: 10 }}>
            <div className="row">
              <strong className="grow">
                {s.name} · {s.time} · {s.days.length ? s.days.map((d) => DAYS[d]).join(', ') : 'every day'}
              </strong>
              <label className="row small">
                <input type="checkbox" checked={s.enabled} onChange={(e) => void guard(window.one.schedules.save({ ...s, enabled: e.target.checked }))} /> On
              </label>
              <button
                className="btn"
                disabled={runningId === s.id}
                onClick={async () => {
                  setRunning(s.id)
                  await guard(window.one.schedules.run(s.id))
                  setRunning(null)
                }}
              >
                {runningId === s.id ? 'Running…' : 'Run now'}
              </button>
              <button className="btn" onClick={() => setEdit(s)}>
                Edit
              </button>
              <button className="btn danger" onClick={() => void guard(window.one.schedules.remove(s.id))}>
                Delete
              </button>
            </div>
            <div className="small muted" style={{ marginTop: 6 }}>
              {s.prompt}
            </div>
            {s.lastRunAt && (
              <div className="small" style={{ marginTop: 8, whiteSpace: 'pre-wrap' }}>
                <span className="muted">Last run {new Date(s.lastRunAt).toLocaleString()}:</span> {s.lastResult}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
