import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import type {
  ActivityEntry,
  Attachment,
  ChatMessage,
  ChatSession,
  Item,
  ItemQuery,
  MoodLog,
  NewItem,
  Schedule
} from '../../shared/types'

const MIGRATIONS: string[] = [
  `
  CREATE TABLE items (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL DEFAULT 'note',
    title TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL DEFAULT '',
    raw_dump TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'open',
    sort_state INTEGER NOT NULL DEFAULT 2,
    due_at TEXT,
    remind_at TEXT,
    reminded_at TEXT,
    priority INTEGER NOT NULL DEFAULT 0,
    recurrence TEXT,
    tags TEXT NOT NULL DEFAULT '[]',
    people TEXT NOT NULL DEFAULT '[]',
    data TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE INDEX items_type ON items(type);
  CREATE INDEX items_due ON items(due_at);
  CREATE VIRTUAL TABLE items_fts USING fts5(title, body, tags, people, content='items', content_rowid='rowid', tokenize='unicode61');
  CREATE TRIGGER items_ai AFTER INSERT ON items BEGIN
    INSERT INTO items_fts(rowid, title, body, tags, people) VALUES (new.rowid, new.title, new.body, new.tags, new.people);
  END;
  CREATE TRIGGER items_ad AFTER DELETE ON items BEGIN
    INSERT INTO items_fts(items_fts, rowid, title, body, tags, people) VALUES ('delete', old.rowid, old.title, old.body, old.tags, old.people);
  END;
  CREATE TRIGGER items_au AFTER UPDATE ON items BEGIN
    INSERT INTO items_fts(items_fts, rowid, title, body, tags, people) VALUES ('delete', old.rowid, old.title, old.body, old.tags, old.people);
    INSERT INTO items_fts(rowid, title, body, tags, people) VALUES (new.rowid, new.title, new.body, new.tags, new.people);
  END;
  CREATE TABLE attachments (
    id TEXT PRIMARY KEY, item_id TEXT, name TEXT NOT NULL, path TEXT NOT NULL,
    mime TEXT NOT NULL DEFAULT '', size INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
  );
  CREATE TABLE chat_sessions (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, claude_session_id TEXT, created_at TEXT NOT NULL
  );
  CREATE TABLE chat_messages (
    id TEXT PRIMARY KEY, session_id TEXT NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL
  );
  CREATE TABLE schedules (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, time TEXT NOT NULL, days TEXT NOT NULL DEFAULT '[]',
    prompt TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, last_run_at TEXT, last_result TEXT, created_at TEXT NOT NULL
  );
  CREATE TABLE mood_logs (
    id TEXT PRIMARY KEY, at TEXT NOT NULL, mood INTEGER, energy INTEGER, stress INTEGER,
    sleep_hours REAL, note TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT 'checkin'
  );
  CREATE TABLE activity_log (
    id TEXT PRIMARY KEY, at TEXT NOT NULL, action TEXT NOT NULL, entity TEXT NOT NULL,
    entity_id TEXT NOT NULL, summary TEXT NOT NULL, undo TEXT
  );
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `
]

type Row = Record<string, unknown>

const now = (): string => new Date().toISOString()
const j = <T>(s: unknown, fallback: T): T => {
  if (typeof s !== 'string') return fallback
  try {
    return JSON.parse(s) as T
  } catch {
    return fallback
  }
}

function rowToItem(r: Row): Item {
  return {
    id: r.id as string,
    type: r.type as Item['type'],
    title: r.title as string,
    body: r.body as string,
    rawDump: r.raw_dump as string,
    status: r.status as Item['status'],
    sortState: Number(r.sort_state) as Item['sortState'],
    dueAt: (r.due_at as string) ?? null,
    remindAt: (r.remind_at as string) ?? null,
    priority: Number(r.priority),
    recurrence: (r.recurrence as Item['recurrence']) ?? null,
    tags: j<string[]>(r.tags, []),
    people: j<string[]>(r.people, []),
    data: j<Item['data']>(r.data, {}),
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
    deletedAt: (r.deleted_at as string) ?? null
  }
}

/** Turn free text into a safe FTS5 prefix query: "buy mil" -> "buy"* "mil"* */
export function ftsQuery(text: string): string {
  const words = text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, 8)
  return words.map((w) => `"${w}"*`).join(' ')
}

