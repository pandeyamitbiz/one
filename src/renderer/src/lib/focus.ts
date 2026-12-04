import { setZiko, store, toast } from './store'
import { speak } from '../voice/tts'

export interface FocusState {
  title: string
  itemId: string | null
  minutes: number
  endsAt: number
}

export function formatRemaining(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

type Listener = (f: FocusState | null) => void
let current: FocusState | null = null
let timer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<Listener>()
const emit = (): void => listeners.forEach((l) => l(current))

export const focus = {
  get: (): FocusState | null => current,
  subscribe(l: Listener): () => void {
    listeners.add(l)
    return () => listeners.delete(l)
  },
  start(title: string, minutes = 25, itemId: string | null = null): void {
    clearTimeout(timer)
    current = { title, itemId, minutes, endsAt: Date.now() + minutes * 60000 }
    setZiko('working')
    toast(`Focus started: ${minutes} min. Ziko will keep quiet.`)
    timer = setTimeout(() => focus.finish(), minutes * 60000)
    emit()
  },
  finish(): void {
    if (!current) return
    const f = current
    current = null
    clearTimeout(timer)
    setZiko('done')
    toast(`Focus done: ${f.minutes} min on “${f.title}”. Take a short break.`)
    void window.one.notifyDesktop('Focus done', `${f.minutes} minutes on “${f.title}”. Take a short break.`).catch(() => undefined)
    if (store.get().settings) void speak(`Nice work. ${f.minutes} minutes done. Take a short break.`).catch(() => undefined)
    emit()
  },
  /** After the laptop wakes from sleep, timers may have been paused: finish if the time has passed. */
  check(): void {
    if (current && Date.now() >= current.endsAt) focus.finish()
  },
  stop(): void {
    clearTimeout(timer)
    current = null
    setZiko('idle')
    emit()
  }
}
