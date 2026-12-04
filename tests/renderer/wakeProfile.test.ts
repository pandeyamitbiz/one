import { describe, it, expect } from 'vitest'
import { mfcc, dtwPrefix } from '../../src/renderer/src/voice/features'
import { emptyProfile, judge, type WakeProfile } from '../../src/renderer/src/voice/wakeProfile'

/** Deterministic pseudo-random numbers so the test is stable. */
function rng(seed: number): () => number {
  let x = seed
  return () => ((x = (x * 1664525 + 1013904223) >>> 0) / 4294967296)
}

type Seg = { f1: number; f2: number; ms: number; noise?: number }

/** Crude vowel/consonant synthesiser: a buzzing voice shaped by two resonances (formants). */
function say(segs: Seg[], seed: number, tempo = 1): Float32Array {
  const r = rng(seed)
  const f0 = 110 + r() * 40
  const out: number[] = []
  let ph = 0
  for (const s of segs) {
    const n = Math.floor(((s.ms * tempo * (0.92 + r() * 0.16)) / 1000) * 16000)
    for (let i = 0; i < n; i++) {
      ph += (2 * Math.PI * f0) / 16000
      let v = 0
      for (let h = 1; h < 40; h++) {
        const f = h * f0
        const g = Math.exp(-(((f - s.f1) / 150) ** 2)) + Math.exp(-(((f - s.f2) / 250) ** 2)) * 0.7
        v += g * Math.sin(h * ph) / h
      }
      const env = Math.min(1, i / 300, (n - i) / 300)
      out.push((v * 0.5 + (r() - 0.5) * (s.noise ?? 0.02)) * env)
    }
  }
  return Float32Array.from(out)
}

const ZIKO: Seg[] = [{ f1: 300, f2: 2300, ms: 200 }, { f1: 500, f2: 900, ms: 220 }]
const word = (first: Seg): Seg[] => [first, ...ZIKO]
const HEY: Seg = { f1: 600, f2: 1800, ms: 150 }
const phrase = (first: Seg[], seed: number, tempo = 1): Float32Array => say([HEY, ...first], seed, tempo)
// look-alikes differ in the first sound
const RIKO = word({ f1: 400, f2: 1300, ms: 90 })
const PIKO = word({ f1: 1500, f2: 3000, ms: 90, noise: 0.5 })
const VIKO = word({ f1: 250, f2: 700, ms: 90 })
const ZIKO_W = word({ f1: 350, f2: 2800, ms: 90, noise: 0.15 })

function train(withNegatives: boolean): WakeProfile {
  const p = emptyProfile()
  for (let i = 0; i < 5; i++) p.positives.push({ features: mfcc(phrase(ZIKO_W, 10 + i, 0.9 + i * 0.05)), text: 'hey ziko' })
  if (withNegatives) {
    ;[RIKO, PIKO, VIKO].forEach((w, i) => p.negatives.push({ features: mfcc(phrase(w, 50 + i)), text: 'hey riko' }))
  }
  return p
}

describe('voice fingerprint', () => {
  it('is closer for the same word than for another word', () => {
    const a = mfcc(phrase(ZIKO_W, 1))
    const same = dtwPrefix(a, mfcc(phrase(ZIKO_W, 2, 1.1)))
    const other = dtwPrefix(a, mfcc(phrase(VIKO, 3)))
    expect(same).toBeLessThan(other)
  })
  it('ignores extra words after the phrase', () => {
    const t = mfcc(phrase(ZIKO_W, 1))
    const long = Float32Array.from([...phrase(ZIKO_W, 2), ...say([{ f1: 700, f2: 1200, ms: 600 }], 9)])
    expect(dtwPrefix(t, mfcc(long))).toBeLessThan(dtwPrefix(t, mfcc(phrase(PIKO, 4))))
  })
})

describe('voice training decision', () => {
  it('lets everything through until trained', () => {
    expect(judge(null, mfcc(phrase(RIKO, 1))).accepted).toBe(true)
    expect(judge(emptyProfile(), mfcc(phrase(RIKO, 1))).reason).toBe('untrained')
  })
  it('accepts new takes of "Hey Ziko"', () => {
    const p = train(true)
    for (let i = 0; i < 4; i++) expect(judge(p, mfcc(phrase(ZIKO_W, 200 + i, 0.95 + i * 0.04))).accepted).toBe(true)
  })
  it('rejects Riko, Piko and Viko after training with look-alikes', () => {
    const p = train(true)
    for (const [name, w] of [['riko', RIKO], ['piko', PIKO], ['viko', VIKO]] as const)
      for (let i = 0; i < 3; i++) expect(judge(p, mfcc(phrase(w, 300 + i, 1 + i * 0.05))).accepted, name).toBe(false)
  })
  it('strict is harder to pass than loose', () => {
    const p = train(false)
    const probe = mfcc(phrase(ZIKO_W, 77, 1.25))
    const strict = judge(p, probe, 0)
    const loose = judge(p, probe, 1)
    expect(strict.limit).toBeLessThan(loose.limit)
    expect(loose.distance).toBe(strict.distance)
  })
  it('rejects empty or silent clips once trained', () => {
    expect(judge(train(true), mfcc(new Float32Array(16000))).accepted).toBe(false)
  })
})