/** Next due date for a recurring task, after `from`. */
export function nextOccurrence(dueAt: string, recurrence: Item['recurrence']): string | null {
  if (!recurrence) return null
  const d = new Date(dueAt)
  switch (recurrence) {
    case 'daily':
      d.setDate(d.getDate() + 1)
      break
    case 'weekdays':
      do d.setDate(d.getDate() + 1)
      while (d.getDay() === 0 || d.getDay() === 6)
      break
    case 'weekly':
      d.setDate(d.getDate() + 7)
      break
    case 'monthly':
      d.setMonth(d.getMonth() + 1)
      break
  }
  return d.toISOString()
}

export class OneDb {
  readonly db: DatabaseSync

  constructor(path: string) {
    this.db = new DatabaseSync(path)
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;')
    this.migrate()
  }

  close(): void {
    this.db.close()
  }

  private migrate(): void {
    const version = Number((this.db.prepare('PRAGMA user_version').get() as Row).user_version)
    for (let v = version; v < MIGRATIONS.length; v++) {
      this.db.exec('BEGIN')
      try {
        this.db.exec(MIGRATIONS[v])
        this.db.exec(`PRAGMA user_version = ${v + 1}`)
        this.db.exec('COMMIT')
      } catch (e) {
        this.db.exec('ROLLBACK')
        throw e
      }
    }
  }

  // ---------- items ----------

