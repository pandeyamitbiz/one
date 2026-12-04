// Built by scripts/build-mobile.mjs from src/mobile and src/main. Do not edit.

// src/main/mcp/server.ts
import { createInterface } from "node:readline";

// src/main/db/database.ts
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
var MIGRATIONS = [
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
];
var now = () => (/* @__PURE__ */ new Date()).toISOString();
var j = (s, fallback) => {
  if (typeof s !== "string") return fallback;
  try {
    return JSON.parse(s);
  } catch {
    return fallback;
  }
};
function rowToItem(r) {
  return {
    id: r.id,
    type: r.type,
    title: r.title,
    body: r.body,
    rawDump: r.raw_dump,
    status: r.status,
    sortState: Number(r.sort_state),
    dueAt: r.due_at ?? null,
    remindAt: r.remind_at ?? null,
    priority: Number(r.priority),
    recurrence: r.recurrence ?? null,
    tags: j(r.tags, []),
    people: j(r.people, []),
    data: j(r.data, {}),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at ?? null
  };
}
function ftsQuery(text) {
  const words = text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 8);
  return words.map((w) => `"${w}"*`).join(" ");
}
function nextOccurrence(dueAt, recurrence) {
  if (!recurrence) return null;
  const d = new Date(dueAt);
  switch (recurrence) {
    case "daily":
      d.setDate(d.getDate() + 1);
      break;
    case "weekdays":
      do
        d.setDate(d.getDate() + 1);
      while (d.getDay() === 0 || d.getDay() === 6);
      break;
    case "weekly":
      d.setDate(d.getDate() + 7);
      break;
    case "monthly":
      d.setMonth(d.getMonth() + 1);
      break;
  }
  return d.toISOString();
}
var OneDb = class {
  db;
  constructor(path) {
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;");
    this.migrate();
  }
  close() {
    this.db.close();
  }
  migrate() {
    const version = Number(this.db.prepare("PRAGMA user_version").get().user_version);
    for (let v = version; v < MIGRATIONS.length; v++) {
      this.db.exec("BEGIN");
      try {
        this.db.exec(MIGRATIONS[v]);
        this.db.exec(`PRAGMA user_version = ${v + 1}`);
        this.db.exec("COMMIT");
      } catch (e) {
        this.db.exec("ROLLBACK");
        throw e;
      }
    }
  }
  // ---------- items ----------
  createItem(input, log = true) {
    const id = randomUUID();
    const t = now();
    this.db.prepare(
      `INSERT INTO items (id, type, title, body, raw_dump, status, sort_state, due_at, remind_at, priority, recurrence, tags, people, data, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      input.type ?? "note",
      (input.title ?? "").trim() || (input.rawDump ?? input.body ?? "").trim().slice(0, 80) || "Untitled",
      input.body ?? "",
      input.rawDump ?? "",
      input.status ?? "open",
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
    );
    const item = this.getItem(id);
    if (log) this.logActivity("create", "item", id, `Created ${item.type} "${item.title}"`, null);
    return item;
  }
  getItem(id) {
    const r = this.db.prepare("SELECT * FROM items WHERE id = ?").get(id);
    return r ? rowToItem(r) : null;
  }
  listItems(q = {}) {
    const where = [];
    const args = [];
    if (q.onlyDeleted) where.push("i.deleted_at IS NOT NULL");
    else if (!q.includeDeleted) where.push("i.deleted_at IS NULL");
    if (q.type) {
      where.push("i.type = ?");
      args.push(q.type);
    }
    if (q.status) {
      where.push("i.status = ?");
      args.push(q.status);
    }
    if (q.sortState !== void 0) {
      where.push("i.sort_state = ?");
      args.push(q.sortState);
    }
    if (q.dueBefore) {
      where.push("i.due_at IS NOT NULL AND i.due_at <= ?");
      args.push(q.dueBefore);
    }
    let from = "items i";
    let order = "ORDER BY i.updated_at DESC";
    if (q.search && q.search.trim()) {
      const fq = ftsQuery(q.search);
      if (fq) {
        from = "items_fts f JOIN items i ON i.rowid = f.rowid";
        where.push("items_fts MATCH ?");
        args.push(fq);
        order = "ORDER BY rank";
      }
    }
    const sql = `SELECT i.* FROM ${from} ${where.length ? "WHERE " + where.join(" AND ") : ""} ${order} LIMIT ?`;
    args.push(q.limit ?? 500);
    return this.db.prepare(sql).all(...args).map(rowToItem);
  }
  updateItem(id, patch, log = true) {
    const before = this.getItem(id);
    if (!before) throw new Error(`Item ${id} not found`);
    const map = {
      type: ["type", patch.type],
      title: ["title", patch.title],
      body: ["body", patch.body],
      rawDump: ["raw_dump", patch.rawDump],
      status: ["status", patch.status],
      sortState: ["sort_state", patch.sortState],
      dueAt: ["due_at", patch.dueAt],
      remindAt: ["remind_at", patch.remindAt],
      priority: ["priority", patch.priority],
      recurrence: ["recurrence", patch.recurrence],
      tags: ["tags", patch.tags && JSON.stringify(patch.tags)],
      people: ["people", patch.people && JSON.stringify(patch.people)],
      data: ["data", patch.data && JSON.stringify({ ...before.data, ...patch.data })]
    };
    const sets = [];
    const args = [];
    for (const key of Object.keys(patch)) {
      const m = map[key];
      if (!m || m[1] === void 0) continue;
      sets.push(`${m[0]} = ?`);
      args.push(m[1]);
    }
    if (patch.remindAt !== void 0) sets.push("reminded_at = NULL");
    sets.push("updated_at = ?");
    args.push(now());
    args.push(id);
    this.db.prepare(`UPDATE items SET ${sets.join(", ")} WHERE id = ?`).run(...args);
    const after = this.getItem(id);
    if (patch.status === "done" && before.status !== "done" && before.recurrence && before.dueAt) {
      const next = nextOccurrence(before.dueAt, before.recurrence);
      if (next) {
        const offset = before.remindAt ? new Date(before.dueAt).getTime() - new Date(before.remindAt).getTime() : null;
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
        );
      }
    }
    if (log) this.logActivity("update", "item", id, `Updated ${after.type} "${after.title}"`, before);
    return after;
  }
  /** Soft delete: moves to trash (restorable for 30 days). */
  deleteItem(id) {
    const before = this.getItem(id);
    if (!before) return;
    this.db.prepare("UPDATE items SET deleted_at = ?, updated_at = ? WHERE id = ?").run(now(), now(), id);
    this.logActivity("delete", "item", id, `Moved ${before.type} "${before.title}" to trash`, before);
  }
  restoreItem(id) {
    this.db.prepare("UPDATE items SET deleted_at = NULL, updated_at = ? WHERE id = ?").run(now(), id);
    const item = this.getItem(id);
    if (item) this.logActivity("restore", "item", id, `Restored "${item.title}"`, null);
  }
  purgeTrash(olderThanDays = 30) {
    const cutoff = new Date(Date.now() - olderThanDays * 864e5).toISOString();
    const r = this.db.prepare("DELETE FROM items WHERE deleted_at IS NOT NULL AND deleted_at < ?").run(cutoff);
    return Number(r.changes);
  }
  dueReminders(at) {
    return this.db.prepare(
      `SELECT * FROM items WHERE deleted_at IS NULL AND status = 'open' AND remind_at IS NOT NULL
           AND remind_at <= ? AND reminded_at IS NULL`
    ).all(at).map(rowToItem);
  }
  markReminded(id) {
    this.db.prepare("UPDATE items SET reminded_at = ? WHERE id = ?").run(now(), id);
  }
  // ---------- activity / undo ----------
  logActivity(action, entity, entityId, summary, undo) {
    this.db.prepare("INSERT INTO activity_log (id, at, action, entity, entity_id, summary, undo) VALUES (?, ?, ?, ?, ?, ?, ?)").run(randomUUID(), now(), action, entity, entityId, summary, undo === null ? null : JSON.stringify(undo));
  }
  listActivity(limit = 100) {
    return this.db.prepare("SELECT * FROM activity_log ORDER BY at DESC, rowid DESC LIMIT ?").all(limit).map(
      (r) => ({
        id: r.id,
        at: r.at,
        action: r.action,
        entity: r.entity,
        entityId: r.entity_id,
        summary: r.summary,
        undo: j(r.undo, null)
      })
    );
  }
  /** Undo one activity entry. Returns a human summary of what happened. */
  undoActivity(activityId) {
    const r = this.db.prepare("SELECT * FROM activity_log WHERE id = ?").get(activityId);
    if (!r) throw new Error("Nothing to undo");
    const action = r.action;
    const entity = r.entity;
    const entityId = r.entity_id;
    const undo = j(r.undo, null);
    if (entity === "item") {
      if (action === "create") {
        this.db.prepare("UPDATE items SET deleted_at = ? WHERE id = ?").run(now(), entityId);
      } else if (action === "delete") {
        this.db.prepare("UPDATE items SET deleted_at = NULL WHERE id = ?").run(entityId);
      } else if (action === "update" && undo) {
        const b = undo;
        this.db.prepare(
          `UPDATE items SET type=?, title=?, body=?, status=?, sort_state=?, due_at=?, remind_at=?, priority=?, recurrence=?, tags=?, people=?, data=?, updated_at=? WHERE id=?`
        ).run(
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
        );
      } else {
        throw new Error("This change cannot be undone");
      }
    } else if (entity === "file" && undo && typeof undo.from === "string" && typeof undo.to === "string") {
      return `file:${undo.to}=>${undo.from}`;
    } else {
      throw new Error("This change cannot be undone");
    }
    this.db.prepare("DELETE FROM activity_log WHERE id = ?").run(activityId);
    return `Undid: ${r.summary}`;
  }
  // ---------- attachments ----------
  addAttachment(a) {
    const id = randomUUID();
    const t = now();
    this.db.prepare("INSERT INTO attachments (id, item_id, name, path, mime, size, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(id, a.itemId, a.name, a.path, a.mime, a.size, t);
    return { ...a, id, createdAt: t };
  }
  listAttachments(itemId) {
    const rows = itemId ? this.db.prepare("SELECT * FROM attachments WHERE item_id = ? ORDER BY created_at DESC").all(itemId) : this.db.prepare("SELECT * FROM attachments ORDER BY created_at DESC").all();
    return rows.map((r) => ({
      id: r.id,
      itemId: r.item_id ?? null,
      name: r.name,
      path: r.path,
      mime: r.mime,
      size: Number(r.size),
      createdAt: r.created_at
    }));
  }
  deleteAttachment(id) {
    const a = this.listAttachments().find((x) => x.id === id) ?? null;
    this.db.prepare("DELETE FROM attachments WHERE id = ?").run(id);
    return a;
  }
  // ---------- chat ----------
  createChatSession(title) {
    const id = randomUUID();
    const t = now();
    this.db.prepare("INSERT INTO chat_sessions (id, title, created_at) VALUES (?, ?, ?)").run(id, title, t);
    return { id, title, claudeSessionId: null, createdAt: t };
  }
  listChatSessions() {
    return this.db.prepare("SELECT * FROM chat_sessions ORDER BY created_at DESC").all().map((r) => ({
      id: r.id,
      title: r.title,
      claudeSessionId: r.claude_session_id ?? null,
      createdAt: r.created_at
    }));
  }
  getChatSession(id) {
    return this.listChatSessions().find((s) => s.id === id) ?? null;
  }
  setClaudeSession(id, claudeSessionId) {
    this.db.prepare("UPDATE chat_sessions SET claude_session_id = ? WHERE id = ?").run(claudeSessionId, id);
  }
  deleteChatSession(id) {
    this.db.prepare("DELETE FROM chat_messages WHERE session_id = ?").run(id);
    this.db.prepare("DELETE FROM chat_sessions WHERE id = ?").run(id);
  }
  addChatMessage(sessionId, role, content) {
    const id = randomUUID();
    const t = now();
    this.db.prepare("INSERT INTO chat_messages (id, session_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)").run(id, sessionId, role, content, t);
    return { id, sessionId, role, content, createdAt: t };
  }
  listChatMessages(sessionId) {
    return this.db.prepare("SELECT * FROM chat_messages WHERE session_id = ? ORDER BY created_at, rowid").all(sessionId).map((r) => ({
      id: r.id,
      sessionId: r.session_id,
      role: r.role,
      content: r.content,
      createdAt: r.created_at
    }));
  }
  // ---------- schedules ----------
  rowToSchedule(r) {
    return {
      id: r.id,
      name: r.name,
      time: r.time,
      days: j(r.days, []),
      prompt: r.prompt,
      enabled: Number(r.enabled) === 1,
      lastRunAt: r.last_run_at ?? null,
      lastResult: r.last_result ?? null,
      createdAt: r.created_at
    };
  }
  listSchedules() {
    return this.db.prepare("SELECT * FROM schedules ORDER BY time").all().map((r) => this.rowToSchedule(r));
  }
  saveSchedule(s) {
    if (!/^\d{2}:\d{2}$/.test(s.time)) throw new Error("Time must be HH:MM");
    if (s.id && this.listSchedules().some((x) => x.id === s.id)) {
      this.db.prepare("UPDATE schedules SET name=?, time=?, days=?, prompt=?, enabled=? WHERE id=?").run(s.name, s.time, JSON.stringify(s.days ?? []), s.prompt, s.enabled === false ? 0 : 1, s.id);
      this.logActivity("update", "schedule", s.id, `Updated schedule "${s.name}"`, null);
      return this.listSchedules().find((x) => x.id === s.id);
    }
    const id = randomUUID();
    this.db.prepare("INSERT INTO schedules (id, name, time, days, prompt, enabled, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(id, s.name, s.time, JSON.stringify(s.days ?? []), s.prompt, s.enabled === false ? 0 : 1, now());
    this.logActivity("create", "schedule", id, `Created schedule "${s.name}"`, null);
    return this.listSchedules().find((x) => x.id === id);
  }
  deleteSchedule(id) {
    this.db.prepare("DELETE FROM schedules WHERE id = ?").run(id);
  }
  markScheduleRun(id, result) {
    this.db.prepare("UPDATE schedules SET last_run_at = ?, last_result = ? WHERE id = ?").run(now(), result, id);
  }
  // ---------- mood ----------
  addMood(m) {
    const id = randomUUID();
    const at = m.at ?? now();
    this.db.prepare(
      "INSERT INTO mood_logs (id, at, mood, energy, stress, sleep_hours, note, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
    ).run(id, at, m.mood, m.energy, m.stress, m.sleepHours, m.note ?? "", m.source);
    return { ...m, id, at, note: m.note ?? "" };
  }
  listMoods(sinceIso) {
    const rows = sinceIso ? this.db.prepare("SELECT * FROM mood_logs WHERE at >= ? ORDER BY at").all(sinceIso) : this.db.prepare("SELECT * FROM mood_logs ORDER BY at").all();
    return rows.map((r) => ({
      id: r.id,
      at: r.at,
      mood: r.mood === null ? null : Number(r.mood),
      energy: r.energy === null ? null : Number(r.energy),
      stress: r.stress === null ? null : Number(r.stress),
      sleepHours: r.sleep_hours === null ? null : Number(r.sleep_hours),
      note: r.note,
      source: r.source
    }));
  }
  deleteMood(id) {
    this.db.prepare("DELETE FROM mood_logs WHERE id = ?").run(id);
  }
  // ---------- settings ----------
  getSetting(key, fallback) {
    const r = this.db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
    return r ? j(r.value, fallback) : fallback;
  }
  setSetting(key, value) {
    this.db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, JSON.stringify(value));
  }
  // ---------- backup ----------
  exportAll() {
    const out = {};
    for (const t of ["items", "attachments", "chat_sessions", "chat_messages", "schedules", "mood_logs", "settings"]) {
      out[t] = this.db.prepare(`SELECT * FROM ${t}`).all();
    }
    return out;
  }
  importAll(data) {
    this.db.exec("BEGIN");
    try {
      for (const [table, rows] of Object.entries(data)) {
        if (!/^[a-z_]+$/.test(table) || !Array.isArray(rows)) continue;
        for (const row of rows) {
          const cols = Object.keys(row).filter((c) => /^[a-z_]+$/.test(c));
          if (!cols.length) continue;
          const key = table === "settings" ? "key" : "id";
          if (row[key] !== void 0) this.db.prepare(`DELETE FROM ${table} WHERE ${key} = ?`).run(row[key]);
          this.db.prepare(`INSERT INTO ${table} (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})`).run(...cols.map((c) => row[c]));
        }
      }
      this.db.exec("INSERT INTO items_fts(items_fts) VALUES('rebuild')");
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
  /** Writes a consistent copy of the database to `path` (for cloud-folder backups). */
  backupTo(path) {
    this.db.exec(`VACUUM INTO '${path.replace(/'/g, "''")}'`);
  }
};

