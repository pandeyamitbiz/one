import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { OneDb } from '../../src/main/db/database'
import { makeSnapshot, mergeSnapshot, syncFolder } from '../../src/main/sync'

const mk = (): OneDb => new OneDb(':memory:')

describe('sync', () => {
  it('adds new items and finds them by search', () => {
    const a = mk()
    const b = mk()
    a.createItem({ type: 'task', title: 'Buy oat milk' })
    expect(mergeSnapshot(b, makeSnapshot(a, 'aaaa'))).toEqual({ added: 1, updated: 0 })
    expect(b.listItems({ search: 'oat' })).toHaveLength(1)
  })

  it('keeps the newest change, and carries deletes and restores', async () => {
    const a = mk()
    const b = mk()
    const it = a.createItem({ type: 'task', title: 'v1' })
    mergeSnapshot(b, makeSnapshot(a, 'aaaa'))
    await new Promise((r) => setTimeout(r, 5))
    b.updateItem(it.id, { title: 'v2 from b' })
    expect(mergeSnapshot(a, makeSnapshot(b, 'bbbb')).updated).toBe(1)
    expect(a.getItem(it.id)!.title).toBe('v2 from b')
    // older data does not overwrite newer data
    expect(mergeSnapshot(b, makeSnapshot(a, 'aaaa')).updated).toBe(0)
    await new Promise((r) => setTimeout(r, 5))
    a.deleteItem(it.id)
    mergeSnapshot(b, makeSnapshot(a, 'aaaa'))
    expect(b.listItems()).toHaveLength(0)
    await new Promise((r) => setTimeout(r, 5))
    b.restoreItem(it.id)
    mergeSnapshot(a, makeSnapshot(b, 'bbbb'))
    expect(a.listItems()).toHaveLength(1)
  })

  it('merges mood check-ins once and rejects junk', () => {
    const a = mk()
    const b = mk()
    a.addMood({ mood: 1, energy: 3, stress: null, sleepHours: null, note: '', source: 'checkin' })
    mergeSnapshot(b, makeSnapshot(a, 'aaaa'))
    mergeSnapshot(b, makeSnapshot(a, 'aaaa'))
    expect(b.listMoods()).toHaveLength(1)
    expect(() => mergeSnapshot(b, { hello: 1 })).toThrow()
  })

  it('syncs two devices through one folder, each writing only its own file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'one-sync-'))
    const a = mk()
    const b = mk()
    a.createItem({ type: 'note', title: 'from laptop' })
    syncFolder(a, dir)
    const r = syncFolder(b, dir)
    expect(r).toMatchObject({ added: 1, devices: 1, errors: [] })
    b.createItem({ type: 'note', title: 'from phone' })
    syncFolder(b, dir)
    syncFolder(a, dir)
    expect(a.listItems().map((i) => i.title).sort()).toEqual(['from laptop', 'from phone'])
    expect(readdirSync(dir)).toHaveLength(2)
    writeFileSync(join(dir, 'one-sync-zzzz9999.json'), '{broken')
    expect(syncFolder(a, dir).errors).toHaveLength(1)
  })
})
