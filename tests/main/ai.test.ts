import { describe, it, expect } from 'vitest'
import { buildArgs, extractJson, parseStreamLine } from '../../src/main/ai/claude'
import { normalizeSort, parseSortReply, sortPrompt, sortToPatch } from '../../src/main/ai/sort'
import { isBackupDue, isScheduleDue } from '../../src/main/scheduler'
import type { Schedule } from '../../src/shared/types'

describe('claude bridge', () => {
  it('builds safe CLI args with tools off by default', () => {
    const a = buildArgs({ prompt: 'x', model: 'haiku' })
    expect(a).toContain('-p')
    expect(a[a.indexOf('--tools') + 1]).toBe('')
    expect(a).toContain('--no-session-persistence')
    expect(a[a.indexOf('--permission-mode') + 1]).toBe('dontAsk')
    const b = buildArgs({ prompt: 'x', resume: 'abc', addDirs: ['C:/a', 'D:/b'], mcpConfigPath: 'cfg.json', tools: ['Read'] })
    expect(b).toContain('--resume')
    expect(b).not.toContain('--no-session-persistence')
    expect(b.filter((x) => x === '--add-dir').length).toBe(2)
    expect(b).toContain('--strict-mcp-config')
    // a chat's first turn must be saved so the next turn can --resume it
    expect(buildArgs({ prompt: 'x', persist: true })).not.toContain('--no-session-persistence')
  })

  it('parses stream-json events, preferring deltas', () => {
    const state = { text: '', sessionId: null as string | null, result: null as any, sawDelta: false }
    const deltas: string[] = []
    const tools: string[] = []
    const o = { onText: (d: string) => deltas.push(d), onToolUse: (n: string) => tools.push(n) }
    parseStreamLine('{"type":"system","session_id":"s1"}', state, o)
    parseStreamLine('{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"Hel"}}}', state, o)
    parseStreamLine('{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"lo"}}}', state, o)
    parseStreamLine('{"type":"assistant","message":{"content":[{"type":"text","text":"Hello"},{"type":"tool_use","name":"mcp__one__get_today"}]}}', state, o)
    parseStreamLine('not json', state, o)
    parseStreamLine('{"type":"result","result":"Hello","session_id":"s1","is_error":false}', state, o)
    expect(deltas.join('')).toBe('Hello')
    expect(tools).toEqual(['mcp__one__get_today'])
    expect(state.sessionId).toBe('s1')
    expect(state.result.text).toBe('Hello')
  })

  it('extracts JSON from chatty or fenced replies', () => {
    expect(extractJson('Sure! ```json\n{"a": {"b": "}"}}\n``` done')).toEqual({ a: { b: '}' } })
    expect(extractJson('here {"x":1} and {"y":2}')).toEqual({ x: 1 })
    expect(extractJson('nothing')).toBeNull()
  })
})

describe('sorting', () => {
  it('prompt includes the dump and time zone', () => {
    const p = sortPrompt('kal doodh lana hai')
    expect(p).toContain('kal doodh lana hai')
    expect(p).toContain('Hinglish')
  })

  it('normalizes a good reply', () => {
    const r = parseSortReply(
      JSON.stringify({
        type: 'decision',
        title: 'Job offer',
        dueAt: '2026-12-10T10:00:00+05:30',
        priority: 7,
        tags: ['Career', 'Money'],
        decision: { question: 'A or B?', options: [{ name: 'A', pros: ['pay'], cons: [] }, { bad: true }] },
        mood: { mood: 5, energy: 2 }
      }),
      'dump'
    )!
    expect(r.type).toBe('decision')
    expect(r.priority).toBe(3)
    expect(r.tags).toEqual(['career', 'money'])
    expect(r.dueAt).toBe('2026-12-10T04:30:00.000Z')
    expect(r.decision!.options).toHaveLength(1)
    expect(r.mood).toEqual({ mood: 2, energy: 2, stress: null })
    const patch = sortToPatch(r)
    expect(patch.sortState).toBe(1)
    expect((patch.data as any).question).toBe('A or B?')
  })

  it('never throws on garbage', () => {
    const r = normalizeSort({ type: 'weird', title: 5, dueAt: 'not a date', recurrence: 'hourly' }, 'buy milk')
    expect(r.type).toBe('note')
    expect(r.title).toBe('buy milk')
    expect(r.dueAt).toBeNull()
    expect(r.recurrence).toBeNull()
    expect(parseSortReply('sorry, no', 'x')).toBeNull()
  })

  it('task reminders default to the due time', () => {
    const r = normalizeSort({ type: 'task', title: 't', dueAt: '2026-12-10T10:00:00Z' }, 't')
    expect(sortToPatch(r).remindAt).toBe('2026-12-10T10:00:00.000Z')
  })
})

describe('scheduler', () => {
  const base: Schedule = { id: '1', name: 'b', time: '08:00', days: [], prompt: 'p', enabled: true, lastRunAt: null, lastResult: null, createdAt: '' }
  const at = (h: number, m = 0, day = 4): Date => new Date(2026, 11, day, h, m)
  it('runs once a day at or after its time', () => {
    expect(isScheduleDue(base, at(7, 59))).toBe(false)
    expect(isScheduleDue(base, at(8, 0))).toBe(true)
    expect(isScheduleDue(base, at(9, 30))).toBe(true)
    expect(isScheduleDue({ ...base, lastRunAt: at(8, 0).toISOString() }, at(9, 30))).toBe(false)
    expect(isScheduleDue({ ...base, lastRunAt: at(8, 0, 3).toISOString() }, at(8, 1))).toBe(true)
  })
  it('respects days, enabled and the catch-up window', () => {
    expect(isScheduleDue({ ...base, days: [1] }, at(8, 1))).toBe(false) // Dec 4 2026 is a Friday
    expect(isScheduleDue({ ...base, days: [5] }, at(8, 1))).toBe(true)
    expect(isScheduleDue({ ...base, enabled: false }, at(8, 1))).toBe(false)
    expect(isScheduleDue(base, at(12, 0))).toBe(false)
  })
  it('backs up once per day', () => {
    expect(isBackupDue(null, new Date())).toBe(true)
    expect(isBackupDue(new Date().toISOString(), new Date())).toBe(false)
  })
})