// src/main/mcp/tools.ts
import { existsSync, mkdirSync, renameSync, cpSync, rmSync, statSync } from "node:fs";
import { basename, join, resolve, sep } from "node:path";
var itemFields = {
  type: { type: "string", enum: ["task", "decision", "conversation", "note"] },
  title: { type: "string" },
  body: { type: "string" },
  status: { type: "string", enum: ["open", "done", "archived"] },
  dueAt: { type: ["string", "null"], description: "ISO 8601 with UTC offset" },
  remindAt: { type: ["string", "null"], description: "ISO 8601 with UTC offset" },
  priority: { type: "integer", minimum: 0, maximum: 3 },
  recurrence: { type: ["string", "null"], enum: ["daily", "weekdays", "weekly", "monthly", null] },
  tags: { type: "array", items: { type: "string" } },
  people: { type: "array", items: { type: "string" } },
  data: {
    type: "object",
    description: "Extra fields. Decisions: question, options[{name,pros[],cons[]}], chosen, rationale, reviewOn, outcome. Conversations: occurredAt, summary, actionItems[]"
  }
};
var TOOLS = [
  {
    name: "search_items",
    description: "Search the user's tasks, decisions, conversations and notes (full-text, prefix match). Empty query lists recent items.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        type: itemFields.type,
        status: itemFields.status,
        limit: { type: "integer", default: 20 }
      }
    }
  },
  {
    name: "get_item",
    description: "Get one item with all its fields and attachments.",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] }
  },
  {
    name: "create_item",
    description: "Create a task, decision, conversation note or note.",
    inputSchema: { type: "object", properties: itemFields, required: ["type", "title"] }
  },
  {
    name: "update_item",
    description: 'Change any fields of an item (e.g. mark a task done with status "done").',
    inputSchema: { type: "object", properties: { id: { type: "string" }, ...itemFields }, required: ["id"] }
  },
  {
    name: "delete_item",
    description: "Move an item to the trash (restorable for 30 days). Confirm with the user first unless they clearly asked.",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] }
  },
  {
    name: "restore_item",
    description: "Restore an item from the trash.",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] }
  },
  {
    name: "get_today",
    description: "Overview for today: overdue and due tasks, decisions due for review, inbox count, latest mood.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "set_voice",
    description: `Change Ziko's own speaking voice when the user asks (e.g. "switch to a male voice", "use a female voice again"). Takes effect immediately and is remembered.`,
    inputSchema: {
      type: "object",
      properties: { gender: { type: "string", enum: ["female", "male"] } },
      required: ["gender"]
    }
  },
  {
    name: "log_mood",
    description: "Record the user's mood/energy/stress/sleep.",
    inputSchema: {
      type: "object",
      properties: {
        mood: { type: "integer", minimum: -2, maximum: 2 },
        energy: { type: "integer", minimum: 1, maximum: 5 },
        stress: { type: "integer", minimum: 1, maximum: 5 },
        sleepHours: { type: "number" },
        note: { type: "string" }
      }
    }
  },
  {
    name: "get_moods",
    description: "Mood, energy, stress and sleep logs for the last N days, to spot patterns.",
    inputSchema: { type: "object", properties: { days: { type: "integer", default: 14 } } }
  },
  {
    name: "list_schedules",
    description: "List scheduled jobs (things Ziko does automatically at set times).",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "save_schedule",
    description: 'Create or update a scheduled job. time is local "HH:MM"; days are 0-6 (Sun-Sat), empty for every day; prompt is what Ziko should do then.',
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        name: { type: "string" },
        time: { type: "string" },
        days: { type: "array", items: { type: "integer" } },
        prompt: { type: "string" },
        enabled: { type: "boolean" }
      },
      required: ["name", "time", "prompt"]
    }
  },
  {
    name: "delete_schedule",
    description: "Delete a scheduled job.",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] }
  },
  {
    name: "trash_file",
    description: "Delete a file or folder on the user's laptop safely: it is moved to One's trash and can be undone. Always use this instead of deleting files any other way.",
    inputSchema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] }
  },
  {
    name: "move_file",
    description: "Move or rename a file or folder (can be undone from the activity log).",
    inputSchema: { type: "object", properties: { from: { type: "string" }, to: { type: "string" } }, required: ["from", "to"] }
  },
  {
    name: "list_attachments",
    description: "List files the user uploaded or scanned into One, with their paths (read them with the Read tool).",
    inputSchema: { type: "object", properties: { itemId: { type: "string" } } }
  }
];
function isInside(path, folders) {
  const p = resolve(path).toLowerCase();
  return folders.some((f) => {
    const root = resolve(f).toLowerCase();
    return p === root || p.startsWith(root.endsWith(sep) ? root : root + sep);
  });
}
function moveAcross(from, to) {
  try {
    renameSync(from, to);
  } catch (e) {
    if (e.code !== "EXDEV") throw e;
    cpSync(from, to, { recursive: true });
    rmSync(from, { recursive: true, force: true });
  }
}
function toUtcIso(v) {
  if (typeof v !== "string" || !v) return null;
  const d = new Date(v);
  if (isNaN(d.getTime())) throw new Error(`Invalid date: ${v}`);
  return d.toISOString();
}
function pickItemFields(a) {
  const out = {};
  for (const k of Object.keys(itemFields)) if (a[k] !== void 0) out[k] = a[k];
  if (out.dueAt !== void 0) out.dueAt = toUtcIso(out.dueAt);
  if (out.remindAt !== void 0) out.remindAt = toUtcIso(out.remindAt);
  return out;
}
function callTool(ctx, name, args) {
  const { db: db2 } = ctx;
  const approved = () => db2.getSetting("approvedFolders", []);
  switch (name) {
    case "search_items":
      return db2.listItems({ search: args.query, type: args.type, status: args.status, limit: Math.min(args.limit ?? 20, 100) }).map((i) => ({
        id: i.id,
        type: i.type,
        title: i.title,
        status: i.status,
        dueAt: i.dueAt,
        tags: i.tags,
        people: i.people,
        body: i.body.slice(0, 300),
        updatedAt: i.updatedAt
      }));
    case "get_item": {
      const item = db2.getItem(args.id);
      if (!item) throw new Error("No item with that id");
      return { ...item, attachments: db2.listAttachments(item.id) };
    }
    case "create_item":
      return db2.createItem({ ...pickItemFields(args), type: args.type, sortState: 2 });
    case "update_item":
      return db2.updateItem(args.id, pickItemFields(args));
    case "delete_item":
      db2.deleteItem(args.id);
      return { ok: true, note: "Moved to trash; restorable for 30 days." };
    case "restore_item":
      db2.restoreItem(args.id);
      return { ok: true };
    case "get_today": {
      const end = /* @__PURE__ */ new Date();
      end.setHours(23, 59, 59, 999);
      const due = db2.listItems({ status: "open", dueBefore: end.toISOString() });
      const decisions = db2.listItems({ type: "decision", status: "open" }).filter((d) => d.data.reviewOn && new Date(d.data.reviewOn) <= end);
      const moods = db2.listMoods(new Date(Date.now() - 2 * 864e5).toISOString());
      return {
        now: (/* @__PURE__ */ new Date()).toString(),
        dueOrOverdue: due.map((i) => ({ id: i.id, title: i.title, dueAt: i.dueAt, priority: i.priority })),
        decisionsToReview: decisions.map((d) => ({ id: d.id, title: d.title, reviewOn: d.data.reviewOn })),
        inboxToConfirm: db2.listItems({ sortState: 1 }).length,
        latestMood: moods[moods.length - 1] ?? null
      };
    }
    case "set_voice": {
      if (args.gender !== "female" && args.gender !== "male") throw new Error('gender must be "female" or "male"');
      db2.setSetting("settings", { ...db2.getSetting("settings", {}), voiceGender: args.gender });
      return { ok: true, voice: args.gender };
    }
    case "log_mood":
      return db2.addMood({
        mood: args.mood ?? null,
        energy: args.energy ?? null,
        stress: args.stress ?? null,
        sleepHours: args.sleepHours ?? null,
        note: args.note ?? "",
        source: "checkin"
      });
    case "get_moods":
      return db2.listMoods(new Date(Date.now() - (args.days ?? 14) * 864e5).toISOString());
    case "list_schedules":
      return db2.listSchedules();
    case "save_schedule":
      return db2.saveSchedule(args);
    case "delete_schedule":
      db2.deleteSchedule(args.id);
      return { ok: true };
    case "trash_file": {
      const p = resolve(String(args.path));
      if (!isInside(p, approved())) throw new Error("That path is outside the folders you allowed in Settings.");
      if (!existsSync(p)) throw new Error("File not found");
      mkdirSync(ctx.trashDir, { recursive: true });
      const dest = join(ctx.trashDir, `${Date.now()}-${basename(p)}`);
      moveAcross(p, dest);
      db2.logActivity("trash", "file", p, `Moved ${p} to One trash`, { from: p, to: dest });
      return { ok: true, trashedTo: dest };
    }
    case "move_file": {
      const from = resolve(String(args.from));
      const to = resolve(String(args.to));
      if (!isInside(from, approved()) || !isInside(to, approved()))
        throw new Error("Both paths must be inside the folders you allowed in Settings.");
      if (!existsSync(from)) throw new Error("Source not found");
      if (existsSync(to) && !statSync(to).isDirectory()) throw new Error("Destination already exists");
      const dest = existsSync(to) && statSync(to).isDirectory() ? join(to, basename(from)) : to;
      moveAcross(from, dest);
      db2.logActivity("move", "file", from, `Moved ${from} to ${dest}`, { from, to: dest });
      return { ok: true, movedTo: dest };
    }
    case "list_attachments":
      return db2.listAttachments(args.itemId);
    default:
      throw new Error(`Unknown tool ${name}`);
  }
}

