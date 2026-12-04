import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { OneDb } from './db/database'

/**
 * Folder sync between devices (laptop and phone), conflict-free by design.
 *
 * Every device writes ONLY its own file, "one-sync-<device>.json", into a shared folder
 * (kept in sync by OneDrive, Syncthing, Google Drive...) and merges in the files of the others.
 * Because no file is ever written by two devices, sync tools never create "conflicted copy" files.
 *
 * Merge rules: items and mood check-ins are synced. An item changed on both sides keeps the newest
 * change (a delete or restore counts as a change). Chats, schedules, settings and attachments stay on their device.
 */

type Row = Record<string, unknown>

export interface Snapshot {
  format: 'one-sync'
  version: 1
  device: string
  at: string
  items: Row[]
  mood_logs: Row[]
}

export interface SyncResult {
  file: string
  added: number
  updated: number
  devices: number
  errors: string[]
}

const FILE_RE = /^one-sync-([A-Za-z0-9_-]{4,64})\.json$/
const MAX_BYTES = 100 * 1024 * 1024
const ITEM_COLS = [
  'id', 'type', 'title', 'body', 'raw_dump', 'status', 'sort_state', 'due_at', 'remind_at', 'reminded_at',
  'priority', 'recurrence', 'tags', 'people', 'data', 'created_at', 'updated_at', 'deleted_at'
]
const MOOD_COLS = ['id', 'at', 'mood', 'energy', 'stress', 'sleep_hours', 'note', 'source']

/** A stable random id for this device, kept in the database. */
export function deviceId(db: OneDb): string {
  let id = db.getSetting<string>('syncDeviceId', '')
  if (!id) {
    id = randomUUID().slice(0, 8)
    db.setSetting('syncDeviceId', id)
  }
  return id
}

export function makeSnapshot(db: OneDb, device: string): Snapshot {
  return {
    format: 'one-sync',
    version: 1,
    device,
    at: new Date().toISOString(),
    items: db.db.prepare('SELECT * FROM items').all() as Row[],
    mood_logs: db.db.prepare('SELECT * FROM mood_logs').all() as Row[]
  }
}

const version = (r: Row): string => {
  const u = typeof r.updated_at === 'string' ? r.updated_at : ''
  const d = typeof r.deleted_at === 'string' ? r.deleted_at : ''
  return d > u ? d : u
}

const clean = (r: Row, cols: string[]): (string | number | null)[] =>
  cols.map((c) => {
    const v = r[c]
    return typeof v === 'string' || typeof v === 'number' ? v : null
  })

/** Merge a snapshot from another device into this database. Returns how many items were added / changed. */
export function mergeSnapshot(db: OneDb, snap: unknown): { added: number; updated: number } {
  const s = snap as Partial<Snapshot> | null
  if (!s || s.format !== 'one-sync' || s.version !== 1 || !Array.isArray(s.items)) throw new Error('Not a One sync file')
  let added = 0
  let updated = 0
  const d = db.db
  d.exec('BEGIN')
  try {
    for (const raw of s.items) {
      if (!raw || typeof raw.id !== 'string' || typeof raw.created_at !== 'string' || typeof raw.updated_at !== 'string') continue
      const local = d.prepare('SELECT * FROM items WHERE id = ?').get(raw.id) as Row | undefined
      if (local) {
        if (version(raw) <= version(local)) continue
        d.prepare('DELETE FROM items WHERE id = ?').run(raw.id) // plain delete so the search index stays right
        updated++
      } else added++
      d.prepare(`INSERT INTO items (${ITEM_COLS.join(',')}) VALUES (${ITEM_COLS.map(() => '?').join(',')})`).run(
        ...clean({ title: '', body: '', raw_dump: '', type: 'note', status: 'open', tags: '[]', people: '[]', data: '{}', sort_state: 2, priority: 0, ...raw }, ITEM_COLS)
      )
    }
    for (const raw of Array.isArray(s.mood_logs) ? s.mood_logs : []) {
      if (!raw || typeof raw.id !== 'string' || typeof raw.at !== 'string') continue
      d.prepare(`INSERT OR IGNORE INTO mood_logs (${MOOD_COLS.join(',')}) VALUES (${MOOD_COLS.map(() => '?').join(',')})`).run(
        ...clean({ note: '', source: 'checkin', ...raw }, MOOD_COLS)
      )
    }
    d.exec('COMMIT')
  } catch (e) {
    d.exec('ROLLBACK')
    throw e
  }
  return { added, updated }
}

/** Merge in every other device's file from the folder, then write this device's own file. */
export function syncFolder(db: OneDb, folder: string): SyncResult {
  mkdirSync(folder, { recursive: true })
  const me = deviceId(db)
  const own = `one-sync-${me}.json`
  const res: SyncResult = { file: join(folder, own), added: 0, updated: 0, devices: 0, errors: [] }
  for (const name of readdirSync(folder)) {
    const m = FILE_RE.exec(name)
    if (!m || name === own) continue
    const p = join(folder, name)
    try {
      if (statSync(p).size > MAX_BYTES) throw new Error('file too big')
      const r = mergeSnapshot(db, JSON.parse(readFileSync(p, 'utf8')))
      res.added += r.added
      res.updated += r.updated
      res.devices++
    } catch (e) {
      // A file that is still being uploaded can look broken; it is retried on the next sync.
      res.errors.push(`${name}: ${(e as Error).message}`)
    }
  }
  const tmp = join(folder, `.${own}.tmp`)
  writeFileSync(tmp, JSON.stringify(makeSnapshot(db, me)))
  renameSync(tmp, res.file)
  return res
}

export const syncFolderExists = (p: string): boolean => !!p && existsSync(p)
