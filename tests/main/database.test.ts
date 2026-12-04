import { describe, it, expect, beforeEach } from 'vitest'
import { OneDb, ftsQuery, nextOccurrence } from '../../src/main/db/database'

let db: OneDb
beforeEach(() => {
  db = new OneDb(':memory:')
})

describe('items', () => {
  it('creates, lists, updates and soft-deletes items', () => {
    const a = db.createItem({ type: 'task', title: 'Call the CA', dueAt: '2026-12-05T04:30:00.000Z', tags: ['money'] })
    db.createItem({ type: 'note', rawDump: 'Idea: a mascot that dances' })
    expect(db.listItems().length).toBe(2)
    expect(db.listItems({ type: 'task' })[0].title).toBe('Call the CA')

    const u = db.updateItem(a.id, { status: 'done', priority: 2 })
    expect(u.status).toBe('done')
    expect(u.priority).toBe(2)

    db.deleteItem(a.id)
    expect(db.listItems().length).toBe(1)
    expect(db.listItems({ onlyDeleted: true }).length).toBe(1)
    db.restoreItem(a.id)
    expect(db.listItems().length).toBe(2)
  })

  it('uses the dump as title when none is given', () => {
    const n = db.createItem({ rawDump: 'remember to buy milk' })
    expect(n.title).toBe('remember to buy milk')
  })

  it('finds items with full-text prefix search, including Hindi', () => {
    db.createItem({ title: 'Renew passport', body: 'needs photo' })
    db.createItem({ title: 'दूध खरीदना', body: 'शाम को' })
    db.createItem({ title: 'Something else' })
    expect(db.listItems({ search: 'passp' }).map((i) => i.title)).toEqual(['Renew passport'])
    expect(db.listItems({ search: 'दूध' }).map((i) => i.title)).toEqual(['दूध खरीदना'])
    const it = db.listItems({ search: 'passport' })[0]
    db.updateItem(it.id, { title: 'Renew visa' })
    expect(db.listItems({ search: 'passport' })).toEqual([])
    expect(db.listItems({ search: 'visa' }).length).toBe(1)
  })

  it('creates the next occurrence when a recurring task is completed', () => {
    const t = db.createItem({ type: 'task', title: 'Gym', dueAt: '2026-12-04T01:00:00.000Z', recurrence: 'daily' })
    db.updateItem(t.id, { status: 'done' })
    const open = db.listItems({ type: 'task', status: 'open' })
    expect(open.length).toBe(1)
    expect(open[0].dueAt).toBe('2026-12-05T01:00:00.000Z')
  })

  it('returns due reminders once', () => {
    const t = db.createItem({ type: 'task', title: 'Pay rent', remindAt: '2026-12-01T00:00:00.000Z' })
    expect(db.dueReminders('2026-12-02T00:00:00.000Z').map((i) => i.id)).toEqual([t.id])
    db.markReminded(t.id)
    expect(db.dueReminders('2026-12-02T00:00:00.000Z')).toEqual([])
  })
})

describe('activity and undo', () => {
  it('undoes create, update and delete', () => {
    const t = db.createItem({ title: 'A' })
    db.updateItem(t.id, { title: 'B' })
    let [last] = db.listActivity()
    db.undoActivity(last.id)
    expect(db.getItem(t.id)!.title).toBe('A')

    db.deleteItem(t.id)
    ;[last] = db.listActivity()
    db.undoActivity(last.id)
    expect(db.getItem(t.id)!.deletedAt).toBeNull()
  })
})

describe('other tables', () => {
  it('stores chat, schedules, moods and settings', () => {
    const s = db.createChatSession('Hi')
    db.addChatMessage(s.id, 'user', 'hello')
    db.addChatMessage(s.id, 'assistant', 'namaste')
    expect(db.listChatMessages(s.id).map((m) => m.content)).toEqual(['hello', 'namaste'])
    db.setClaudeSession(s.id, 'abc')
    expect(db.getChatSession(s.id)!.claudeSessionId).toBe('abc')

    const sc = db.saveSchedule({ name: 'Brief', time: '08:00', prompt: 'brief me', days: [1, 2] })
    expect(db.listSchedules()[0].days).toEqual([1, 2])
    db.saveSchedule({ ...sc, enabled: false })
    expect(db.listSchedules()[0].enabled).toBe(false)
    expect(() => db.saveSchedule({ name: 'x', time: '8am', prompt: 'y' })).toThrow()

    db.addMood({ mood: 1, energy: 4, stress: 2, sleepHours: 7, note: '', source: 'checkin' })
    expect(db.listMoods()[0].energy).toBe(4)

    db.setSetting('approvedFolders', ['C:/Users/ameet'])
    expect(db.getSetting('approvedFolders', [])).toEqual(['C:/Users/ameet'])
  })

  it('exports and imports everything', () => {
    db.createItem({ title: 'keep me' })
    const dump = db.exportAll()
    const other = new OneDb(':memory:')
    other.importAll(dump as never)
    expect(other.listItems()[0].title).toBe('keep me')
    expect(other.listItems({ search: 'keep' }).length).toBe(1)
    // importing the same export again must not duplicate items or corrupt search
    other.importAll(dump as never)
    expect(other.listItems().length).toBe(1)
    expect(other.listItems({ search: 'keep' }).length).toBe(1)
    other.updateItem(other.listItems()[0].id, { title: 'renamed' })
    expect(other.listItems({ search: 'keep' })).toEqual([])
    expect(other.listItems({ search: 'renamed' }).length).toBe(1)
  })
})

describe('helpers', () => {
  it('builds safe FTS queries', () => {
    expect(ftsQuery('buy "milk" OR')).toBe('"buy"* "milk"* "or"*')
    expect(ftsQuery('  ')).toBe('')
  })
  it('skips weekends for weekday recurrence', () => {
    // 2026-12-04 is a Friday
    const next = nextOccurrence('2026-12-04T09:00:00', 'weekdays')!
    expect(new Date(next).getDay()).toBe(1)
  })
})
