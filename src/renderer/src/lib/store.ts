import { useSyncExternalStore } from 'react'
import type { ZikoState, MoodLog, Settings } from '@shared/types'
import { TRANSIENT } from '../ziko/model'

/** Tiny global store (no extra dependencies). */
function createStore<T>(initial: T) {
  let state = initial
  const subs = new Set<() => void>()
  return {
    get: () => state,
    set: (patch: Partial<T>) => {
      state = { ...state, ...patch }
      subs.forEach((s) => s())
    },
    subscribe: (fn: () => void) => {
      subs.add(fn)
      return () => subs.delete(fn)
    }
  }
}

export interface AppState {
  ziko: ZikoState
  /** 0..1 live mic/voice level */
  level: number
  mood: MoodLog | null
  settings: Settings | null
  /** bumps whenever data changes in the main process */
  version: number
  toasts: { id: number; text: string; kind?: 'error' | 'info' }[]
  voiceMode: 'off' | 'waiting' | 'listening' | 'transcribing' | 'thinking' | 'speaking'
  voiceStatus: string
  chatSessionId: string | null
  lastHeard: string
}

export const store = createStore<AppState>({
  ziko: 'idle',
  level: 0,
  mood: null,
  settings: null,
  version: 0,
  toasts: [],
  voiceMode: 'off',
  voiceStatus: '',
  chatSessionId: null,
  lastHeard: ''
})

export function useApp<K>(select: (s: AppState) => K): K {
  return useSyncExternalStore(store.subscribe, () => select(store.get()))
}

let revert: ReturnType<typeof setTimeout> | undefined
/** Set Ziko's state; one-shot states (done, error, reminder…) fall back to the voice state or idle. */
export function setZiko(s: ZikoState): void {
  clearTimeout(revert)
  store.set({ ziko: s })
  const ms = TRANSIENT[s]
  if (ms) {
    revert = setTimeout(() => {
      const v = store.get().voiceMode
      store.set({ ziko: v === 'listening' ? 'listening' : v === 'speaking' ? 'speaking' : 'idle' })
    }, ms)
  }
}

let toastId = 0
export function toast(text: string, kind: 'error' | 'info' = 'info'): void {
  const id = ++toastId
  store.set({ toasts: [...store.get().toasts, { id, text, kind }].slice(-3) })
  setTimeout(() => store.set({ toasts: store.get().toasts.filter((t) => t.id !== id) }), kind === 'error' ? 7000 : 3500)
}

export async function guard<T>(p: Promise<T>, okText?: string): Promise<T | undefined> {
  try {
    const r = await p
    if (okText) toast(okText)
    return r
  } catch (e) {
    toast(String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), 'error')
    return undefined
  }
}
