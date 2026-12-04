import { useEffect, useRef, useState, type ReactElement } from 'react'
import type { Attachment, Item, ItemType, Recurrence } from '@shared/types'
import { fmtDate, fromLocalInput, isOverdue, toLocalInput, TYPE_ICON, TYPE_LABEL } from '../lib/format'
import { guard, store, toast, useApp } from '../lib/store'
import { useData } from '../lib/hooks'
import { dictate } from '../voice/dictate'
import { voice } from '../voice/controller'
import { Ziko } from '../ziko/Ziko'
import { Icon } from './Icon'

// ---------------- capture bar ----------------

export function CaptureBar({ autoFocus, onDone, big }: { autoFocus?: boolean; onDone?: () => void; big?: boolean }): ReactElement {
  const [text, setText] = useState('')
  const [files, setFiles] = useState<string[]>([])
  const [drag, setDrag] = useState(false)
  const [rec, setRec] = useState(false)
  const ref = useRef<HTMLTextAreaElement>(null)
  const lang = useApp((s) => s.settings?.language ?? 'auto')

  useEffect(() => {
    if (autoFocus) ref.current?.focus()
    const off = window.one.on.captureFocus(() => setTimeout(() => ref.current?.focus(), 30))
    return () => {
      off()
    }
  }, [autoFocus])

  const submit = async (): Promise<void> => {
    const t = text.trim()
    if (!t && !files.length) return
    await guard(window.one.items.capture(t || files.map((f) => f.split(/[\\/]/).pop()).join(', '), files))
    setText('')
    setFiles([])
    toast('Saved. Ziko is sorting it…')
    onDone?.()
  }

  const mic = async (): Promise<void> => {
    if (rec) return
    setRec(true)
    const said = await guard(dictate(lang, (l) => store.set({ level: l })))
    setRec(false)
    if (said) setText((t) => (t ? t + ' ' : '') + said)
    ref.current?.focus()
  }

  return (
    <div
      className={`capture${drag ? ' drop' : ''}`}
      onDragOver={(e) => {
        e.preventDefault()
        setDrag(true)
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDrag(false)
        setFiles((f) => [...f, ...Array.from(e.dataTransfer.files).map((x) => window.one.filePath(x))])
      }}
    >
      <div className="grow">
        <textarea
          ref={ref}
          rows={big ? 3 : 1}
          value={text}
          placeholder="Dump anything: a task, a decision, a talk you had, an idea… (Enter to save)"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              void submit()
            }
            if (e.key === 'Escape') onDone?.()
          }}
        />
        {files.length > 0 && (
          <div className="chips" style={{ padding: '0 6px 4px' }}>
            {files.map((f) => (
              <span key={f} className="chip">
                📎 {f.split(/[\\/]/).pop()}{' '}
                <button className="btn ghost small" onClick={() => setFiles(files.filter((x) => x !== f))} aria-label="Remove file">
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
      </div>
      <button className="btn icon-btn" title="Dictate (English, Hindi, Hinglish)" onClick={() => void mic()} aria-label="Dictate">
        {rec ? '⏺' : '🎙'}
      </button>
      <button className="btn primary" onClick={() => void submit()}>
        Save
      </button>
    </div>
  )
}

// ---------------- item row ----------------

export function ItemRow({ item, onOpen }: { item: Item; onOpen: (i: Item) => void }): ReactElement {
  const done = item.status === 'done'
  return (
    <div className={`it${done ? ' done' : ''}`} onClick={() => onOpen(item)}>
      {item.type === 'task' ? (
        <button
          className={`check${done ? ' on' : ''}`}
          aria-label={done ? 'Mark not done' : 'Mark done'}
          onClick={(e) => {
            e.stopPropagation()
            void guard(window.one.items.update(item.id, { status: done ? 'open' : 'done' }))
          }}
        >
          {done ? '✓' : ''}
        </button>
      ) : (
        <span style={{ width: 20, textAlign: 'center' }}>{TYPE_ICON[item.type]}</span>
      )}
      <div className="grow">
        <div className="title">{item.title}</div>
        <div className="row wrap small muted" style={{ gap: 8, marginTop: 2 }}>
          {item.sortState === 0 && <span>⏳ sorting…</span>}
          {item.sortState === 1 && <span style={{ color: 'var(--warn)' }}>● needs a look</span>}
          {item.dueAt && <span className={isOverdue(item.dueAt) && !done ? 'overdue' : ''}>📅 {fmtDate(item.dueAt)}</span>}
          {item.recurrence && <span>🔁 {item.recurrence}</span>}
          {item.priority > 0 && <span>{'!'.repeat(item.priority)}</span>}
          {item.type === 'decision' && item.data.chosen && <span>✔ chose {String(item.data.chosen)}</span>}
          {item.people.map((p) => (
            <span key={p}>@{p}</span>
          ))}
          {item.tags.map((t) => (
            <span key={t}>#{t}</span>
          ))}
        </div>
      </div>
      <span className={`chip t-${item.type}`}>{TYPE_LABEL[item.type]}</span>
    </div>
  )
}

export function ItemList({ items, empty, onOpen }: { items: Item[]; empty: string; onOpen: (i: Item) => void }): ReactElement {
  if (!items.length) return <div className="empty"><Icon name="note" size={28} />{empty}</div>
  return (
    <div className="list">
      {items.map((i) => (
        <ItemRow key={i.id} item={i} onOpen={onOpen} />
      ))}
    </div>
  )
}

// ---------------- item editor ----------------

const lines = (s: string): string[] => s.split('\n').map((x) => x.trim()).filter(Boolean)

export function ItemEditor({ item, onClose }: { item: Item; onClose: () => void }): ReactElement {
  const [d, setD] = useState<Item>(item)
  const [atts] = useData<Attachment[]>(() => window.one.attachments.list(item.id), [item.id], [])
  const set = (patch: Partial<Item>): void => setD({ ...d, ...patch })
  const setData = (patch: Record<string, unknown>): void => setD({ ...d, data: { ...d.data, ...patch } })

  useEffect(() => {
    setD(item)
  }, [item])
  useEffect(() => {
    const k = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])

  const save = async (): Promise<void> => {
    await guard(
      window.one.items.update(item.id, {
        type: d.type,
        title: d.title,
        body: d.body,
        status: d.status,
        dueAt: d.dueAt,
        remindAt: d.remindAt,
        priority: d.priority,
        recurrence: d.recurrence,
        tags: d.tags,
        people: d.people,
        data: d.data,
        sortState: 2
      }),
      'Saved'
    )
    onClose()
  }

  const options = (d.data.options ?? []) as { name: string; pros: string[]; cons: string[] }[]

  return (
    <>
      <div className="drawer-bg" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-label={`Edit ${d.title}`}>
        <div className="row">
          <select className="in" style={{ width: 160 }} value={d.type} onChange={(e) => set({ type: e.target.value as ItemType })}>
            {(['task', 'decision', 'conversation', 'note'] as ItemType[]).map((t) => (
              <option key={t} value={t}>
                {TYPE_ICON[t]} {TYPE_LABEL[t]}
              </option>
            ))}
          </select>
          <div className="grow" />
          <button className="btn ghost" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <input className="in" style={{ fontSize: 17, fontWeight: 600 }} value={d.title} onChange={(e) => set({ title: e.target.value })} />
        <textarea className="in" rows={4} placeholder="Details" value={d.body} onChange={(e) => set({ body: e.target.value })} />
        {d.rawDump && d.rawDump !== d.title && <div className="small muted">You said: “{d.rawDump}”</div>}

        {d.type === 'task' && (
          <div className="grid2">
            <label className="field">
              Due
              <input className="in" type="datetime-local" value={toLocalInput(d.dueAt)} onChange={(e) => set({ dueAt: fromLocalInput(e.target.value) })} />
            </label>
            <label className="field">
              Remind me
              <input className="in" type="datetime-local" value={toLocalInput(d.remindAt)} onChange={(e) => set({ remindAt: fromLocalInput(e.target.value) })} />
            </label>
            <label className="field">
              Priority
              <select className="in" value={d.priority} onChange={(e) => set({ priority: Number(e.target.value) })}>
                <option value={0}>None</option>
                <option value={1}>Low</option>
                <option value={2}>Medium</option>
                <option value={3}>High</option>
              </select>
            </label>
            <label className="field">
              Repeats
              <select className="in" value={d.recurrence ?? ''} onChange={(e) => set({ recurrence: (e.target.value || null) as Recurrence | null })}>
                <option value="">Never</option>
                <option value="daily">Daily</option>
                <option value="weekdays">Weekdays</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
              </select>
            </label>
          </div>
        )}

        {d.type === 'decision' && (
          <>
            <label className="field">
              The question
              <input className="in" value={String(d.data.question ?? '')} onChange={(e) => setData({ question: e.target.value })} />
            </label>
            {options.map((o, i) => (
              <div key={i} className="card" style={{ padding: 10 }}>
                <div className="row">
                  <input
                    className="in"
                    value={o.name}
                    onChange={(e) => setData({ options: options.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })}
                  />
                  <button className={`btn${d.data.chosen === o.name ? ' primary' : ''}`} onClick={() => setData({ chosen: o.name })}>
                    {d.data.chosen === o.name ? 'Chosen' : 'Choose'}
                  </button>
                  <button className="btn ghost" aria-label="Remove option" onClick={() => setData({ options: options.filter((_, j) => j !== i) })}>
                    ✕
                  </button>
                </div>
                <div className="grid2" style={{ marginTop: 8 }}>
                  <label className="field">
                    Pros (one per line)
                    <textarea className="in" value={o.pros.join('\n')} onChange={(e) => setData({ options: options.map((x, j) => (j === i ? { ...x, pros: lines(e.target.value) } : x)) })} />
                  </label>
                  <label className="field">
                    Cons (one per line)
                    <textarea className="in" value={o.cons.join('\n')} onChange={(e) => setData({ options: options.map((x, j) => (j === i ? { ...x, cons: lines(e.target.value) } : x)) })} />
                  </label>
                </div>
              </div>
            ))}
            <button className="btn" onClick={() => setData({ options: [...options, { name: `Option ${options.length + 1}`, pros: [], cons: [] }] })}>
              + Add option
            </button>
            <label className="field">
              Why I chose it
              <textarea className="in" value={String(d.data.rationale ?? '')} onChange={(e) => setData({ rationale: e.target.value })} />
            </label>
            <div className="grid2">
              <label className="field">
                Review on
                <input className="in" type="date" value={String(d.data.reviewOn ?? '').slice(0, 10)} onChange={(e) => setData({ reviewOn: e.target.value || null })} />
              </label>
              <label className="field">
                How it turned out
                <input className="in" value={String(d.data.outcome ?? '')} onChange={(e) => setData({ outcome: e.target.value })} />
              </label>
            </div>
          </>
        )}

        {d.type === 'conversation' && (
          <>
            <label className="field">
              When
              <input className="in" type="datetime-local" value={toLocalInput((d.data.occurredAt as string) ?? null)} onChange={(e) => setData({ occurredAt: fromLocalInput(e.target.value) })} />
            </label>
            <label className="field">
              Summary
              <textarea className="in" value={String(d.data.summary ?? '')} onChange={(e) => setData({ summary: e.target.value })} />
            </label>
            <label className="field">
              Action items (one per line; they also become tasks when AI sorts)
              <textarea className="in" value={((d.data.actionItems as string[]) ?? []).join('\n')} onChange={(e) => setData({ actionItems: lines(e.target.value) })} />
            </label>
          </>
        )}

        <div className="grid2">
          <label className="field">
            People (comma separated)
            <input className="in" value={d.people.join(', ')} onChange={(e) => set({ people: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} />
          </label>
          <label className="field">
            Tags (comma separated)
            <input className="in" value={d.tags.join(', ')} onChange={(e) => set({ tags: e.target.value.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean) })} />
          </label>
        </div>

        <div>
          <div className="row" style={{ marginBottom: 6 }}>
            <strong className="grow">Files</strong>
            <button className="btn" onClick={() => void guard(window.one.attachments.pick(item.id))}>
              + Attach
            </button>
          </div>
          {atts.length === 0 && <div className="small muted">No files yet. You can also drop files on the capture box.</div>}
          {atts.map((a) => (
            <div key={a.id} className="row small" style={{ padding: '4px 0' }}>
              <span className="grow">📎 {a.name}</span>
              <button className="btn ghost" onClick={() => void window.one.attachments.open(a.path)}>
                Open
              </button>
              <button className="btn ghost danger" onClick={() => void guard(window.one.attachments.remove(a.id))}>
                Remove
              </button>
            </div>
          ))}
        </div>

        <div className="row wrap" style={{ marginTop: 'auto', paddingTop: 10 }}>
          <button className="btn primary" onClick={() => void save()}>
            Save
          </button>
          {d.type === 'task' && (
            <button className="btn" onClick={() => set({ status: d.status === 'done' ? 'open' : 'done' })}>
              {d.status === 'done' ? 'Mark open' : 'Mark done'}
            </button>
          )}
          <button className="btn" title="Let Ziko sort it again" onClick={() => void guard(window.one.items.resort(item.id), 'Sorted again').then(onClose)}>
            ✨ Re-sort
          </button>
          <div className="grow" />
          <button
            className="btn danger"
            onClick={() => {
              void guard(window.one.items.remove(item.id), 'Moved to trash (undo in Activity)')
              onClose()
            }}
          >
            Delete
          </button>
        </div>
        <div className="small muted">
          Created {new Date(item.createdAt).toLocaleString()} · updated {new Date(item.updatedAt).toLocaleString()}
        </div>
      </aside>
    </>
  )
}

// ---------------- Ziko dock + toasts ----------------

export function ZikoDock(): ReactElement {
  const ziko = useApp((s) => s.ziko)
  const level = useApp((s) => s.level)
  const mood = useApp((s) => s.mood)
  const mode = useApp((s) => s.voiceMode)
  const status = useApp((s) => s.voiceStatus)
  const text = status || (mode === 'waiting' ? '' : '')
  return (
    <div className="dock">
      {text && mode !== 'off' && <div className="bubble">{text}</div>}
      <button
        className="ziko-btn"
        title={mode === 'speaking' || mode === 'thinking' ? 'Interrupt Ziko' : 'Talk to Ziko'}
        aria-label="Talk to Ziko"
        onClick={() => void voice.talk()}
      >
        <Ziko state={ziko} size={92} mood={mood} level={level} />
      </button>
    </div>
  )
}

export function Toasts(): ReactElement {
  const toasts = useApp((s) => s.toasts)
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind ?? ''}`}>
          {t.text}
        </div>
      ))}
    </div>
  )
}
