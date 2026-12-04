import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import type { Item } from '@shared/types'
import { navigate } from '../lib/router'
import { rankCommands, type Command } from '../lib/palette'
import { guard, store } from '../lib/store'
import { FEATURES } from '@shared/features'
import { setFeature } from '../lib/features'
import { Icon } from './Icon'
import { focus } from '../lib/focus'
import { TYPE_ICON } from '../lib/format'

export const PAGES: { path: string; label: string; keywords?: string }[] = [
  { path: '/', label: 'Today', keywords: 'home dashboard' },
  { path: '/plan', label: 'Plan', keywords: 'week calendar agenda upcoming' },
  { path: '/review', label: 'Review', keywords: 'weekly end of day reflection summary' },
  { path: '/inbox', label: 'Inbox', keywords: 'confirm sorted' },
  { path: '/ask', label: 'Ask Ziko', keywords: 'chat talk' },
  { path: '/tasks', label: 'Tasks', keywords: 'todo' },
  { path: '/decisions', label: 'Decisions', keywords: 'choices' },
  { path: '/conversations', label: 'Conversations', keywords: 'meetings calls' },
  { path: '/notes', label: 'Notes', keywords: 'ideas' },
  { path: '/mind', label: 'Mind', keywords: 'mood sleep stress' },
  { path: '/schedules', label: 'Schedules', keywords: 'recurring automations' },
  { path: '/scan', label: 'Scan', keywords: 'camera receipt' },
  { path: '/files', label: 'Files', keywords: 'attachments' },
  { path: '/search', label: 'Search' },
  { path: '/activity', label: 'Activity', keywords: 'undo history log' },
  { path: '/features', label: 'Features', keywords: 'switches toggles on off voice camera notifications theme' },
  { path: '/settings', label: 'Settings', keywords: 'preferences backup export import' }
]

/** Ctrl+K: jump anywhere, run an action, or find any task, decision, conversation or note. */
export function Palette({ onClose, onOpenItem }: { onClose: () => void; onOpenItem: (i: Item) => void }): ReactElement {
  const [q, setQ] = useState('')
  const [found, setFound] = useState<Item[]>([])
  const [sel, setSel] = useState(0)
  const ref = useRef<HTMLInputElement>(null)

  useEffect(() => ref.current?.focus(), [])
  useEffect(() => {
    const term = q.trim()
    if (term.length < 2) {
      setFound([])
      return
    }
    let alive = true
    const t = setTimeout(() => {
      window.one.items.list({ search: term, limit: 8 }).then((r) => alive && setFound(r)).catch(() => undefined)
    }, 120)
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [q])

  const go = (fn: () => void) => (): void => {
    onClose()
    fn()
  }
  const commands = useMemo<Command[]>(() => {
    const term = q.trim()
    const list: Command[] = PAGES.map((p) => ({ id: p.path, label: `Go to ${p.label}`, keywords: `${p.label} ${p.keywords ?? ''}`, run: go(() => navigate(p.path)) }))
    list.push(
      { id: 'brief', label: 'Brief me', keywords: 'morning briefing', run: go(() => navigate('/ask?q=' + encodeURIComponent('Give me my briefing for today.'))) },
      { id: 'focus', label: 'Start a 25 minute focus timer', keywords: 'pomodoro timer', run: go(() => focus.start(term && !term.toLowerCase().startsWith('focus') ? term : 'Focus time', 25)) },
      { id: 'voice', label: 'Talk to Ziko', keywords: 'voice mic', run: go(() => navigate('/ask?voice=1')) }
    )
    const cfg = store.get().settings
    if (cfg) {
      for (const f of FEATURES) {
        const on = cfg[f.key]
        list.push({ id: 'f-' + f.key, label: `Turn ${on ? 'off' : 'on'} ${f.label}`, keywords: `${f.keywords ?? ''} ${on ? 'disable stop mute' : 'enable start'} ${f.group}`, run: go(() => void setFeature(f.key, !on)) })
      }
    }
    return rankCommands(list, term).slice(0, 7)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q])
  const capture: Command | null = q.trim().length > 1 ? { id: 'capture', label: `Capture “${q.trim()}” as a dump`, run: go(() => void guard(window.one.items.capture(q.trim()), 'Captured. Ziko will sort it.')) } : null
  const rows: { key: string; icon: string; text: string; run: () => void }[] = [
    ...found.map((i) => ({ key: i.id, icon: TYPE_ICON[i.type], text: i.title, run: go(() => onOpenItem(i)) })),
    ...commands.map((c) => ({ key: c.id, icon: c.id.startsWith('f-') ? 'i:sliders' : '→', text: c.label, run: c.run })),
    ...(capture ? [{ key: capture.id, icon: '+', text: capture.label, run: capture.run }] : [])
  ]
  const idx = Math.min(sel, Math.max(0, rows.length - 1))

  return (
    <div className="drawer-bg palette-bg" onClick={onClose}>
      <div className="palette" role="dialog" aria-label="Command palette" onClick={(e) => e.stopPropagation()}>
        <input
          ref={ref}
          className="in"
          placeholder="Search everything, jump to a page, or type a dump…"
          value={q}
          onChange={(e) => {
            setQ(e.target.value)
            setSel(0)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose()
            else if (e.key === 'ArrowDown') {
              e.preventDefault()
              setSel(Math.min(idx + 1, rows.length - 1))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setSel(Math.max(idx - 1, 0))
            } else if (e.key === 'Enter') rows[idx]?.run()
          }}
        />
        <div className="palette-list">
          {rows.map((r, n) => (
            <button key={r.key} className={`palette-row${n === idx ? ' on' : ''}`} onMouseEnter={() => setSel(n)} onClick={r.run}>
              <span className="ico">{r.icon.startsWith('i:') ? <Icon name={r.icon.slice(2)} size={16} /> : r.icon}</span>
              <span className="grow">{r.text}</span>
            </button>
          ))}
          {!rows.length && <div className="empty">Type to search.</div>}
        </div>
        <div className="small muted">↑↓ to move · Enter to choose · Esc to close</div>
      </div>
    </div>
  )
}
