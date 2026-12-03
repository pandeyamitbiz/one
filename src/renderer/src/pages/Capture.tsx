import { useEffect, type ReactElement } from 'react'
import { CaptureBar } from '../components/ui'
import { Ziko } from '../ziko/Ziko'
import { useApp } from '../lib/store'

/** The small always-on-top window opened by Ctrl+Shift+Space. */
export function Capture(): ReactElement {
  const ziko = useApp((s) => s.ziko)
  useEffect(() => {
    document.body.classList.add('transparent')
    const k = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') void window.one.app.hideCapture()
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])
  return (
    <div className="capture-win">
      <div className="capture-card">
        <Ziko state={ziko} size={70} />
        <div className="grow">
          <CaptureBar autoFocus big onDone={() => setTimeout(() => void window.one.app.hideCapture(), 600)} />
          <div className="small muted" style={{ marginTop: 6 }}>
            Enter to save · Esc to close · Ziko sorts it into a task, decision, conversation or note
          </div>
        </div>
      </div>
    </div>
  )
}
