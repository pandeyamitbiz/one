import { useState, type ReactElement } from 'react'
import type { Item } from '@shared/types'
import { CaptureBar, ItemEditor, ItemRow } from '../components/ui'
import { useData } from '../lib/hooks'
import { guard } from '../lib/store'
import { planSections, snooze, type SnoozeKind } from '../lib/planner'
import { focus } from '../lib/focus'

export function Plan(): ReactElement {
  const [open, setOpen] = useState<Item | null>(null)
  const [tasks] = useData(() => window.one.items.list({ type: 'task', status: 'open' }), [], [] as Item[])
  const sections = planSections(tasks)
  const move = (t: Item, kind: SnoozeKind): void => {
    const p = snooze(t, kind)
    void guard(window.one.items.update(t.id, { dueAt: p.dueAt, remindAt: p.remindAt }), kind === 'tomorrow' ? 'Moved to tomorrow' : 'Moved to next Monday')
  }
  return (
    <div className="page">
      <h1>Plan</h1>
      <p className="sub">Your open tasks by day. Move what won't happen today with one click, or start a focus timer.</p>
      <CaptureBar />
      {!sections.length && (
        <div className="card" style={{ marginTop: 14 }}>
          <div className="empty">No open tasks. Enjoy the calm, or dump something above.</div>
        </div>
      )}
      {sections.map((s) => (
        <div key={s.key} className="card" style={{ marginTop: 14 }}>
          <h3 style={s.key === 'overdue' ? { color: 'var(--bad)' } : undefined}>
            {s.label} · {s.items.length}
          </h3>
          {s.items.map((t) => (
            <div key={t.id} className="row plan-row">
              <div className="grow">
                <ItemRow item={t} onOpen={setOpen} />
              </div>
              <div className="plan-actions">
                <button className="btn small" title="Move to tomorrow, same time" onClick={() => move(t, 'tomorrow')}>
                  Tomorrow
                </button>
                <button className="btn small" title="Move to next Monday" onClick={() => move(t, 'nextweek')}>
                  Next week
                </button>
                <button className="btn small" title="Start a 25 minute focus timer" onClick={() => focus.start(t.title, 25, t.id)}>
                  ▶ Focus
                </button>
              </div>
            </div>
          ))}
        </div>
      ))}
      {open && <ItemEditor item={open} onClose={() => setOpen(null)} />}
    </div>
  )
}
