import type { Item } from '@shared/types'

export interface PlanSection {
  key: string
  label: string
  items: Item[]
}

const startOfDay = (d: Date): Date => {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  return x
}
const addDays = (d: Date, n: number): Date => {
  const x = new Date(d)
  x.setDate(x.getDate() + n)
  return x
}
const dayDiff = (a: Date, b: Date): number => Math.round((startOfDay(a).getTime() - startOfDay(b).getTime()) / 86400000)

/** Group open tasks into Overdue, Today, Tomorrow, the next days of the week, Later and No date. Empty sections are left out. */
export function planSections(tasks: Item[], now = new Date()): PlanSection[] {
  const open = tasks.filter((t) => t.type === 'task' && t.status === 'open')
  const sections: PlanSection[] = [
    { key: 'overdue', label: 'Overdue', items: [] },
    { key: 'today', label: 'Today', items: [] },
    { key: 'tomorrow', label: 'Tomorrow', items: [] }
  ]
  for (let n = 2; n <= 6; n++) {
    const d = addDays(now, n)
    sections.push({ key: `d${n}`, label: d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' }), items: [] })
  }
  sections.push({ key: 'later', label: 'Later', items: [] }, { key: 'nodate', label: 'No date', items: [] })
  const by = (k: string): PlanSection => sections.find((s) => s.key === k)!
  for (const t of open) {
    if (!t.dueAt) {
      by('nodate').items.push(t)
      continue
    }
    const due = new Date(t.dueAt)
    const diff = dayDiff(due, now)
    // Earlier today with a time that has passed still counts as today; earlier days are overdue.
    if (diff < 0) by('overdue').items.push(t)
    else if (diff === 0) by('today').items.push(t)
    else if (diff === 1) by('tomorrow').items.push(t)
    else if (diff <= 6) by(`d${diff}`).items.push(t)
    else by('later').items.push(t)
  }
  for (const s of sections) s.items.sort((a, b) => (a.dueAt ?? '9').localeCompare(b.dueAt ?? '9') || b.priority - a.priority)
  return sections.filter((s) => s.items.length)
}

export type SnoozeKind = 'tomorrow' | 'nextweek'

/**
 * New due date (and reminder) when you snooze a task. Keeps the time of day, or uses 09:00 when the task has no time.
 * "tomorrow" = the next day; "nextweek" = the coming Monday.
 */
export function snooze(item: Pick<Item, 'dueAt' | 'remindAt'>, kind: SnoozeKind, now = new Date()): { dueAt: string; remindAt: string | null } {
  const target = startOfDay(now)
  if (kind === 'tomorrow') target.setDate(target.getDate() + 1)
  else target.setDate(target.getDate() + (((8 - target.getDay()) % 7) || 7))
  const old = item.dueAt ? new Date(item.dueAt) : null
  // A date-only task is stored at midnight or end of day; treat those as "no time".
  const hasTime = !!old && !(old.getHours() === 0 && old.getMinutes() === 0) && !(old.getHours() === 23 && old.getMinutes() === 59)
  target.setHours(hasTime ? old!.getHours() : 9, hasTime ? old!.getMinutes() : 0, 0, 0)
  let remindAt: string | null = null
  if (item.remindAt) {
    if (old) remindAt = new Date(new Date(item.remindAt).getTime() + (target.getTime() - old.getTime())).toISOString()
    else {
      const r = new Date(item.remindAt)
      const t = new Date(target)
      t.setHours(r.getHours(), r.getMinutes(), 0, 0)
      remindAt = t.toISOString()
    }
  }
  return { dueAt: target.toISOString(), remindAt }
}
