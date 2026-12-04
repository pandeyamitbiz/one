import type { MoodLog, Item } from '@shared/types'

export interface DaySummary {
  day: string
  mood: number | null
  energy: number | null
  stress: number | null
  sleep: number | null
}

const avg = (xs: number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)

/** Average logs per local day for the last `days` days (oldest first). */
export function byDay(logs: MoodLog[], days = 14, now = new Date()): DaySummary[] {
  const out: DaySummary[] = []
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now)
    d.setDate(now.getDate() - i)
    const key = d.toDateString()
    const L = logs.filter((l) => new Date(l.at).toDateString() === key)
    const pick = (f: (l: MoodLog) => number | null): number | null =>
      avg(L.map(f).filter((x): x is number => x !== null))
    out.push({
      day: d.toLocaleDateString([], { weekday: 'short', day: 'numeric' }),
      mood: pick((l) => l.mood),
      energy: pick((l) => l.energy),
      stress: pick((l) => l.stress),
      sleep: pick((l) => l.sleepHours)
    })
  }
  return out
}

function pearson(pairs: [number, number][]): number | null {
  if (pairs.length < 4) return null
  const mx = avg(pairs.map((p) => p[0]))!
  const my = avg(pairs.map((p) => p[1]))!
  let n = 0
  let dx = 0
  let dy = 0
  for (const [x, y] of pairs) {
    n += (x - mx) * (y - my)
    dx += (x - mx) ** 2
    dy += (y - my) ** 2
  }
  return dx && dy ? n / Math.sqrt(dx * dy) : null
}

/** Plain-language patterns from the user's own logs. */
export function insights(logs: MoodLog[], items: Item[], now = new Date()): string[] {
  const days = byDay(logs, 30, now)
  const out: string[] = []
  const sleepMood = days.filter((d) => d.sleep !== null && d.mood !== null).map((d) => [d.sleep!, d.mood!] as [number, number])
  const r = pearson(sleepMood)
  if (r !== null && r > 0.4) out.push('Your mood is clearly better on days after more sleep. Protect your bedtime.')
  if (r !== null && r < -0.4) out.push('Interesting: more sleep has not meant a better mood for you lately.')
  const sleeps = days.map((d) => d.sleep).filter((x): x is number => x !== null)
  const avgSleep = avg(sleeps)
  if (avgSleep !== null && avgSleep < 6.5) out.push(`You've averaged ${avgSleep.toFixed(1)} h of sleep. Under 7 h tends to drain energy.`)
  const last7 = days.slice(-7)
  const stress = avg(last7.map((d) => d.stress).filter((x): x is number => x !== null))
  if (stress !== null && stress >= 3.5) out.push('Stress has been high this week. A short walk or a lighter evening could help.')
  const energy = avg(last7.map((d) => d.energy).filter((x): x is number => x !== null))
  if (energy !== null && energy >= 4) out.push('Your energy is strong this week: a good time for the hard tasks.')
  // decisions made on low-sleep days
  const lowSleepDays = new Set(days.filter((d) => d.sleep !== null && d.sleep < 6).map((d) => d.day))
  const rushed = items.filter(
    (i) =>
      i.type === 'decision' &&
      i.data.chosen &&
      lowSleepDays.has(new Date(i.updatedAt).toLocaleDateString([], { weekday: 'short', day: 'numeric' }))
  )
  if (rushed.length) out.push(`${rushed.length} decision(s) were made on short-sleep days. Worth a second look at review time.`)
  const overdue = items.filter((i) => i.type === 'task' && i.status === 'open' && i.dueAt && new Date(i.dueAt) < now)
  if (overdue.length >= 5) out.push(`${overdue.length} tasks are overdue. Pick the top 3 and move or drop the rest.`)
  if (!out.length) out.push('Keep checking in for a few days and Ziko will start spotting patterns here.')
  return out
}
