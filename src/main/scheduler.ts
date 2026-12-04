import type { Schedule } from '../shared/types'

/** Is this schedule due to run now? Runs once per day, at or after its time (catches up if the laptop was asleep). */
export function isScheduleDue(s: Schedule, now: Date): boolean {
  if (!s.enabled) return false
  if (s.days.length && !s.days.includes(now.getDay())) return false
  const [h, m] = s.time.split(':').map(Number)
  const at = new Date(now)
  at.setHours(h, m, 0, 0)
  if (now < at) return false
  // Don't catch up on jobs more than 3 hours late (e.g. a morning briefing at night).
  if (now.getTime() - at.getTime() > 3 * 3600000) return false
  if (s.lastRunAt && new Date(s.lastRunAt) >= at) return false
  return true
}

/** Daily backup is due if there's no backup yet today. */
export function isBackupDue(lastBackupIso: string | null, now: Date): boolean {
  if (!lastBackupIso) return true
  const last = new Date(lastBackupIso)
  return last.toDateString() !== now.toDateString()
}
