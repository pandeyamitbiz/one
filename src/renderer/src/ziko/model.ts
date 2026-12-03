import type { ZikoState } from '@shared/types'

export type Expr =
  | 'idle' | 'happy' | 'love' | 'wow' | 'sleepy' | 'think' | 'error' | 'dizzy'
  | 'angry' | 'wink' | 'star' | 'loading' | 'success' | 'cry' | 'meh' | 'focus'

export const EXPRESSIONS: Expr[] = [
  'idle', 'happy', 'love', 'wow', 'sleepy', 'think', 'error', 'dizzy',
  'angry', 'wink', 'star', 'loading', 'success', 'cry', 'meh', 'focus'
]

export type Motion = 'sway' | 'hop' | 'spin' | 'squish' | 'nod' | 'dance' | 'sleep' | 'shake' | 'tilt' | 'bob'
export type Hat = 'none' | 'party' | 'grad' | 'phones' | 'crown' | 'beanie' | 'chef'
export const HATS: Hat[] = ['none', 'party', 'grad', 'phones', 'crown', 'beanie', 'chef']

export interface Mood {
  mood: number | null
  energy: number | null
  stress: number | null
}

export interface Look {
  expr: Expr
  motion: Motion
  /** antenna glow pulse speed (Hz) */
  glowHz: number
  hat?: Hat
  mouth?: boolean
}

/** States that play once and then go back to idle. */
export const TRANSIENT: Partial<Record<ZikoState, number>> = { done: 2200, error: 2600, reminder: 3000, love: 2000, happy: 2000 }

/** Map what the app is doing (and how the user feels) to how Ziko looks. This is the "auto-set" brain. */
export function lookFor(state: ZikoState, mood: Mood | null, hour: number): Look {
  switch (state) {
    case 'listening':
      return { expr: 'focus', motion: 'bob', glowHz: 2, hat: 'phones' }
    case 'thinking':
      return { expr: 'loading', motion: 'tilt', glowHz: 1.5 }
    case 'working':
      return { expr: 'focus', motion: 'bob', glowHz: 4 }
    case 'speaking':
      return { expr: 'happy', motion: 'bob', glowHz: 2, hat: 'phones', mouth: true }
    case 'done':
      return { expr: 'success', motion: 'hop', glowHz: 1 }
    case 'error':
      return { expr: 'error', motion: 'shake', glowHz: 6 }
    case 'reminder':
      return { expr: 'wow', motion: 'nod', glowHz: 3 }
    case 'sleepy':
      return { expr: 'sleepy', motion: 'sleep', glowHz: 0.25 }
    case 'happy':
      return { expr: 'happy', motion: 'dance', glowHz: 1.5 }
    case 'love':
      return { expr: 'love', motion: 'hop', glowHz: 1.5 }
    case 'idle':
    default: {
      if (hour >= 23 || hour < 5) return { expr: 'sleepy', motion: 'sleep', glowHz: 0.25 }
      if (mood) {
        if (mood.stress !== null && mood.stress >= 4) return { expr: 'cry', motion: 'sway', glowHz: 0.4 }
        if (mood.mood !== null && mood.mood <= -1) return { expr: 'meh', motion: 'sway', glowHz: 0.4 }
        if (mood.energy !== null && mood.energy <= 2) return { expr: 'sleepy', motion: 'sway', glowHz: 0.3 }
        if (mood.mood !== null && mood.mood >= 2) return { expr: 'happy', motion: 'sway', glowHz: 0.6 }
      }
      return { expr: 'idle', motion: 'sway', glowHz: 0.5 }
    }
  }
}

/** Superellipse |x/a|^n + |y/b|^n = 1 as an SVG path. n=2 oval, ~3.2 friendly, 6 boxy. */
export function superellipse(cx: number, cy: number, a: number, b: number, n: number, steps = 72): string {
  const pts: string[] = []
  for (let i = 0; i < steps; i++) {
    const t = (i / steps) * Math.PI * 2
    const c = Math.cos(t)
    const s = Math.sin(t)
    const x = cx + a * Math.sign(c) * Math.pow(Math.abs(c), 2 / n)
    const y = cy + b * Math.sign(s) * Math.pow(Math.abs(s), 2 / n)
    pts.push(`${x.toFixed(2)},${y.toFixed(2)}`)
  }
  return `M${pts.join('L')}Z`
}

/** Critically-damped-ish spring step. Returns [position, velocity]. */
export function springStep(x: number, v: number, target: number, dt: number, k = 180, c = 14): [number, number] {
  const a = -k * (x - target) - c * v
  const nv = v + a * dt
  return [x + nv * dt, nv]
}

/** Motion offsets at time t (s): jump (px up), rotation (deg), scaleX/scaleY (squash/stretch). */
export function motionAt(m: Motion, t: number): { jy: number; rot: number; sx: number; sy: number; tx: number } {
  const base = { jy: 0, rot: 0, sx: 1, sy: 1, tx: 0 }
  switch (m) {
    case 'sway':
      return { ...base, rot: Math.sin(t * 1.3) * 2.5, jy: Math.sin(t * 2.6) * 1.5 }
    case 'bob':
      return { ...base, jy: Math.abs(Math.sin(t * 4)) * 4 }
    case 'tilt':
      return { ...base, rot: 8 + Math.sin(t * 2) * 2 }
    case 'hop': {
      const p = (t % 1.1) / 1.1
      if (p < 0.12) {
        const q = p / 0.12
        return { ...base, sx: 1 + 0.12 * q, sy: 1 - 0.14 * q } // squash before take-off
      }
      if (p < 0.72) {
        const q = (p - 0.12) / 0.6
        const h = Math.sin(q * Math.PI)
        return { ...base, jy: h * 34, sx: 1 - 0.06 * h, sy: 1 + 0.08 * h } // stretch in the air
      }
      if (p < 0.85) {
        const q = (p - 0.72) / 0.13
        const s = Math.sin(q * Math.PI)
        return { ...base, sx: 1 + 0.14 * s, sy: 1 - 0.16 * s } // squash on landing
      }
      return base
    }
    case 'spin':
      return { ...base, sx: Math.cos(t * 6) }
    case 'squish': {
      const s = Math.abs(Math.sin(t * 5))
      return { ...base, sx: 1 + 0.1 * s, sy: 1 - 0.1 * s }
    }
    case 'nod':
      return { ...base, rot: Math.sin(t * 9) * 6 * Math.max(0, 1 - (t % 2) / 1.2) }
    case 'dance':
      return { ...base, rot: Math.sin(t * 7) * 10, tx: Math.sin(t * 3.5) * 8, jy: Math.abs(Math.sin(t * 7)) * 8 }
    case 'sleep': {
      const b = Math.sin(t * 1.2)
      return { ...base, sx: 1 + 0.025 * b, sy: 1 - 0.025 * b, rot: -4 }
    }
    case 'shake':
      return { ...base, tx: Math.sin(t * 40) * 5 * Math.max(0, 1 - t / 0.8) }
  }
}
