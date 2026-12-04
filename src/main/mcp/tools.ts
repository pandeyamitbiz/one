import { existsSync, mkdirSync, renameSync, cpSync, rmSync, statSync } from 'node:fs'
import { basename, join, resolve, sep } from 'node:path'
import type { OneDb } from '../db/database'
import type { ItemType, NewItem } from '../../shared/types'

/**
 * The tools Ziko (Claude Code) can call to work with One's data and the user's files.
 * Served over MCP by server.ts. Kept separate so it can be unit-tested.
 */

export interface ToolDef {
  name: string
  description: string
  inputSchema: Record<string, unknown>
}

const itemFields = {
  type: { type: 'string', enum: ['task', 'decision', 'conversation', 'note'] },
  title: { type: 'string' },
  body: { type: 'string' },
  status: { type: 'string', enum: ['open', 'done', 'archived'] },
  dueAt: { type: ['string', 'null'], description: 'ISO 8601 with UTC offset' },
  remindAt: { type: ['string', 'null'], description: 'ISO 8601 with UTC offset' },
  priority: { type: 'integer', minimum: 0, maximum: 3 },
  recurrence: { type: ['string', 'null'], enum: ['daily', 'weekdays', 'weekly', 'monthly', null] },
  tags: { type: 'array', items: { type: 'string' } },
  people: { type: 'array', items: { type: 'string' } },
  data: {
    type: 'object',
    description:
      'Extra fields. Decisions: question, options[{name,pros[],cons[]}], chosen, rationale, reviewOn, outcome. Conversations: occurredAt, summary, actionItems[]'
  }
}

export const TOOLS: ToolDef[] = [
  {
    name: 'search_items',
    description: "Search the user's tasks, decisions, conversations and notes (full-text, prefix match). Empty query lists recent items.",
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        type: itemFields.type,
        status: itemFields.status,
        limit: { type: 'integer', default: 20 }
      }
    }
  },
  {
    name: 'get_item',
    description: 'Get one item with all its fields and attachments.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] }
  },
  {
    name: 'create_item',
    description: 'Create a task, decision, conversation note or note.',
    inputSchema: { type: 'object', properties: itemFields, required: ['type', 'title'] }
  },
  {
    name: 'update_item',
    description: 'Change any fields of an item (e.g. mark a task done with status "done").',
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, ...itemFields }, required: ['id'] }
  },
  {
    name: 'delete_item',
    description: 'Move an item to the trash (restorable for 30 days). Confirm with the user first unless they clearly asked.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] }
  },
  {
    name: 'restore_item',
    description: 'Restore an item from the trash.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] }
  },
  {
    name: 'get_today',
    description: 'Overview for today: overdue and due tasks, decisions due for review, inbox count, latest mood.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'set_voice',
    description:
      "Change Ziko's own speaking voice when the user asks (e.g. \"switch to a male voice\", \"use a female voice again\"). Takes effect immediately and is remembered.",
    inputSchema: {
      type: 'object',
      properties: { gender: { type: 'string', enum: ['female', 'male'] } },
      required: ['gender']
    }
  },
  {
    name: 'log_mood',
    description: "Record the user's mood/energy/stress/sleep.",
    inputSchema: {
      type: 'object',
      properties: {
        mood: { type: 'integer', minimum: -2, maximum: 2 },
        energy: { type: 'integer', minimum: 1, maximum: 5 },
        stress: { type: 'integer', minimum: 1, maximum: 5 },
        sleepHours: { type: 'number' },
        note: { type: 'string' }
      }
    }
  },
  {
    name: 'get_moods',
    description: 'Mood, energy, stress and sleep logs for the last N days, to spot patterns.',
    inputSchema: { type: 'object', properties: { days: { type: 'integer', default: 14 } } }
  },
  {
    name: 'list_schedules',
    description: 'List scheduled jobs (things Ziko does automatically at set times).',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'save_schedule',
    description:
      'Create or update a scheduled job. time is local "HH:MM"; days are 0-6 (Sun-Sat), empty for every day; prompt is what Ziko should do then.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        time: { type: 'string' },
        days: { type: 'array', items: { type: 'integer' } },
        prompt: { type: 'string' },
        enabled: { type: 'boolean' }
      },
      required: ['name', 'time', 'prompt']
    }
  },
  {
    name: 'delete_schedule',
    description: 'Delete a scheduled job.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] }
  },
  {
    name: 'trash_file',
    description:
      "Delete a file or folder on the user's laptop safely: it is moved to One's trash and can be undone. Always use this instead of deleting files any other way.",
    inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] }
  },
  {
    name: 'move_file',
    description: 'Move or rename a file or folder (can be undone from the activity log).',
    inputSchema: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' } }, required: ['from', 'to'] }
  },
  {
    name: 'list_attachments',
    description: 'List files the user uploaded or scanned into One, with their paths (read them with the Read tool).',
    inputSchema: { type: 'object', properties: { itemId: { type: 'string' } } }
  }
]

export interface ToolContext {
  db: OneDb
  trashDir: string
}

export function isInside(path: string, folders: string[]): boolean {
  const p = resolve(path).toLowerCase()
  return folders.some((f) => {
    const root = resolve(f).toLowerCase()
    return p === root || p.startsWith(root.endsWith(sep) ? root : root + sep)
  })
}

