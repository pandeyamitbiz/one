import { useState, type ReactElement } from 'react'
import type { Item, MoodLog } from '@shared/types'
import { ItemEditor, ItemList } from '../components/ui'
import { useData } from '../lib/hooks'
import { navigate } from '../lib/router'
import { periodRange, reviewHeadline, reviewStats } from '../lib/review'
import { TYPE_LABEL } from '../lib/format'

const f1 = (n: number | null): string => (n === null ? '–' : n.toFixed(1))

export function Review(): ReactElement {
  const [kind, setKind] = useState<'day' | 'week'>('day')
  const [open, setOpen] = useState<Item | null>(null)
  const { from, to } = periodRange(kind)
  const [items] = useData(() => window.one.items.list({ limit: 2000 }), [], [] as Item[])
  const [moods] = useData(() => window.one.mood.list(from.toISOString()), [kind], [] as MoodLog[])
  const s = reviewStats(items, moods, from, to)
  const types = Object.entries(s.capturedByType)
  const ask = (): void =>
    navigate(
      '/ask?q=' +
        encodeURIComponent(
          kind === 'day'
            ? 'Do my end-of-day review: what I finished today, what moves to tomorrow, and one kind reflection based on my mood. Under 120 words.'
            : 'Do my weekly review: what I completed, what slipped, open decisions and my mood and sleep patterns this week. Under 200 words, end with 3 priorities for next week.'
        )
    )
  return (
    <div className="page">
      <div className="row">
        <h1 className="grow">Review</h1>
        <div className="chips">
          {(['day', 'week'] as const).map((k) => (
            <button key={k} className={`chip${kind === k ? ' on' : ''}`} onClick={() => setKind(k)}>
              {k === 'day' ? 'Today' : 'Last 7 days'}
            </button>
          ))}
        </div>
      </div>
      <p className="sub">{reviewHeadline(s, kind)}</p>

      <div className="stats">
        <div className="stat"><b>{s.completed.length}</b><span>done</span></div>
        <div className="stat"><b>{s.captured}</b><span>captured</span></div>
        <div className="stat"><b>{s.decided.length}</b><span>decided</span></div>
        <div className="stat"><b>{s.overdue}</b><span>overdue</span></div>
        <div className="stat"><b>{f1(s.mood)}</b><span>mood</span></div>
        <div className="stat"><b>{f1(s.sleep)}</b><span>sleep h</span></div>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <div className="row">
          <h3 className="grow">Reflect with Ziko</h3>
          <button className="btn primary" onClick={ask}>
            Write my {kind === 'day' ? 'evening' : 'weekly'} review
          </button>
        </div>
        <span className="muted small">Ziko reads your tasks and mood and writes a short review in the chat. {types.length > 0 && `Captured: ${types.map(([t, n]) => `${n} ${TYPE_LABEL[t as keyof typeof TYPE_LABEL].toLowerCase()}${n > 1 ? 's' : ''}`).join(', ')}.`}</span>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <h3>Finished</h3>
        <ItemList items={s.completed} empty="Nothing finished in this period yet." onOpen={setOpen} />
      </div>
      <div className="card" style={{ marginTop: 14 }}>
        <h3>Still open and due</h3>
        <ItemList items={s.carryOver} empty="Nothing left over. 🎉" onOpen={setOpen} />
        {s.carryOver.length > 0 && (
          <button className="btn" style={{ marginTop: 8 }} onClick={() => navigate('/plan')}>
            Re-plan these →
          </button>
        )}
      </div>
      <div className="card" style={{ marginTop: 14 }}>
        <h3>Decisions to follow up</h3>
        <ItemList items={s.decisionsToReview} empty="No decisions are waiting for an outcome." onOpen={setOpen} />
        <p className="small muted">Open one and write how it turned out. Ziko uses that to help you decide better next time.</p>
      </div>
      {open && <ItemEditor item={open} onClose={() => setOpen(null)} />}
    </div>
  )
}
