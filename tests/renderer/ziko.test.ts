import { describe, it, expect } from 'vitest'
import { EXPRESSIONS, lookFor, motionAt, superellipse, springStep } from '../../src/renderer/src/ziko/model'
import { byDay, insights } from '../../src/renderer/src/lib/insights'
import type { MoodLog } from '../../src/shared/types'

describe('Ziko', () => {
  it('has 16 expressions', () => expect(new Set(EXPRESSIONS).size).toBe(16))
  it('picks its look automatically from the app state', () => {
    expect(lookFor('listening', null, 12)).toMatchObject({ expr: 'focus', hat: 'phones' })
    expect(lookFor('thinking', null, 12).expr).toBe('loading')
    expect(lookFor('done', null, 12)).toMatchObject({ expr: 'success', motion: 'hop' })
    expect(lookFor('error', null, 12).motion).toBe('shake')
    expect(lookFor('speaking', null, 12).mouth).toBe(true)
  })
  it('mirrors mood and time of day when idle', () => {
    expect(lookFor('idle', null, 2).expr).toBe('sleepy')
    expect(lookFor('idle', { mood: -2, energy: 3, stress: 2 }, 12).expr).toBe('meh')
    expect(lookFor('idle', { mood: 2, energy: 4, stress: 1 }, 12).expr).toBe('happy')
    expect(lookFor('idle', { mood: 0, energy: 3, stress: 5 }, 12).expr).toBe('cry')
    expect(lookFor('idle', null, 12).expr).toBe('idle')
  })
  it('draws a closed superellipse', () => {
    const d = superellipse(100, 100, 50, 40, 3.2, 8)
    expect(d.startsWith('M150.00,100.00')).toBe(true)
    expect(d.endsWith('Z')).toBe(true)
  })
  it('hops with squash and stretch', () => {
    expect(motionAt('hop', 0.05).sy).toBeLessThan(1)
    expect(motionAt('hop', 0.45).jy).toBeGreaterThan(20)
    expect(motionAt('hop', 0.86).sx).toBeGreaterThan(1)
  })
  it('springs settle on the target', () => {
    let x = 0
    let v = 0
    for (let i = 0; i < 400; i++) [x, v] = springStep(x, v, 1, 1 / 60)
    expect(Math.abs(x - 1)).toBeLessThan(0.01)
  })
})

describe('insights', () => {
  const now = new Date(2026, 11, 20, 12)
  const log = (daysAgo: number, mood: number, sleep: number, stress = 2): MoodLog => ({
    id: String(daysAgo),
    at: new Date(2026, 11, 20 - daysAgo, 9).toISOString(),
    mood,
    energy: 3,
    stress,
    sleepHours: sleep,
    note: '',
    source: 'checkin'
  })
  it('averages per day', () => {
    const d = byDay([log(0, 2, 8), log(0, 0, 8)], 3, now)
    expect(d).toHaveLength(3)
    expect(d[2].mood).toBe(1)
    expect(d[0].mood).toBeNull()
  })
  it('spots sleep/mood links and high stress', () => {
    const logs = [log(1, 2, 8, 4), log(2, -2, 5, 4), log(3, 1, 7.5, 4), log(4, -1, 5.5, 4), log(5, 2, 8.5, 4), log(6, -2, 4.5, 4)]
    const tips = insights(logs, [], now)
    expect(tips.some((t) => t.includes('more sleep'))).toBe(true)
    expect(tips.some((t) => t.includes('Stress'))).toBe(true)
  })
  it('has a friendly default', () => {
    expect(insights([], [], now)[0]).toMatch(/Keep checking in/)
  })
})
