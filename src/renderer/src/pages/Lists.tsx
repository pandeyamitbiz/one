import { useState, type ReactElement } from 'react'
import type { Item, ItemStatus, ItemType } from '@shared/types'
import { ItemEditor, ItemList, CaptureBar } from '../components/ui'
import { useData } from '../lib/hooks'
import { guard } from '../lib/store'
import { TYPE_LABEL } from '../lib/format'

export function Inbox(): ReactElement {
  const [open, setOpen] = useState<Item | null>(null)
  const [sorted] = useData(() => window.one.items.list({ sortState: 1 }), [], [] as Item[])
  const [pending] = useData(() => window.one.items.list({ sortState: 0 }), [], [] as Item[])
  const confirmAll = async (): Promise<void> => {
    for (const i of sorted) await window.one.items.update(i.id, { sortState: 2 })
  }
  return (
    <div className="page">
      <h1>Inbox</h1>
      <p className="sub">Ziko sorted these dumps. Check the type and details, then confirm.</p>
      <CaptureBar />
      <div className="card" style={{ marginTop: 14 }}>
        <div className="row">
          <h3 className="grow">Sorted, waiting for you</h3>
          {sorted.length > 0 && (
            <button className="btn primary" onClick={() => void guard(confirmAll(), 'All confirmed')}>
              Confirm all
            </button>
          )}
        </div>
        {sorted.map((i) => (
          <div key={i.id} className="row">
            <div className="grow">
              <ItemList items={[i]} empty="" onOpen={setOpen} />
            </div>
            <button className="btn" onClick={() => void guard(window.one.items.update(i.id, { sortState: 2 }))}>
              ✓ Looks right
            </button>
          </div>
        ))}
        {!sorted.length && <div className="empty">Nothing to confirm.</div>}
      </div>
      {pending.length > 0 && (
        <div className="card" style={{ marginTop: 14 }}>
          <h3>Waiting for Ziko</h3>
          <p className="small muted">These will be sorted when Claude Code answers. You can also open and file them yourself.</p>
          <ItemList items={pending} empty="" onOpen={setOpen} />
          <button className="btn" onClick={() => pending.forEach((p) => void guard(window.one.items.resort(p.id)))}>
            Try again now
          </button>
        </div>
      )}
      {open && <ItemEditor item={open} onClose={() => setOpen(null)} />}
    </div>
  )
}

const BLURB: Record<ItemType, string> = {
  task: 'Things to do, with reminders and repeats.',
  decision: 'Choices you are weighing: options, pros and cons, what you chose and why, and when to review.',
  conversation: 'Notes from talks, calls and meetings, with action items.',
  note: 'Ideas, thoughts and everything else.'
}

export function Library({ type }: { type: ItemType }): ReactElement {
  const [open, setOpen] = useState<Item | null>(null)
  const [status, setStatus] = useState<ItemStatus | 'all'>(type === 'task' ? 'open' : 'all')
  const [search, setSearch] = useState('')
  const [items] = useData(
    () => window.one.items.list({ type, status: status === 'all' ? undefined : status, search: search || undefined }),
    [type, status, search],
    [] as Item[]
  )
  const sorted =
    type === 'task'
      ? [...items].sort((a, b) => (a.dueAt ?? '9999').localeCompare(b.dueAt ?? '9999') || b.priority - a.priority)
      : items
  const create = async (): Promise<void> => {
    const it = await guard(window.one.items.create({ type, title: `New ${TYPE_LABEL[type].toLowerCase()}`, sortState: 2 }))
    if (it) setOpen(it)
  }
  return (
    <div className="page">
      <div className="row">
        <h1 className="grow">{TYPE_LABEL[type]}s</h1>
        <button className="btn primary" onClick={() => void create()}>
          + New
        </button>
      </div>
      <p className="sub">{BLURB[type]}</p>
      <div className="row" style={{ marginBottom: 10 }}>
        <input className="in grow" placeholder="Search…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="chips">
          {(['open', 'done', 'archived', 'all'] as const).map((s) => (
            <button key={s} className={`chip${status === s ? ' on' : ''}`} onClick={() => setStatus(s)}>
              {s}
            </button>
          ))}
        </div>
      </div>
      <div className="card">
        <ItemList items={sorted} empty={`No ${TYPE_LABEL[type].toLowerCase()}s here yet.`} onOpen={setOpen} />
      </div>
      {open && <ItemEditor item={open} onClose={() => setOpen(null)} />}
    </div>
  )
}

export function Search(): ReactElement {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<Item | null>(null)
  const [items] = useData(() => (q.trim() ? window.one.items.list({ search: q, limit: 100 }) : Promise.resolve([])), [q], [] as Item[])
  return (
    <div className="page">
      <h1>Search</h1>
      <p className="sub">Search everything: tasks, decisions, conversations and notes. Works in English and Hindi.</p>
      <input className="in" autoFocus placeholder="Type to search…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="card" style={{ marginTop: 14 }}>
        <ItemList items={items} empty={q ? 'No matches.' : 'Start typing.'} onOpen={setOpen} />
      </div>
      {open && <ItemEditor item={open} onClose={() => setOpen(null)} />}
    </div>
  )
}
