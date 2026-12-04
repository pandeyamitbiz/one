import { describe, expect, it } from 'vitest'
import { digestText, inQuietHours, isDnd, isQuiet, nextMorning, overdue, pruneFired, spokenSummary, upcoming } from '../../src/main/wake'
import type { Item } from '../../src/shared/types'

const S = { quietHoursEnabled: true, quietStart: '22:00', quietEnd: '07:00', dndUntil: null as string | null }
const at = (h: number, m = 0): Date => new Date(2026, 11, 4, h, m)
const item = (dueAt: string | null, status: 'open' | 'done' = 'open'): Item => ({ id: 'x', status, dueAt }) as Item

describe('quiet hours and DND', () => {
  it('handles a window that crosses midnight', () => {
    expect(inQuietHours(S, at(23))).toBe(true)
    expect(inQuietHours(S, at(3))).toBe(true)
    expect(inQuietHours(S, at(7))).toBe(false)
    expect(inQuietHours(S, at(12))).toBe(false)
  })
  it('handles a same-day window and being switched off', () => {
    expect(inQuietHours({ ...S, quietStart: '13:00', quietEnd: '14:00' }, at(13, 30))).toBe(true)
    expect(inQuietHours({ ...S, quietHoursEnabled: false }, at(23))).toBe(false)
  })
  it('DND lasts until its time', () => {
    const s = { ...S, dndUntil: at(15).toISOString() }
    expect(isDnd(s, at(14))).toBe(true)
    expect(isQuiet(s, at(14))).toBe(true)
    expect(isDnd(s, at(16))).toBe(false)
  })
  it('next morning is the end of the quiet window', () => {
    expect(nextMorning(S, at(23)).getDate()).toBe(5)
    expect(nextMorning(S, at(3)).getDate()).toBe(4)
    expect(nextMorning(S, at(3)).getHours()).toBe(7)
  })
})

describe('events', () => {
  it('heads-up only for timed items due soon', () => {
    const soon = new Date(at(10).getTime() + 10 * 60000).toISOString()
    const later = new Date(at(10).getTime() + 40 * 60000).toISOString()
    expect(upcoming([item(soon), item(later), item('2026-12-04'), item(soon, 'done')], at(10), 15)).toHaveLength(1)
  })
  it('overdue: timed 30+ min late, date-only after the day', () => {
    const late = new Date(at(10).getTime() - 45 * 60000).toISOString()
    const fresh = new Date(at(10).getTime() - 5 * 60000).toISOString()
    expect(overdue([item(late), item(fresh), item('2026-12-03'), item('2026-12-04')], at(10))).toHaveLength(2)
  })
})

describe('helpers', () => {
  it('prunes old fired keys', () => {
    const f = pruneFired({ a: at(10).toISOString(), b: new Date(2026, 10, 1).toISOString() }, at(10))
    expect(Object.keys(f)).toEqual(['a'])
  })
  it('digest and spoken summary stay short', () => {
    expect(digestText(['a', 'b'])).toBe('a; b')
    expect(digestText(['a', 'b', 'c', 'd', 'e'])).toBe('a; b; c and 2 more')
    expect(spokenSummary('x'.repeat(500)).length).toBeLessThan(260)
    expect(spokenSummary('Short one.')).toBe('Short one.')
  })
})