// src/main/mcp/server.ts
var [dbPath, trashDir] = process.argv.slice(2);
if (!dbPath || !trashDir) {
  process.stderr.write("usage: mcp.js <dbPath> <trashDir>\n");
  process.exit(2);
}
var db = new OneDb(dbPath);
function send(msg) {
  process.stdout.write(JSON.stringify(msg) + "\n");
}
function handle(req) {
  switch (req.method) {
    case "initialize":
      return {
        protocolVersion: req.params?.protocolVersion ?? "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "one", version: "0.1.0" }
      };
    case "ping":
      return {};
    case "tools/list":
      return { tools: TOOLS };
    case "tools/call": {
      try {
        const out = callTool({ db, trashDir }, req.params?.name, req.params?.arguments ?? {});
        return { content: [{ type: "text", text: JSON.stringify(out, null, 1) }] };
      } catch (e) {
        return { content: [{ type: "text", text: `Error: ${e.message}` }], isError: true };
      }
    }
    default:
      return void 0;
  }
}
var rl = createInterface({ input: process.stdin });
rl.on("line", (line) => {
  if (!line.trim()) return;
  let req;
  try {
    req = JSON.parse(line);
  } catch {
    return;
  }
  if (req.id === void 0 || req.id === null) return;
  const result = handle(req);
  if (result === void 0) send({ jsonrpc: "2.0", id: req.id, error: { code: -32601, message: "Method not found" } });
  else send({ jsonrpc: "2.0", id: req.id, result });
});
rl.on("close", () => {
  db.close();
  process.exit(0);
});
export {
  handle
};
