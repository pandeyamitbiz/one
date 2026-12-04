import { describe, it, expect, beforeEach } from 'vitest'
import { mkdtempSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { OneDb } from '../../src/main/db/database'
import { callTool, isInside, TOOLS } from '../../src/main/mcp/tools'

let db: OneDb
let root: string
let ctx: { db: OneDb; trashDir: string }
beforeEach(() => {
  db = new OneDb(':memory:')
  root = mkdtempSync(join(tmpdir(), 'one-tools-'))
  mkdirSync(join(root, 'allowed'))
  db.setSetting('approvedFolders', [join(root, 'allowed')])
  ctx = { db, trashDir: join(root, 'trash') }
})

describe('MCP tools', () => {
  it('exposes well-formed tools', () => {
    for (const t of TOOLS) {
      expect(t.name).toMatch(/^[a-z_]+$/)
      expect(t.inputSchema.type).toBe('object')
    }
  })

  it('switches Ziko\'s voice and rejects bad values', () => {
    callTool(ctx, 'set_voice', { gender: 'male' })
    expect((ctx.db.getSetting('settings', {}) as any).voiceGender).toBe('male')
    expect(() => callTool(ctx, 'set_voice', { gender: 'robot' })).toThrow()
  })

  it('does full CRUD on items', () => {
    const c = callTool(ctx, 'create_item', { type: 'task', title: 'Pay rent', dueAt: '2026-12-01T00:00:00Z' }) as any
    expect((callTool(ctx, 'search_items', { query: 'rent' }) as any[]).length).toBe(1)
    callTool(ctx, 'update_item', { id: c.id, status: 'done', ignored: 'x' })
    expect((callTool(ctx, 'get_item', { id: c.id }) as any).status).toBe('done')
    callTool(ctx, 'delete_item', { id: c.id })
    expect((callTool(ctx, 'search_items', { query: 'rent' }) as any[]).length).toBe(0)
    callTool(ctx, 'restore_item', { id: c.id })
    expect((callTool(ctx, 'search_items', {}) as any[]).length).toBe(1)
  })

  it('stores times from Ziko as UTC so reminders fire on time', () => {
    const c = callTool(ctx, 'create_item', { type: 'task', title: 'Gym', dueAt: '2026-12-05T09:00:00+05:30', remindAt: '2026-12-05T08:45:00+05:30' }) as any
    expect(c.dueAt).toBe('2026-12-05T03:30:00.000Z')
    expect(db.dueReminders('2026-12-05T03:14:00.000Z')).toEqual([])
    expect(db.dueReminders('2026-12-05T03:15:00.000Z').length).toBe(1)
    const u = callTool(ctx, 'update_item', { id: c.id, dueAt: null }) as any
    expect(u.dueAt).toBeNull()
    expect(() => callTool(ctx, 'update_item', { id: c.id, dueAt: 'next tuesday' })).toThrow(/Invalid date/)
  })

  it('summarizes today and logs mood', () => {
    callTool(ctx, 'create_item', { type: 'task', title: 'Late', dueAt: '2020-01-01T00:00:00Z' })
    callTool(ctx, 'log_mood', { mood: 1, energy: 3 })
    const t = callTool(ctx, 'get_today', {}) as any
    expect(t.dueOrOverdue[0].title).toBe('Late')
    expect(t.latestMood.energy).toBe(3)
  })

  it('trashes and moves files only inside allowed folders, with undo info', () => {
    const f = join(root, 'allowed', 'a.txt')
    writeFileSync(f, 'hi')
    const moved = callTool(ctx, 'move_file', { from: f, to: join(root, 'allowed', 'b.txt') }) as any
    expect(existsSync(moved.movedTo)).toBe(true)
    const tr = callTool(ctx, 'trash_file', { path: moved.movedTo }) as any
    expect(existsSync(tr.trashedTo)).toBe(true)
    expect(existsSync(moved.movedTo)).toBe(false)
    const [last] = db.listActivity()
    expect(db.undoActivity(last.id)).toMatch(/^file:/)

    const outside = join(root, 'secret.txt')
    writeFileSync(outside, 'no')
    expect(() => callTool(ctx, 'trash_file', { path: outside })).toThrow(/outside/)
    expect(() => callTool(ctx, 'trash_file', { path: join(root, 'allowed', '..', 'secret.txt') })).toThrow(/outside/)
  })

  it('checks folder containment without prefix tricks', () => {
    expect(isInside('/a/b/c', ['/a/b'])).toBe(true)
    expect(isInside('/a/bc', ['/a/b'])).toBe(false)
    expect(isInside('/a/b', ['/a/b'])).toBe(true)
  })

  it('manages schedules', () => {
    const s = callTool(ctx, 'save_schedule', { name: 'Brief', time: '08:00', prompt: 'brief' }) as any
    expect((callTool(ctx, 'list_schedules', {}) as any[]).length).toBe(1)
    callTool(ctx, 'delete_schedule', { id: s.id })
    expect((callTool(ctx, 'list_schedules', {}) as any[]).length).toBe(0)
  })
})

import { needsComputer } from '../../src/main/intent'
describe('needsComputer', () => {
  it('only starts browser tools when asked', () => {
    expect(needsComputer('what do I have today?')).toBe(false)
    expect(needsComputer('check my calendar for tomorrow')).toBe(true)
    expect(needsComputer('open youtube.com')).toBe(true)
    expect(needsComputer('yes do it', 'Shall I click Save? Please tap Yes on the confirmation card')).toBe(true)
  })
})
