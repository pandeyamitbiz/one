import { useEffect, useState, type ReactElement } from 'react'
import { focus, formatRemaining, type FocusState } from '../lib/focus'

export function FocusBar(): ReactElement | null {
  const [f, setF] = useState<FocusState | null>(focus.get())
  const [, tick] = useState(0)
  useEffect(() => focus.subscribe(setF), [])
  useEffect(() => {
    if (!f) return
    const t = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [f])
  if (!f) return null
  const left = f.endsAt - Date.now()
  const pct = Math.min(100, Math.max(0, 100 - (left / (f.minutes * 60000)) * 100))
  return (
    <div className="focusbar" role="timer" aria-label="Focus timer">
      <div className="row">
        <strong>🎯 {formatRemaining(left)}</strong>
        <span className="grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.title}</span>
        <button className="btn small" onClick={() => focus.finish()}>Done early</button>
        <button className="btn small ghost" aria-label="Cancel focus" onClick={() => focus.stop()}>✕</button>
      </div>
      <div className="bar"><i style={{ width: `${pct}%` }} /></div>
    </div>
  )
}
