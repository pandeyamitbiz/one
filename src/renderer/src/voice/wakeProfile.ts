import { dtwPrefix, type Mfcc } from './features'

/**
 * "Teach Ziko my voice": what Ziko learned from a few recordings of the wake phrase.
 * positives = "Hey Ziko" said by the owner, negatives = look-alikes that must NOT wake Ziko.
 * Everything stays on this laptop (localStorage).
 */
export interface WakeSample {
  features: Mfcc
  /** what Whisper wrote for this recording */
  text: string
}

export interface WakeProfile {
  version: 1
  positives: WakeSample[]
  negatives: WakeSample[]
}

export const MIN_POSITIVES = 3
export const DEFAULT_SENSITIVITY = 0.5

export const emptyProfile = (): WakeProfile => ({ version: 1, positives: [], negatives: [] })

export const isTrained = (p: WakeProfile | null | undefined): p is WakeProfile => !!p && p.positives.length >= MIN_POSITIVES

export interface Verdict {
  accepted: boolean
  reason: 'untrained' | 'too-different' | 'closer-to-lookalike' | 'match' | 'no-speech'
  /** distance to your own "Hey Ziko" recordings (lower = more alike) */
  distance: number
  /** limit that distance must stay under */
  limit: number
  /** distance to the closest look-alike you taught it to reject */
  lookalike: number
}

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n))

function nearestTwo(sample: Mfcc, others: WakeSample[]): number {
  const ds = others.map((o) => dtwPrefix(o.features, sample)).sort((a, b) => a - b)
  if (!ds.length) return Infinity
  return ds.length > 1 ? (ds[0] + ds[1]) / 2 : ds[0]
}

/** How far apart the owner's own recordings are from each other: sets how forgiving the limit can be. */
export function calibrate(p: WakeProfile): { mean: number; sd: number } {
  const loo = p.positives.map((s, i) => {
    const rest = p.positives.filter((_, j) => j !== i)
    return Math.min(...rest.map((o) => dtwPrefix(o.features, s.features)))
  })
  const mean = loo.reduce((a, b) => a + b, 0) / loo.length
  const sd = Math.sqrt(loo.reduce((a, b) => a + (b - mean) ** 2, 0) / loo.length)
  return { mean, sd }
}

/**
 * Decide whether a clip that Whisper heard as "Hey Ziko" really sounds like the owner saying it.
 * sensitivity: 0 = strict (fewest false wakes), 1 = loose (fewest missed wakes).
 */
export function judge(p: WakeProfile | null, features: Mfcc, sensitivity = DEFAULT_SENSITIVITY): Verdict {
  if (!isTrained(p)) return { accepted: true, reason: 'untrained', distance: 0, limit: 0, lookalike: Infinity }
  if (features.length < 8) return { accepted: false, reason: 'no-speech', distance: Infinity, limit: 0, lookalike: Infinity }
  const s = clamp01(sensitivity)
  const { mean, sd } = calibrate(p)
  const base = Math.max(mean + 1.5 * sd, mean * 1.15)
  const limit = base * (0.75 + 0.65 * s)
  const distance = nearestTwo(features, p.positives)
  const lookalike = nearestTwo(features, p.negatives)
  const margin = 1.2 - 0.4 * s // strict wants to be clearly closer to "Ziko" than to a look-alike
  if (distance > limit) return { accepted: false, reason: 'too-different', distance, limit, lookalike }
  if (lookalike < distance * margin) return { accepted: false, reason: 'closer-to-lookalike', distance, limit, lookalike }
  return { accepted: true, reason: 'match', distance, limit, lookalike }
}

const KEY = 'one.wakeProfile'
const SENS_KEY = 'one.wakeSensitivity'

export function loadProfile(): WakeProfile | null {
  try {
    const raw = localStorage.getItem(KEY)
    const p = raw ? (JSON.parse(raw) as WakeProfile) : null
    return p && p.version === 1 ? p : null
  } catch {
    return null
  }
}
export function saveProfile(p: WakeProfile | null): void {
  if (!p || (!p.positives.length && !p.negatives.length)) localStorage.removeItem(KEY)
  else localStorage.setItem(KEY, JSON.stringify(p))
}
export function loadSensitivity(): number {
  const v = Number(localStorage.getItem(SENS_KEY))
  return localStorage.getItem(SENS_KEY) === null || Number.isNaN(v) ? DEFAULT_SENSITIVITY : clamp01(v)
}
export function saveSensitivity(v: number): void {
  localStorage.setItem(SENS_KEY, String(clamp01(v)))
}
/** Forget the voice lessons and go back to the default setting. */
export function resetWake(): void {
  localStorage.removeItem(KEY)
  localStorage.removeItem(SENS_KEY)
}
