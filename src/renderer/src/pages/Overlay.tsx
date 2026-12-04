import { useEffect, useState, type ReactElement } from 'react'
import type { ComputerState } from '@shared/types'

/**
 * Small always-on-top card shown while Ziko controls the browser or screen.
 * It has the Stop button and, when needed, the question "may I do this?".
 */
export function Overlay(): ReactElement {
  const [st, setSt] = useState<ComputerState>({ active: false, stopped: false, pending: null, last: '' })
  useEffect(() => {
    void window.one.computer.state().then(setSt)
    return window.one.on.computer(setSt)
  }, [])
  const p = st.pending
  return (
    <div className="overlay" role={p ? 'alertdialog' : 'status'} aria-live="assertive">
      {p ? (
        <>
          <div className="overlay-head">🤖 Ziko needs your OK</div>
          <div className="overlay-q">{p.summary}</div>
          {p.detail && <div className="overlay-detail">{p.detail}</div>}
          <div className="row" style={{ gap: 8, marginTop: 10 }}>
            <button className="btn primary" autoFocus={false} onClick={() => void window.one.computer.answer(p.id, 'allow')}>
              {p.kind === 'desktop' ? 'Allow once' : 'Yes, do it'}
            </button>
            {p.kind === 'desktop' && (
              <button className="btn" onClick={() => void window.one.computer.answer(p.id, 'allow5')}>
                Allow 5 minutes
              </button>
            )}
            <button className="btn" onClick={() => void window.one.computer.answer(p.id, 'deny')}>
              No
            </button>
            <span className="grow" />
            <button className="btn danger" title="Stop everything (Ctrl+Alt+Esc)" onClick={() => void window.one.computer.stop()}>
              ⏹ Stop
            </button>
          </div>
        </>
      ) : (
        <div className="row" style={{ gap: 10 }}>
          <span className="overlay-dot" />
          <div className="grow">
            <div className="overlay-head">{st.stopped ? 'Ziko stopped' : 'Ziko is working on your computer'}</div>
            <div className="overlay-detail">{st.last || 'Starting…'}</div>
          </div>
          {!st.stopped && (
            <button className="btn danger" title="Stop everything (Ctrl+Alt+Esc)" onClick={() => void window.one.computer.stop()}>
              ⏹ Stop
            </button>
          )}
        </div>
      )}
    </div>
  )
}
