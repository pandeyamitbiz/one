import { isHindi, speakable } from './text'
import { store } from '../lib/store'

/**
 * Ziko's voice. First choice: natural neural voices synthesized by the main process (needs internet).
 * Fallback: the voices installed in Windows (speechSynthesis), which also work offline.
 */
let preferred = ''
let current: HTMLAudioElement | null = null
let stopCurrent: (() => void) | null = null
/** After a failed neural request, use the Windows voices for a while instead of retrying every sentence. */
let neuralBackoffUntil = 0
let generation = 0

export function setPreferredVoice(name: string): void {
  preferred = name
}

export function listVoices(): SpeechSynthesisVoice[] {
  return window.speechSynthesis?.getVoices() ?? []
}

function pickVoice(text: string): SpeechSynthesisVoice | undefined {
  const voices = listVoices()
  if (isHindi(text)) return voices.find((v) => v.lang.toLowerCase().startsWith('hi'))
  if (preferred) {
    const v = voices.find((x) => x.name === preferred)
    if (v) return v
  }
  return (
    voices.find((v) => /natural/i.test(v.name) && v.lang === 'en-IN') ??
    voices.find((v) => v.lang === 'en-IN') ??
    voices.find((v) => /natural/i.test(v.name) && v.lang.startsWith('en')) ??
    voices.find((v) => v.lang.startsWith('en'))
  )
}

const cache = new Map<string, Promise<Uint8Array | null>>()

function fetchNeural(clean: string): Promise<Uint8Array | null> {
  if (Date.now() < neuralBackoffUntil) return Promise.resolve(null)
  let p = cache.get(clean)
  if (!p) {
    p = window.one.tts.synth(clean).catch(() => {
      neuralBackoffUntil = Date.now() + 60_000
      return null
    })
    cache.set(clean, p)
    if (cache.size > 20) cache.delete(cache.keys().next().value!)
  }
  return p
}

/** Start synthesizing a sentence ahead of time so the next one plays without a gap. */
export function prefetch(text: string): void {
  const clean = speakable(text)
  if (clean) void fetchNeural(clean)
}

/** Forget cached audio (call when the voice setting changes). */
export function clearVoiceCache(): void {
  cache.clear()
}

function playBytes(bytes: Uint8Array, my: number, onBoundary?: () => void): Promise<boolean> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'audio/mpeg' }))
    const a = new Audio(url)
    current = a
    const done = (ok: boolean): void => {
      URL.revokeObjectURL(url)
      if (current === a) current = null
      stopCurrent = null
      resolve(ok)
    }
    stopCurrent = () => done(true)
    a.onended = () => done(true)
    a.onerror = () => done(false)
    a.onplay = () => onBoundary?.()
    if (my !== generation) return done(true)
    a.play().catch(() => done(false))
  })
}

function speakSystem(clean: string, onBoundary?: () => void): Promise<void> {
  if (!window.speechSynthesis) return Promise.resolve()
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(clean)
    const v = pickVoice(clean)
    if (v) {
      u.voice = v
      u.lang = v.lang
    } else if (isHindi(clean)) u.lang = 'hi-IN'
    u.rate = 1.03
    u.onend = () => resolve()
    u.onerror = () => resolve()
    if (onBoundary) u.onboundary = onBoundary
    window.speechSynthesis.speak(u)
  })
}

export async function speak(text: string, onBoundary?: () => void, force = false): Promise<void> {
  if (!force && store.get().settings?.voiceRepliesEnabled === false) return
  const clean = speakable(text)
  if (!clean) return
  const my = generation
  const bytes = await fetchNeural(clean)
  if (my !== generation) return // interrupted while synthesizing
  if (bytes && (await playBytes(bytes, my, onBoundary))) return
  if (my !== generation) return
  await speakSystem(clean, onBoundary)
}

export function stopSpeaking(): void {
  generation++
  stopCurrent?.()
  current?.pause()
  window.speechSynthesis?.cancel()
}
