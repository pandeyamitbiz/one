import { describe, it, expect } from 'vitest'
import type { Item, MoodLog } from '../../src/shared/types'
import { planSections, snooze } from '../../src/renderer/src/lib/planner'
import { periodRange, reviewHeadline, reviewStats } from '../../src/renderer/src/lib/review'
import { matchScore, rankCommands } from '../../src/renderer/src/lib/palette'
import { formatRemaining } from '../../src/renderer/src/lib/focus'
import { onboardingSteps } from '../../src/renderer/src/lib/onboarding'

const NOW = new Date(2026, 5, 10, 12, 0, 0) // Wed 10 Jun 2026, local
const at = (dayOffset: number, h = 10, m = 0): string => new Date(2026, 5, 10 + dayOffset, h, m).toISOString()
let n = 0
const item = (p: Partial<Item>): Item => ({
  id: `i${++n}`, type: 'task', title: 't', body: '', rawDump: '', status: 'open', sortState: 2, dueAt: null, remindAt: null,
  priority: 0, recurrence: null, tags: [], people: [], data: {}, createdAt: at(-30), updatedAt: at(-30), deletedAt: null, ...p
})

describe('planner', () => {
  it('groups open tasks by day and leaves out empty sections and done tasks', () => {
    const s = planSections(
      [
        item({ title: 'late', dueAt: at(-2) }),
        item({ title: 'today', dueAt: at(0, 9) }),
        item({ title: 'today earlier time', dueAt: at(0, 8) }),
        item({ title: 'tmrw', dueAt: at(1) }),
        item({ title: 'thu+3', dueAt: at(3) }),
        item({ title: 'far', dueAt: at(20) }),
        item({ title: 'none' }),
        item({ title: 'done', dueAt: at(0), status: 'done' })
      ],
      NOW
    )
    expect(s.map((x) => x.key)).toEqual(['overdue', 'today', 'tomorrow', 'd3', 'later', 'nodate'])
    expect(s[1].items.map((i) => i.title)).toEqual(['today earlier time', 'today'])
  })
  it('snoozes to tomorrow keeping the time, and shifts the reminder with it', () => {
    const r = snooze({ dueAt: at(0, 15, 30), remindAt: at(0, 15, 0) }, 'tomorrow', NOW)
    expect(new Date(r.dueAt)).toEqual(new Date(2026, 5, 11, 15, 30))
    expect(new Date(r.remindAt!)).toEqual(new Date(2026, 5, 11, 15, 0))
  })
  it('uses 09:00 for date-only tasks and goes to next Monday for next week', () => {
    expect(new Date(snooze({ dueAt: null, remindAt: null }, 'tomorrow', NOW).dueAt)).toEqual(new Date(2026, 5, 11, 9, 0))
    expect(new Date(snooze({ dueAt: at(-1, 23, 59), remindAt: null }, 'nextweek', NOW).dueAt)).toEqual(new Date(2026, 5, 15, 9, 0))
    // on a Monday, "next week" is the following Monday
    expect(new Date(snooze({ dueAt: null, remindAt: null }, 'nextweek', new Date(2026, 5, 15, 8)).dueAt)).toEqual(new Date(2026, 5, 22, 9, 0))
  })
})

describe('review', () => {
  const { from, to } = periodRange('week', NOW)
  const items = [
    item({ status: 'done', updatedAt: at(-1) }),
    item({ status: 'done', updatedAt: at(-20) }),
    item({ createdAt: at(-2), type: 'note' }),
    item({ dueAt: at(0, 18) }),
    item({ dueAt: at(-10) }),
    item({ type: 'decision', status: 'open', updatedAt: at(-3), data: { chosen: 'A', reviewOn: at(-1) } }),
    item({ type: 'decision', status: 'open', data: { chosen: 'B', reviewOn: at(-1), outcome: 'good' } }),
    item({ status: 'done', updatedAt: at(0), deletedAt: at(0) })
  ]
  const moods: MoodLog[] = [
    { id: 'm1', at: at(-1), mood: 1, energy: 4, stress: 2, sleepHours: 8, note: '', source: 'checkin' },
    { id: 'm2', at: at(0), mood: 2, energy: null, stress: null, sleepHours: null, note: '', source: 'detected' }
  ]
  it('counts the week', () => {
    const s = reviewStats(items, moods, from, to)
    expect(s.completed).toHaveLength(1)
    expect(s.captured).toBe(1)
    expect(s.capturedByType).toEqual({ note: 1 })
    expect(s.decided).toHaveLength(1)
    expect(s.decisionsToReview).toHaveLength(1)
    expect(s.carryOver).toHaveLength(2)
    expect(s.overdue).toBe(1)
    expect(s.mood).toBe(1.5)
    expect(s.sleep).toBe(8)
    expect(s.checkins).toBe(1)
  })
  it('limits the day view to today', () => {
    const d = periodRange('day', NOW)
    expect(reviewStats(items, moods, d.from, d.to).completed).toHaveLength(0)
    expect(reviewHeadline(reviewStats(items, moods, from, to), 'week')).toContain('finished 1 task this week')
    expect(reviewHeadline(reviewStats([], [], d.from, d.to), 'day')).toContain('quiet day')
  })
})

describe('palette', () => {
  it('ranks prefix above substring above scattered letters', () => {
    expect(matchScore('Tasks', 'ta')).toBeGreaterThan(matchScore('Go to Tasks', 'tas'))
    expect(matchScore('Go to Tasks', 'tas')).toBeGreaterThan(matchScore('Settings', 'sgs'))
    expect(matchScore('Settings', 'zzz')).toBe(0)
  })
  it('finds commands by keyword', () => {
    const cmds = [
      { id: 'a', label: 'Go to Plan', keywords: 'week calendar', run: () => undefined },
      { id: 'b', label: 'Go to Mind', keywords: 'mood', run: () => undefined }
    ]
    expect(rankCommands(cmds, 'calendar').map((c) => c.id)).toEqual(['a'])
    expect(rankCommands(cmds, '').length).toBe(2)
  })
})

describe('focus and onboarding', () => {
  it('formats the countdown', () => {
    expect(formatRemaining(25 * 60000)).toBe('25:00')
    expect(formatRemaining(61_500)).toBe('01:02')
    expect(formatRemaining(-5)).toBe('00:00')
  })
  it('tracks getting-started steps', () => {
    const steps = onboardingSteps({ userName: '', itemCount: 2, moodCheckins: 0, scheduleCount: 1, approvedFolders: 0, claudeOk: true })
    expect(steps.filter((s) => s.done).map((s) => s.key)).toEqual(['claude', 'dump', 'schedule'])
  })
})
