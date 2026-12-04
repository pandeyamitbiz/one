import { useEffect, useRef, useState, type ReactElement } from 'react'
import type { ChatMessage, ChatSession } from '@shared/types'
import { useData } from '../lib/hooks'
import { guard, store, useApp } from '../lib/store'
import { voice } from '../voice/controller'
import { Ziko } from '../ziko/Ziko'

const SUGGESTIONS = [
  'What do I have today?',
  'Remind me to call the CA on Friday at 10am',
  'Kal subah 8 baje gym ka reminder lagao',
  'Help me decide between two job offers',
  'Find my latest invoice PDF in Downloads and summarize it',
  'Every morning at 8, brief me',
  'How have I been sleeping this week?'
]

export function Ask({ startVoice, prefill }: { startVoice?: boolean; prefill?: string }): ReactElement {
  const active = useApp((s) => s.chatSessionId)
  const mode = useApp((s) => s.voiceMode)
  const ziko = useApp((s) => s.ziko)
  const level = useApp((s) => s.level)
  const mood = useApp((s) => s.mood)
  const [sessions] = useData(() => window.one.chat.sessions(), [], [] as ChatSession[])
  const [messages] = useData(() => (active ? window.one.chat.messages(active) : Promise.resolve([])), [active], [] as ChatMessage[])
  const [draft, setDraft] = useState('')
  const [pendingUser, setPendingUser] = useState('')
  const [stream, setStream] = useState('')
  const [busy, setBusy] = useState(false)
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!active && sessions.length) store.set({ chatSessionId: sessions[0].id })
  }, [active, sessions])
  useEffect(() => {
    voice.setSession(active)
  }, [active])
  useEffect(() => {
    if (startVoice) void voice.talk()
  }, [startVoice])
  useEffect(() => {
    const off = window.one.chat.onDelta((id, d) => {
      if (id === store.get().chatSessionId) setStream((s) => s + d)
    })
    return () => {
      off()
    }
  }, [])
  useEffect(() => {
    setStream('')
    setPendingUser('')
  }, [messages.length])
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length, stream])

  const newChat = async (): Promise<void> => {
    const s = await guard(window.one.chat.create())
    if (s) store.set({ chatSessionId: s.id })
  }

  const send = async (text: string): Promise<void> => {
    const t = text.trim()
    if (!t || busy) return
    let id = active
    if (!id) {
      const s = await window.one.chat.create()
      id = s.id
      store.set({ chatSessionId: id })
    }
    setDraft('')
    setPendingUser(t)
    setStream('')
    setBusy(true)
    await guard(window.one.chat.send(id, t))
    setBusy(false)
  }

  const sentPrefill = useRef('')
  useEffect(() => {
    // "?q=…" from Review or the command palette: ask it once.
    if (prefill && sentPrefill.current !== prefill && !busy) {
      sentPrefill.current = prefill
      void send(prefill)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill])

  const attach = async (): Promise<void> => {
    const files = await guard(window.one.attachments.pick(null))
    if (files?.length) setDraft((d) => `${d}${d ? '\n' : ''}${files.map((f) => `[file: ${f.path}]`).join('\n')}\n`)
  }

  return (
    <div className="page" style={{ maxWidth: 1100 }}>
      <div className="chat-layout">
        <div>
          <button className="btn primary" style={{ width: '100%', marginBottom: 10 }} onClick={() => void newChat()}>
            + New chat
          </button>
          <div className="sessions">
            {sessions.map((s) => (
              <div key={s.id} className="row">
                <button className={`nav${s.id === active ? ' on' : ''}`} onClick={() => store.set({ chatSessionId: s.id })}>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.title}</span>
                </button>
                <button
                  className="btn ghost small"
                  aria-label="Delete chat"
                  onClick={() => {
                    void guard(window.one.chat.remove(s.id))
                    if (s.id === active) store.set({ chatSessionId: null })
                  }}
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        </div>
        <div>
          <div className="row" style={{ marginBottom: 12 }}>
            <Ziko state={ziko} size={64} mood={mood} level={level} />
            <div className="grow">
              <h1 style={{ margin: 0 }}>Ask Ziko</h1>
              <div className="muted small">
                Ziko can create, change and delete anything in One, work with files in your allowed folders, set schedules and track
                your mood. Talk in English, हिंदी or Hinglish.
              </div>
            </div>
            <button className={`btn${mode !== 'off' ? ' primary' : ''}`} onClick={() => void (mode === 'off' ? voice.talk() : voice.stop())}>
              {mode === 'off' ? '🎙 Talk' : mode === 'waiting' ? '👂 Waiting for “Hey Ziko” · stop' : '⏹ Stop voice'}
            </button>
          </div>
          <div className="chat">
            {!messages.length && !pendingUser && (
              <div className="chips">
                {SUGGESTIONS.map((s) => (
                  <button key={s} className="chip" onClick={() => void send(s)}>
                    {s}
                  </button>
                ))}
              </div>
            )}
            {messages.map((m) => (
              <div key={m.id} className={`msg ${m.role}`}>
                {m.content}
              </div>
            ))}
            {pendingUser && <div className="msg user">{pendingUser}</div>}
            {(stream || busy) && <div className="msg assistant">{stream || '…'}</div>}
            <div ref={endRef} />
          </div>
          <div className="capture" style={{ marginTop: 14, position: 'sticky', bottom: 10 }}>
            <textarea
              rows={2}
              placeholder="Message Ziko… (Enter to send, Shift+Enter for a new line)"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  void send(draft)
                }
              }}
            />
            <button className="btn icon-btn" title="Attach files" aria-label="Attach files" onClick={() => void attach()}>
              📎
            </button>
            {busy ? (
              <button className="btn" onClick={() => active && void window.one.chat.stop(active)}>
                Stop
              </button>
            ) : (
              <button className="btn primary" onClick={() => void send(draft)}>
                Send
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
