import type { Item, Settings } from '../shared/types'

/** Pure rules for when Ziko may wake up by itself. Kept free of Electron so they can be tested. */

export type WakeSettings = Pick<Settings, 'quietHoursEnabled' | 'quietStart' | 'quietEnd' | 'dndUntil'>

function minutesOf(hhmm: string, fallback: number): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm ?? '')
  if (!m) return fallback
  return Math.min(23, Number(m[1])) * 60 + Math.min(59, Number(m[2]))
}

/** Inside the nightly quiet window (it may cross midnight, e.g. 22:00 to 07:00). */
export function inQuietHours(s: WakeSettings, now: Date): boolean {
  if (!s.quietHoursEnabled) return false
  const start = minutesOf(s.quietStart, 22 * 60)
  const end = minutesOf(s.quietEnd, 7 * 60)
  if (start === end) return false
  const cur = now.getHours() * 60 + now.getMinutes()
  return start < end ? cur >= start && cur < end : cur >= start || cur < end
}

export function isDnd(s: WakeSettings, now: Date): boolean {
  return !!s.dndUntil && new Date(s.dndUntil).getTime() > now.getTime()
}

/** True when Ziko should stay quiet: alerts are held and delivered as one digest afterwards. */
export function isQuiet(s: WakeSettings, now: Date): boolean {
  return isDnd(s, now) || inQuietHours(s, now)
}

/** The next 7:00 (or the end of the quiet window) for "Do not disturb until tomorrow". */
export function nextMorning(s: WakeSettings, now: Date): Date {
  const end = minutesOf(s.quietEnd, 7 * 60)
  const d = new Date(now)
  d.setHours(Math.floor(end / 60), end % 60, 0, 0)
  if (d <= now) d.setDate(d.getDate() + 1)
  return d
}

const hasTime = (iso: string): boolean => iso.length > 10

/** Open items due within the next `leadMin` minutes that have a real time of day. */
export function upcoming(items: Item[], now: Date, leadMin: number): Item[] {
  const t = now.getTime()
  return items.filter((i) => {
    if (i.status !== 'open' || !i.dueAt || !hasTime(i.dueAt)) return false
    const due = new Date(i.dueAt).getTime()
    return due > t && due - t <= leadMin * 60000
  })
}

/** Open items that slipped past: timed ones 30+ minutes late, date-only ones once the day is over. */
export function overdue(items: Item[], now: Date): Item[] {
  const t = now.getTime()
  const today = new Date(now)
  today.setHours(0, 0, 0, 0)
  return items.filter((i) => {
    if (i.status !== 'open' || !i.dueAt) return false
    const due = new Date(i.dueAt)
    if (hasTime(i.dueAt)) return t - due.getTime() >= 30 * 60000 && t - due.getTime() < 7 * 86400000
    return due < today && today.getTime() - due.getTime() < 7 * 86400000
  })
}

/** Remembers what already fired so nothing nags twice, and forgets old entries. */
export function pruneFired(fired: Record<string, string>, now: Date, keepDays = 14): Record<string, string> {
  const cutoff = now.getTime() - keepDays * 86400000
  return Object.fromEntries(Object.entries(fired).filter(([, at]) => new Date(at).getTime() >= cutoff))
}

export function digestText(titles: string[]): string {
  if (titles.length <= 3) return titles.join('; ')
  return `${titles.slice(0, 3).join('; ')} and ${titles.length - 3} more`
}

/** Short version of a long message to speak aloud. */
export function spokenSummary(text: string, max = 240): string {
  const t = text.replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t
  const cut = t.slice(0, max)
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '))
  return end > 60 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, '') + '…'
}