export function moveAcross(from: string, to: string): void {
  try {
    renameSync(from, to)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EXDEV') throw e
    cpSync(from, to, { recursive: true })
    rmSync(from, { recursive: true, force: true })
  }
}

/** Store all times as UTC ISO strings so text comparisons and sorting stay correct. */
export function toUtcIso(v: unknown): string | null {
  if (typeof v !== 'string' || !v) return null
  const d = new Date(v)
  if (isNaN(d.getTime())) throw new Error(`Invalid date: ${v}`)
  return d.toISOString()
}

function pickItemFields(a: Record<string, unknown>): NewItem {
  const out: Record<string, unknown> = {}
  for (const k of Object.keys(itemFields)) if (a[k] !== undefined) out[k] = a[k]
  if (out.dueAt !== undefined) out.dueAt = toUtcIso(out.dueAt)
  if (out.remindAt !== undefined) out.remindAt = toUtcIso(out.remindAt)
  return out as NewItem
}

export function callTool(ctx: ToolContext, name: string, args: Record<string, any>): unknown {
  const { db } = ctx
  const approved = (): string[] => db.getSetting<string[]>('approvedFolders', [])
  switch (name) {
    case 'search_items':
      return db
        .listItems({ search: args.query, type: args.type, status: args.status, limit: Math.min(args.limit ?? 20, 100) })
        .map((i) => ({
          id: i.id,
          type: i.type,
          title: i.title,
          status: i.status,
          dueAt: i.dueAt,
          tags: i.tags,
          people: i.people,
          body: i.body.slice(0, 300),
          updatedAt: i.updatedAt
        }))
    case 'get_item': {
      const item = db.getItem(args.id)
      if (!item) throw new Error('No item with that id')
      return { ...item, attachments: db.listAttachments(item.id) }
    }
    case 'create_item':
      return db.createItem({ ...pickItemFields(args), type: args.type as ItemType, sortState: 2 })
    case 'update_item':
      return db.updateItem(args.id, pickItemFields(args))
    case 'delete_item':
      db.deleteItem(args.id)
      return { ok: true, note: 'Moved to trash; restorable for 30 days.' }
    case 'restore_item':
      db.restoreItem(args.id)
      return { ok: true }
    case 'get_today': {
      const end = new Date()
      end.setHours(23, 59, 59, 999)
      const due = db.listItems({ status: 'open', dueBefore: end.toISOString() })
      const decisions = db
        .listItems({ type: 'decision', status: 'open' })
        .filter((d) => d.data.reviewOn && new Date(d.data.reviewOn) <= end)
      const moods = db.listMoods(new Date(Date.now() - 2 * 86400000).toISOString())
      return {
        now: new Date().toString(),
        dueOrOverdue: due.map((i) => ({ id: i.id, title: i.title, dueAt: i.dueAt, priority: i.priority })),
        decisionsToReview: decisions.map((d) => ({ id: d.id, title: d.title, reviewOn: d.data.reviewOn })),
        inboxToConfirm: db.listItems({ sortState: 1 }).length,
        latestMood: moods[moods.length - 1] ?? null
      }
    }
    case 'set_voice': {
      if (args.gender !== 'female' && args.gender !== 'male') throw new Error('gender must be "female" or "male"')
      db.setSetting('settings', { ...db.getSetting<Record<string, unknown>>('settings', {}), voiceGender: args.gender })
      return { ok: true, voice: args.gender }
    }
    case 'log_mood':
      return db.addMood({
        mood: args.mood ?? null,
        energy: args.energy ?? null,
        stress: args.stress ?? null,
        sleepHours: args.sleepHours ?? null,
        note: args.note ?? '',
        source: 'checkin'
      })
    case 'get_moods':
      return db.listMoods(new Date(Date.now() - (args.days ?? 14) * 86400000).toISOString())
    case 'list_schedules':
      return db.listSchedules()
    case 'save_schedule':
      return db.saveSchedule(args as never)
    case 'delete_schedule':
      db.deleteSchedule(args.id)
      return { ok: true }
    case 'trash_file': {
      const p = resolve(String(args.path))
      if (!isInside(p, approved())) throw new Error('That path is outside the folders you allowed in Settings.')
      if (!existsSync(p)) throw new Error('File not found')
      mkdirSync(ctx.trashDir, { recursive: true })
      const dest = join(ctx.trashDir, `${Date.now()}-${basename(p)}`)
      moveAcross(p, dest)
      db.logActivity('trash', 'file', p, `Moved ${p} to One trash`, { from: p, to: dest })
      return { ok: true, trashedTo: dest }
    }
    case 'move_file': {
      const from = resolve(String(args.from))
      const to = resolve(String(args.to))
      if (!isInside(from, approved()) || !isInside(to, approved()))
        throw new Error('Both paths must be inside the folders you allowed in Settings.')
      if (!existsSync(from)) throw new Error('Source not found')
      if (existsSync(to) && !statSync(to).isDirectory()) throw new Error('Destination already exists')
      const dest = existsSync(to) && statSync(to).isDirectory() ? join(to, basename(from)) : to
      moveAcross(from, dest)
      db.logActivity('move', 'file', from, `Moved ${from} to ${dest}`, { from, to: dest })
      return { ok: true, movedTo: dest }
    }
    case 'list_attachments':
      return db.listAttachments(args.itemId)
    default:
      throw new Error(`Unknown tool ${name}`)
  }
}