  createItem(input: NewItem, log = true): Item {
    const id = randomUUID()
    const t = now()
    this.db
      .prepare(
        `INSERT INTO items (id, type, title, body, raw_dump, status, sort_state, due_at, remind_at, priority, recurrence, tags, people, data, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.type ?? 'note',
        (input.title ?? '').trim() || (input.rawDump ?? input.body ?? '').trim().slice(0, 80) || 'Untitled',
        input.body ?? '',
        input.rawDump ?? '',
        input.status ?? 'open',
        input.sortState ?? 2,
        input.dueAt ?? null,
        input.remindAt ?? null,
        input.priority ?? 0,
        input.recurrence ?? null,
        JSON.stringify(input.tags ?? []),
        JSON.stringify(input.people ?? []),
        JSON.stringify(input.data ?? {}),
        t,
        t
      )
    const item = this.getItem(id)!
    if (log) this.logActivity('create', 'item', id, `Created ${item.type} "${item.title}"`, null)
    return item
  }

  getItem(id: string): Item | null {
    const r = this.db.prepare('SELECT * FROM items WHERE id = ?').get(id) as Row | undefined
    return r ? rowToItem(r) : null
  }

  listItems(q: ItemQuery = {}): Item[] {
    const where: string[] = []
    const args: (string | number)[] = []
    if (q.onlyDeleted) where.push('i.deleted_at IS NOT NULL')
    else if (!q.includeDeleted) where.push('i.deleted_at IS NULL')
    if (q.type) {
      where.push('i.type = ?')
      args.push(q.type)
    }
    if (q.status) {
      where.push('i.status = ?')
      args.push(q.status)
    }
    if (q.sortState !== undefined) {
      where.push('i.sort_state = ?')
      args.push(q.sortState)
    }
    if (q.dueBefore) {
      where.push('i.due_at IS NOT NULL AND i.due_at <= ?')
      args.push(q.dueBefore)
    }
    let from = 'items i'
    let order = 'ORDER BY i.updated_at DESC'
    if (q.search && q.search.trim()) {
      const fq = ftsQuery(q.search)
      if (fq) {
        from = 'items_fts f JOIN items i ON i.rowid = f.rowid'
        where.push('items_fts MATCH ?')
        args.push(fq)
        order = 'ORDER BY rank'
      }
    }
    const sql = `SELECT i.* FROM ${from} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ${order} LIMIT ?`
    args.push(q.limit ?? 500)
    return (this.db.prepare(sql).all(...args) as Row[]).map(rowToItem)
  }

  updateItem(id: string, patch: NewItem, log = true): Item {
    const before = this.getItem(id)
    if (!before) throw new Error(`Item ${id} not found`)
    const map: Record<string, [string, unknown]> = {
      type: ['type', patch.type],
      title: ['title', patch.title],
      body: ['body', patch.body],
      rawDump: ['raw_dump', patch.rawDump],
      status: ['status', patch.status],
      sortState: ['sort_state', patch.sortState],
      dueAt: ['due_at', patch.dueAt],
      remindAt: ['remind_at', patch.remindAt],
      priority: ['priority', patch.priority],
      recurrence: ['recurrence', patch.recurrence],
      tags: ['tags', patch.tags && JSON.stringify(patch.tags)],
      people: ['people', patch.people && JSON.stringify(patch.people)],
      data: ['data', patch.data && JSON.stringify({ ...before.data, ...patch.data })]
    }
    const sets: string[] = []
    const args: (string | number | null)[] = []
    for (const key of Object.keys(patch)) {
      const m = map[key]
      if (!m || m[1] === undefined) continue
      sets.push(`${m[0]} = ?`)
      args.push(m[1] as string | number | null)
    }
    if (patch.remindAt !== undefined) sets.push('reminded_at = NULL')
    sets.push('updated_at = ?')
    args.push(now())
    args.push(id)
    this.db.prepare(`UPDATE items SET ${sets.join(', ')} WHERE id = ?`).run(...args)
    const after = this.getItem(id)!

    // Completing a recurring task schedules the next one.
    if (patch.status === 'done' && before.status !== 'done' && before.recurrence && before.dueAt) {
      const next = nextOccurrence(before.dueAt, before.recurrence)
      if (next) {
        const offset = before.remindAt ? new Date(before.dueAt).getTime() - new Date(before.remindAt).getTime() : null
        this.createItem(
          {
            type: before.type,
            title: before.title,
            body: before.body,
            priority: before.priority,
            recurrence: before.recurrence,
            tags: before.tags,
            people: before.people,
            dueAt: next,
            remindAt: offset !== null ? new Date(new Date(next).getTime() - offset).toISOString() : null
          },
          false
        )
      }
    }
    if (log) this.logActivity('update', 'item', id, `Updated ${after.type} "${after.title}"`, before)
    return after
  }

  /** Soft delete: moves to trash (restorable for 30 days). */
  deleteItem(id: string): void {
    const before = this.getItem(id)
    if (!before) return
    this.db.prepare('UPDATE items SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now(), now(), id)
    this.logActivity('delete', 'item', id, `Moved ${before.type} "${before.title}" to trash`, before)
  }

  restoreItem(id: string): void {
    this.db.prepare('UPDATE items SET deleted_at = NULL, updated_at = ? WHERE id = ?').run(now(), id)
    const item = this.getItem(id)
    if (item) this.logActivity('restore', 'item', id, `Restored "${item.title}"`, null)
  }

  purgeTrash(olderThanDays = 30): number {
    const cutoff = new Date(Date.now() - olderThanDays * 86400000).toISOString()
    const r = this.db.prepare('DELETE FROM items WHERE deleted_at IS NOT NULL AND deleted_at < ?').run(cutoff)
    return Number(r.changes)
  }

  dueReminders(at: string): Item[] {
    return (
      this.db
        .prepare(
          `SELECT * FROM items WHERE deleted_at IS NULL AND status = 'open' AND remind_at IS NOT NULL
           AND remind_at <= ? AND reminded_at IS NULL`
        )
        .all(at) as Row[]
    ).map(rowToItem)
  }

  markReminded(id: string): void {
    this.db.prepare('UPDATE items SET reminded_at = ? WHERE id = ?').run(now(), id)
  }

  // ---------- activity / undo ----------

  logActivity(action: string, entity: string, entityId: string, summary: string, undo: unknown): void {
    this.db
      .prepare('INSERT INTO activity_log (id, at, action, entity, entity_id, summary, undo) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(randomUUID(), now(), action, entity, entityId, summary, undo === null ? null : JSON.stringify(undo))
  }

  listActivity(limit = 100): ActivityEntry[] {
    return (this.db.prepare('SELECT * FROM activity_log ORDER BY at DESC, rowid DESC LIMIT ?').all(limit) as Row[]).map(
      (r) => ({
        id: r.id as string,
        at: r.at as string,
        action: r.action as string,
        entity: r.entity as string,
        entityId: r.entity_id as string,
        summary: r.summary as string,
        undo: j(r.undo, null)
      })
    )
  }

  /** Undo one activity entry. Returns a human summary of what happened. */
  undoActivity(activityId: string): string {
    const r = this.db.prepare('SELECT * FROM activity_log WHERE id = ?').get(activityId) as Row | undefined
    if (!r) throw new Error('Nothing to undo')
    const action = r.action as string
    const entity = r.entity as string
    const entityId = r.entity_id as string
    const undo = j<Record<string, unknown> | null>(r.undo, null)
    if (entity === 'item') {
      if (action === 'create') {
        this.db.prepare('UPDATE items SET deleted_at = ? WHERE id = ?').run(now(), entityId)
      } else if (action === 'delete') {
        this.db.prepare('UPDATE items SET deleted_at = NULL WHERE id = ?').run(entityId)
      } else if (action === 'update' && undo) {
        const b = undo as unknown as Item
        this.db
          .prepare(
            `UPDATE items SET type=?, title=?, body=?, status=?, sort_state=?, due_at=?, remind_at=?, priority=?, recurrence=?, tags=?, people=?, data=?, updated_at=? WHERE id=?`
          )
          .run(
            b.type,
            b.title,
            b.body,
            b.status,
            b.sortState,
            b.dueAt,
            b.remindAt,
            b.priority,
            b.recurrence,
            JSON.stringify(b.tags),
            JSON.stringify(b.people),
            JSON.stringify(b.data),
            now(),
            entityId
          )
      } else {
        throw new Error('This change cannot be undone')
      }
    } else if (entity === 'file' && undo && typeof undo.from === 'string' && typeof undo.to === 'string') {
      // File moves are undone by the caller (needs fs); signal with a marker.
      return `file:${undo.to}=>${undo.from}`
    } else {
      throw new Error('This change cannot be undone')
    }
    this.db.prepare('DELETE FROM activity_log WHERE id = ?').run(activityId)
    return `Undid: ${r.summary as string}`
  }

  // ---------- attachments ----------

  addAttachment(a: Omit<Attachment, 'id' | 'createdAt'>): Attachment {
    const id = randomUUID()
    const t = now()
    this.db
      .prepare('INSERT INTO attachments (id, item_id, name, path, mime, size, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, a.itemId, a.name, a.path, a.mime, a.size, t)
    return { ...a, id, createdAt: t }
  }

  listAttachments(itemId?: string): Attachment[] {
    const rows = (
      itemId
        ? this.db.prepare('SELECT * FROM attachments WHERE item_id = ? ORDER BY created_at DESC').all(itemId)
        : this.db.prepare('SELECT * FROM attachments ORDER BY created_at DESC').all()
    ) as Row[]
    return rows.map((r) => ({
      id: r.id as string,
      itemId: (r.item_id as string) ?? null,
      name: r.name as string,
      path: r.path as string,
      mime: r.mime as string,
      size: Number(r.size),
      createdAt: r.created_at as string
    }))
  }

  deleteAttachment(id: string): Attachment | null {
    const a = this.listAttachments().find((x) => x.id === id) ?? null
    this.db.prepare('DELETE FROM attachments WHERE id = ?').run(id)
    return a
  }

  // ---------- chat ----------

  createChatSession(title: string): ChatSession {
    const id = randomUUID()
    const t = now()
    this.db.prepare('INSERT INTO chat_sessions (id, title, created_at) VALUES (?, ?, ?)').run(id, title, t)
    return { id, title, claudeSessionId: null, createdAt: t }
  }

  listChatSessions(): ChatSession[] {
    return (this.db.prepare('SELECT * FROM chat_sessions ORDER BY created_at DESC').all() as Row[]).map((r) => ({
      id: r.id as string,
      title: r.title as string,
      claudeSessionId: (r.claude_session_id as string) ?? null,
      createdAt: r.created_at as string
    }))
  }

  getChatSession(id: string): ChatSession | null {
    return this.listChatSessions().find((s) => s.id === id) ?? null
  }

  setClaudeSession(id: string, claudeSessionId: string): void {
    this.db.prepare('UPDATE chat_sessions SET claude_session_id = ? WHERE id = ?').run(claudeSessionId, id)
  }

  deleteChatSession(id: string): void {
    this.db.prepare('DELETE FROM chat_messages WHERE session_id = ?').run(id)
    this.db.prepare('DELETE FROM chat_sessions WHERE id = ?').run(id)
  }

  addChatMessage(sessionId: string, role: ChatMessage['role'], content: string): ChatMessage {
    const id = randomUUID()
    const t = now()
    this.db
      .prepare('INSERT INTO chat_messages (id, session_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, sessionId, role, content, t)
    return { id, sessionId, role, content, createdAt: t }
  }

  listChatMessages(sessionId: string): ChatMessage[] {
    return (
      this.db.prepare('SELECT * FROM chat_messages WHERE session_id = ? ORDER BY created_at, rowid').all(sessionId) as Row[]
    ).map((r) => ({
      id: r.id as string,
      sessionId: r.session_id as string,
      role: r.role as ChatMessage['role'],
      content: r.content as string,
      createdAt: r.created_at as string
    }))
  }

  // ---------- schedules ----------

  private rowToSchedule(r: Row): Schedule {
    return {
      id: r.id as string,
      name: r.name as string,
      time: r.time as string,
      days: j<number[]>(r.days, []),
      prompt: r.prompt as string,
      enabled: Number(r.enabled) === 1,
      lastRunAt: (r.last_run_at as string) ?? null,
      lastResult: (r.last_result as string) ?? null,
      createdAt: r.created_at as string
    }
  }

  listSchedules(): Schedule[] {
    return (this.db.prepare('SELECT * FROM schedules ORDER BY time').all() as Row[]).map((r) => this.rowToSchedule(r))
  }

  saveSchedule(s: Partial<Schedule> & { name: string; time: string; prompt: string }): Schedule {
    if (!/^\d{2}:\d{2}$/.test(s.time)) throw new Error('Time must be HH:MM')
    if (s.id && this.listSchedules().some((x) => x.id === s.id)) {
      this.db
        .prepare('UPDATE schedules SET name=?, time=?, days=?, prompt=?, enabled=? WHERE id=?')
        .run(s.name, s.time, JSON.stringify(s.days ?? []), s.prompt, s.enabled === false ? 0 : 1, s.id)
      this.logActivity('update', 'schedule', s.id, `Updated schedule "${s.name}"`, null)
      return this.listSchedules().find((x) => x.id === s.id)!
    }
    const id = randomUUID()
    this.db
      .prepare('INSERT INTO schedules (id, name, time, days, prompt, enabled, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, s.name, s.time, JSON.stringify(s.days ?? []), s.prompt, s.enabled === false ? 0 : 1, now())
    this.logActivity('create', 'schedule', id, `Created schedule "${s.name}"`, null)
    return this.listSchedules().find((x) => x.id === id)!
  }

  deleteSchedule(id: string): void {
    this.db.prepare('DELETE FROM schedules WHERE id = ?').run(id)
  }

  markScheduleRun(id: string, result: string): void {
    this.db.prepare('UPDATE schedules SET last_run_at = ?, last_result = ? WHERE id = ?').run(now(), result, id)
  }

  // ---------- mood ----------

  addMood(m: Omit<MoodLog, 'id' | 'at'> & { at?: string }): MoodLog {
    const id = randomUUID()
    const at = m.at ?? now()
    this.db
      .prepare(
        'INSERT INTO mood_logs (id, at, mood, energy, stress, sleep_hours, note, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run(id, at, m.mood, m.energy, m.stress, m.sleepHours, m.note ?? '', m.source)
    return { ...m, id, at, note: m.note ?? '' }
  }

  listMoods(sinceIso?: string): MoodLog[] {
    const rows = (
      sinceIso
        ? this.db.prepare('SELECT * FROM mood_logs WHERE at >= ? ORDER BY at').all(sinceIso)
        : this.db.prepare('SELECT * FROM mood_logs ORDER BY at').all()
    ) as Row[]
    return rows.map((r) => ({
      id: r.id as string,
      at: r.at as string,
      mood: r.mood === null ? null : Number(r.mood),
      energy: r.energy === null ? null : Number(r.energy),
      stress: r.stress === null ? null : Number(r.stress),
      sleepHours: r.sleep_hours === null ? null : Number(r.sleep_hours),
      note: r.note as string,
      source: r.source as MoodLog['source']
    }))
  }

  deleteMood(id: string): void {
    this.db.prepare('DELETE FROM mood_logs WHERE id = ?').run(id)
  }

  // ---------- settings ----------

  getSetting<T>(key: string, fallback: T): T {
    const r = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as Row | undefined
    return r ? j<T>(r.value, fallback) : fallback
  }

  setSetting(key: string, value: unknown): void {
    this.db
      .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(key, JSON.stringify(value))
  }

  // ---------- backup ----------

  exportAll(): Record<string, unknown[]> {
    const out: Record<string, unknown[]> = {}
    for (const t of ['items', 'attachments', 'chat_sessions', 'chat_messages', 'schedules', 'mood_logs', 'settings']) {
      out[t] = this.db.prepare(`SELECT * FROM ${t}`).all()
    }
    return out
  }

  importAll(data: Record<string, Row[]>): void {
    this.db.exec('BEGIN')
    try {
      for (const [table, rows] of Object.entries(data)) {
        if (!/^[a-z_]+$/.test(table) || !Array.isArray(rows)) continue
        for (const row of rows) {
          const cols = Object.keys(row).filter((c) => /^[a-z_]+$/.test(c))
          if (!cols.length) continue
          const key = table === 'settings' ? 'key' : 'id'
          if (row[key] !== undefined) this.db.prepare(`DELETE FROM ${table} WHERE ${key} = ?`).run(row[key] as string)
          this.db
            .prepare(`INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`)
            .run(...cols.map((c) => row[c] as string | number | null))
        }
      }
      this.db.exec("INSERT INTO items_fts(items_fts) VALUES('rebuild')")
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }

  /** Writes a consistent copy of the database to `path` (for cloud-folder backups). */
  backupTo(path: string): void {
    this.db.exec(`VACUUM INTO '${path.replace(/'/g, "''")}'`)
  }
}
