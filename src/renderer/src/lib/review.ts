import type { Item, MoodLog } from '@shared/types'

export interface ReviewStats {
  from: Date
  to: Date
  completed: Item[]
  captured: number
  capturedByType: Record<string, number>
  decided: Item[]
  decisionsToReview: Item[]
  carryOver: Item[]
  overdue: number
  mood: number | null
  energy: number | null
  stress: number | null
  sleep: number | null
  checkins: number
}

const avg = (xs: number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)
const within = (iso: string, from: Date, to: Date): boolean => {
  const t = new Date(iso).getTime()
  return t >= from.getTime() && t <= to.getTime()
}

/** Start and end of "today" or of the last 7 days (today included). */
export function periodRange(kind: 'day' | 'week', now = new Date()): { from: Date; to: Date } {
  const from = new Date(now)
  from.setHours(0, 0, 0, 0)
  if (kind === 'week') from.setDate(from.getDate() - 6)
  const to = new Date(now)
  to.setHours(23, 59, 59, 999)
  return { from, to }
}

/** Everything the review screens show, worked out from your own data (no AI needed). */
export function reviewStats(items: Item[], moods: MoodLog[], from: Date, to: Date): ReviewStats {
  const live = items.filter((i) => !i.deletedAt)
  const tasks = live.filter((i) => i.type === 'task')
  const completed = tasks.filter((t) => t.status === 'done' && within(t.updatedAt, from, to))
  const created = live.filter((i) => within(i.createdAt, from, to))
  const capturedByType: Record<string, number> = {}
  for (const i of created) capturedByType[i.type] = (capturedByType[i.type] ?? 0) + 1
  const decisions = live.filter((i) => i.type === 'decision')
  const decided = decisions.filter((d) => d.data.chosen && within(d.updatedAt, from, to))
  const decisionsToReview = decisions.filter(
    (d) => d.status === 'open' && d.data.chosen && d.data.reviewOn && new Date(String(d.data.reviewOn)) <= to && !d.data.outcome
  )
  const carryOver = tasks.filter((t) => t.status === 'open' && t.dueAt && new Date(t.dueAt) <= to)
  const overdue = tasks.filter((t) => t.status === 'open' && t.dueAt && new Date(t.dueAt) < from).length
  const L = moods.filter((m) => within(m.at, from, to))
  const pick = (f: (m: MoodLog) => number | null): number | null => avg(L.map(f).filter((x): x is number => x !== null))
  return {
    from,
    to,
    completed,
    captured: created.length,
    capturedByType,
    decided,
    decisionsToReview,
    carryOver,
    overdue,
    mood: pick((m) => m.mood),
    energy: pick((m) => m.energy),
    stress: pick((m) => m.stress),
    sleep: pick((m) => m.sleepHours),
    checkins: L.filter((m) => m.source === 'checkin').length
  }
}

/** A plain one-line verdict, e.g. for the top of the review. */
export function reviewHeadline(s: ReviewStats, kind: 'day' | 'week'): string {
  const span = kind === 'day' ? 'today' : 'this week'
  const n = s.completed.length
  if (!n && !s.captured) return `A quiet ${kind === 'day' ? 'day' : 'week'}. Nothing captured or finished ${span}.`
  const parts = [`You finished ${n} task${n === 1 ? '' : 's'} ${span}`]
  if (s.captured) parts.push(`captured ${s.captured} new thing${s.captured === 1 ? '' : 's'}`)
  if (s.decided.length) parts.push(`made ${s.decided.length} decision${s.decided.length === 1 ? '' : 's'}`)
  return parts.join(', ') + '.'
}
