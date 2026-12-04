export interface Command {
  id: string
  label: string
  hint?: string
  /** extra words that should match, e.g. "todo" for Tasks */
  keywords?: string
  run: () => void
}

/** 0 = no match; higher is better. Prefix beats word-start beats substring beats scattered letters. */
export function matchScore(text: string, query: string): number {
  const t = text.toLowerCase()
  const q = query.trim().toLowerCase()
  if (!q) return 1
  if (t.startsWith(q)) return 100 - Math.min(t.length, 50) / 10
  if (t.split(/[\s/_-]+/).some((w) => w.startsWith(q))) return 70
  if (t.includes(q)) return 50
  let i = 0
  for (const c of t) if (c === q[i]) i++
  return i === q.length && q.length > 1 ? 20 : 0
}

export function rankCommands(cmds: Command[], query: string): Command[] {
  return cmds
    .map((c) => ({ c, s: Math.max(matchScore(c.label, query), matchScore(c.keywords ?? '', query) * 0.8) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .map((x) => x.c)
}
