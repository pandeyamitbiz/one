import type { Item, ItemType, Recurrence } from '../../shared/types'
import { extractJson } from './claude'

export interface SortResult {
  type: ItemType
  title: string
  body: string
  dueAt: string | null
  remindAt: string | null
  priority: number
  recurrence: Recurrence | null
  tags: string[]
  people: string[]
  decision: { question: string; options: { name: string; pros: string[]; cons: string[] }[] } | null
  conversation: { summary: string; actionItems: string[]; occurredAt: string | null } | null
  mood: { mood: number | null; energy: number | null; stress: number | null } | null
}

export function sortPrompt(dump: string, nowDate = new Date()): string {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
  const offsetMin = -nowDate.getTimezoneOffset()
  const sign = offsetMin >= 0 ? '+' : '-'
  const off = `${sign}${String(Math.floor(Math.abs(offsetMin) / 60)).padStart(2, '0')}:${String(Math.abs(offsetMin) % 60).padStart(2, '0')}`
  return `You are the sorting brain of "One", a personal assistant app. Classify the user's quick dump.
The dump may be English, Hindi (Devanagari) or Hinglish (Hindi in Latin letters). Keep the user's language in title/body.
Current local time: ${nowDate.toString()} (time zone ${tz}, UTC offset ${off}).

Reply with ONLY one JSON object, no prose, with exactly these keys:
{
  "type": "task" | "decision" | "conversation" | "note",
  "title": short title (max 80 chars),
  "body": cleaned-up details (may be ""),
  "dueAt": ISO 8601 with the UTC offset ${off} if a deadline/time is mentioned, else null,
  "remindAt": ISO 8601 when to remind (the time mentioned, or 1 hour before an event), else null,
  "priority": 0 (none) | 1 (low) | 2 (medium) | 3 (high/urgent),
  "recurrence": "daily" | "weekdays" | "weekly" | "monthly" | null,
  "tags": up to 4 short lowercase tags,
  "people": names of people mentioned,
  "decision": if type is decision: {"question": string, "options": [{"name": string, "pros": [string], "cons": [string]}]}, else null,
  "conversation": if type is conversation (notes about a talk/meeting/call with someone): {"summary": string, "actionItems": [string], "occurredAt": ISO or null}, else null,
  "mood": the user's mood if the text reveals it: {"mood": -2..2, "energy": 1..5 or null, "stress": 1..5 or null}, else null
}
Rules: "task" = something the user must do. "decision" = the user is choosing between options or weighing something. "conversation" = notes about a talk with someone. Otherwise "note".

<dump>
${dump}
</dump>`
}

const TYPES: ItemType[] = ['task', 'decision', 'conversation', 'note']
const RECUR: Recurrence[] = ['daily', 'weekdays', 'weekly', 'monthly']

const str = (v: unknown, max = 5000): string => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const strList = (v: unknown, max = 10): string[] =>
  Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()).map((x: string) => x.trim()).slice(0, max) : []
const isoOrNull = (v: unknown): string | null => {
  if (typeof v !== 'string' || !v) return null
  const d = new Date(v)
  return isNaN(d.getTime()) ? null : d.toISOString()
}
const clampNum = (v: unknown, lo: number, hi: number): number | null =>
  typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : null

/** Validate and clean whatever the model returned. Never throws. */
export function normalizeSort(raw: unknown, dump: string): SortResult {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>
  const type: ItemType = TYPES.includes(r.type) ? r.type : 'note'
  const dec = r.decision && typeof r.decision === 'object' ? r.decision : null
  const conv = r.conversation && typeof r.conversation === 'object' ? r.conversation : null
  const mood = r.mood && typeof r.mood === 'object' ? r.mood : null
  return {
    type,
    title: str(r.title, 80) || dump.trim().slice(0, 80) || 'Untitled',
    body: str(r.body),
    dueAt: isoOrNull(r.dueAt),
    remindAt: isoOrNull(r.remindAt),
    priority: clampNum(r.priority, 0, 3) ?? 0,
    recurrence: RECUR.includes(r.recurrence) ? r.recurrence : null,
    tags: strList(r.tags, 4).map((t) => t.toLowerCase()),
    people: strList(r.people),
    decision:
      type === 'decision' && dec
        ? {
            question: str(dec.question, 300) || str(r.title, 80),
            options: (Array.isArray(dec.options) ? dec.options : [])
              .filter((o: any) => o && typeof o.name === 'string')
              .slice(0, 6)
              .map((o: any) => ({ name: str(o.name, 120), pros: strList(o.pros), cons: strList(o.cons) }))
          }
        : null,
    conversation:
      type === 'conversation' && conv
        ? { summary: str(conv.summary), actionItems: strList(conv.actionItems, 20), occurredAt: isoOrNull(conv.occurredAt) }
        : null,
    mood: mood
      ? { mood: clampNum(mood.mood, -2, 2), energy: clampNum(mood.energy, 1, 5), stress: clampNum(mood.stress, 1, 5) }
      : null
  }
}

export function parseSortReply(text: string, dump: string): SortResult | null {
  const raw = extractJson(text)
  return raw ? normalizeSort(raw, dump) : null
}

/** Patch to apply to the item after sorting. */
export function sortToPatch(s: SortResult): Partial<Item> {
  const data: Item['data'] = {}
  if (s.decision) Object.assign(data, { question: s.decision.question, options: s.decision.options, chosen: null })
  if (s.conversation)
    Object.assign(data, {
      summary: s.conversation.summary,
      actionItems: s.conversation.actionItems,
      occurredAt: s.conversation.occurredAt
    })
  return {
    type: s.type,
    title: s.title,
    body: s.body,
    dueAt: s.dueAt,
    remindAt: s.remindAt ?? (s.type === 'task' ? s.dueAt : null),
    priority: s.priority,
    recurrence: s.recurrence,
    tags: s.tags,
    people: s.people,
    data,
    sortState: 1
  }
}
