#!/usr/bin/env node
// A stand-in for the Claude Code CLI used by the end-to-end test. It speaks the same
// stream-json protocol and, for chats, really calls One's MCP server to create an item.
import { readFileSync } from 'node:fs'
import { spawn } from 'node:child_process'

const args = process.argv.slice(2)
if (args.includes('--version')) {
  console.log('9.9.9 (Fake Claude Code)')
  process.exit(0)
}
const out = (o) => process.stdout.write(JSON.stringify(o) + '\n')
const sid = 'fake-session-1'
let prompt = ''
process.stdin.on('data', (d) => (prompt += d))
process.stdin.on('end', async () => {
  out({ type: 'system', subtype: 'init', session_id: sid })
  const say = (text) => {
    for (const w of text.match(/\S+\s*/g) ?? []) out({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: w } } })
    out({ type: 'assistant', message: { content: [{ type: 'text', text }] } })
  }
  if (prompt.includes('sorting brain')) {
    const dump = prompt.split('<dump>')[1]?.split('</dump>')[0]?.trim() ?? ''
    const due = new Date(Date.now() + 3600e3).toISOString()
    const json = JSON.stringify({
      type: 'task', title: dump.replace(/^remind me to /i, '').slice(0, 60), body: '', dueAt: due, remindAt: due,
      priority: 2, recurrence: null, tags: ['errand'], people: ['Rahul'], decision: null, conversation: null,
      mood: { mood: 1, energy: 4, stress: null }
    })
    say(json)
    out({ type: 'result', result: json, session_id: sid, is_error: false })
    return
  }
  const i = args.indexOf('--mcp-config')
  let created = null
  if (i >= 0) {
    const cfg = JSON.parse(readFileSync(args[i + 1], 'utf8')).mcpServers.one
    const p = spawn(cfg.command, cfg.args, { env: { ...process.env, ...cfg.env } })
    let buf = ''
    const waiters = new Map()
    p.stdout.on('data', (d) => {
      buf += d
      let k
      while ((k = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, k); buf = buf.slice(k + 1)
        const m = JSON.parse(line); waiters.get(m.id)?.(m); waiters.delete(m.id)
      }
    })
    const call = (id, method, params) => new Promise((r) => { waiters.set(id, r); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n') })
    await call(1, 'initialize', { protocolVersion: '2025-06-18' })
    const tools = await call(2, 'tools/list', {})
    out({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'mcp__one__create_item', input: {} }] } })
    const r = await call(3, 'tools/call', { name: 'create_item', arguments: { type: 'task', title: 'Buy milk (from chat)', tags: ['home'] } })
    created = JSON.parse(r.result.content[0].text)
    p.stdin.end()
    say(`Done! I added "${created.title}" to your tasks. I can use ${tools.result.tools.length} tools.`)
  } else {
    say('Here is your report. Everything looks fine.')
  }
  out({ type: 'result', result: created ? `Done! I added "${created.title}" to your tasks.` : 'Here is your report.', session_id: sid, is_error: false })
})
