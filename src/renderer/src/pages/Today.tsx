import { useState, type ReactElement } from 'react'
import type { ClaudeHealth, Item, MoodLog } from '@shared/types'
import { CaptureBar, ItemEditor, ItemList } from '../components/ui'
import { useData } from '../lib/hooks'
import { guard, useApp } from '../lib/store'
import { navigate } from '../lib/router'
import { MoodCheckin } from './Mind'
import { onboardingSteps } from '../lib/onboarding'
import { focus } from '../lib/focus'
import type { Schedule } from '@shared/types'

function greeting(name: string): string {
  const h = new Date().getHours()
  const part = h < 5 ? 'Up late' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
  return `${part}${name ? ', ' + name : ''}`
}

export function Today(): ReactElement {
  const settings = useApp((s) => s.settings)
  const [open, setOpen] = useState<Item | null>(null)
  const [brief, setBrief] = useState('')
  const [briefing, setBriefing] = useState(false)
  const endOfDay = new Date()
  endOfDay.setHours(23, 59, 59, 999)
  const [due] = useData(() => window.one.items.list({ status: 'open', dueBefore: endOfDay.toISOString() }), [], [] as Item[])
  const [decisions] = useData(() => window.one.items.list({ type: 'decision', status: 'open' }), [], [] as Item[])
  const [inbox] = useData(() => window.one.items.list({ sortState: 1 }), [], [] as Item[])
  const [recent] = useData(() => window.one.items.list({ limit: 6 }), [], [] as Item[])
  const [moods] = useData(() => window.one.mood.list(new Date(new Date().setHours(0, 0, 0, 0)).toISOString()), [], [] as MoodLog[])
  const [health] = useData<ClaudeHealth | null>(() => window.one.claude.health(), [], null)
  const [schedules] = useData(() => window.one.schedules.list(), [], [] as Schedule[])
  const [allMoods] = useData(() => window.one.mood.list(), [], [] as MoodLog[])
  const [anyItems] = useData(() => window.one.items.list({ limit: 1 }), [], [] as Item[])
  const [hidden, setHidden] = useState(() => localStorage.getItem('one.gettingStarted') === 'off')
  const steps = onboardingSteps({
    userName: settings?.userName ?? '',
    itemCount: anyItems.length,
    moodCheckins: allMoods.filter((m) => m.source === 'checkin').length,
    scheduleCount: schedules.length,
    approvedFolders: settings?.approvedFolders.length ?? 0,
    claudeOk: !!health?.ok
  })
  const remaining = steps.filter((s) => !s.done)
  const reviews = decisions.filter((d) => d.data.reviewOn && new Date(String(d.data.reviewOn)) <= endOfDay)
  const checkedIn = moods.some((m) => m.source === 'checkin')

  const runBrief = async (): Promise<void> => {
    setBriefing(true)
    const r = await guard(window.one.briefing())
    setBriefing(false)
    if (r) setBrief(r)
  }

  return (
    <div className="page">
      {health && !health.ok && (
        <div className="banner">
          <strong>Ziko can't reach Claude Code.</strong> {health.error} Everything else still works; dumps are saved and sorted once
          Claude Code is back.
        </div>
      )}
      <h1>{greeting(settings?.userName ?? '')}</h1>
      <p className="sub">
        {new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })} · say “Hey Ziko” or press Ctrl+Shift+Space
        anywhere
      </p>
      <CaptureBar big />
      <div className="row" style={{ marginTop: 10 }}>
        <button className="btn" onClick={() => navigate('/plan')}>
          🗓 Plan my week
        </button>
        <button className="btn" onClick={() => navigate('/review')}>
          📊 Review
        </button>
        <button className="btn" onClick={() => focus.start('Focus time', 25)} title="25 minute focus timer">
          🎯 Focus 25 min
        </button>
      </div>

      {!hidden && remaining.length > 0 && settings && (
        <div className="card" style={{ marginTop: 14 }}>
          <div className="row">
            <h3 className="grow">Getting started · {steps.length - remaining.length}/{steps.length}</h3>
            <button
              className="btn small ghost"
              onClick={() => {
                localStorage.setItem('one.gettingStarted', 'off')
                setHidden(true)
              }}
            >
              Hide
            </button>
          </div>
          <div className="todo-steps">
            {steps.map((s) => (
              <button key={s.key} className={`todo-step${s.done ? ' done' : ''}`} disabled={s.done} onClick={() => navigate(s.route)}>
                <span>{s.done ? '✓' : '○'}</span>
                <span>
                  <strong>{s.label}</strong> <span className="small muted">{s.done ? '' : s.hint}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="grid2" style={{ marginTop: 16 }}>
        <div className="card">
          <div className="row">
            <h3 className="grow">Briefing</h3>
            <button className="btn" disabled={briefing} onClick={() => void runBrief()}>
              {briefing ? 'Thinking…' : brief ? 'Refresh' : 'Brief me'}
            </button>
          </div>
          <div style={{ whiteSpace: 'pre-wrap' }}>{brief || <span className="muted">Ziko can sum up your day: due tasks, reviews and how you're doing.</span>}</div>
        </div>
        {!checkedIn ? (
          <div className="card">
            <h3>How are you today?</h3>
            <MoodCheckin compact />
          </div>
        ) : (
          <div className="card">
            <h3>Inbox</h3>
            {inbox.length ? (
              <button className="btn" onClick={() => navigate('/inbox')}>
                {inbox.length} sorted item(s) to confirm →
              </button>
            ) : (
              <span className="muted">All caught up. Nice!</span>
            )}
          </div>
        )}
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <h3>Due today and overdue</h3>
        <ItemList items={due} empty="Nothing due today 🎉" onOpen={setOpen} />
      </div>
      {reviews.length > 0 && (
        <div className="card" style={{ marginTop: 14 }}>
          <h3>Decisions to review</h3>
          <ItemList items={reviews} empty="" onOpen={setOpen} />
        </div>
      )}
      <div className="card" style={{ marginTop: 14 }}>
        <h3>Recently added</h3>
        <ItemList items={recent} empty="Your dumps will show up here." onOpen={setOpen} />
      </div>
      {open && <ItemEditor item={open} onClose={() => setOpen(null)} />}
    </div>
  )
}
