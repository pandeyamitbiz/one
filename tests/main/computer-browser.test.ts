import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createServer, type Server } from 'node:http'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BrowserController } from '../../src/main/computer/browser'
import { findChrome, closeLaunchedChrome } from '../../src/main/computer/cdp'
import { createComputerTools, type BridgeLike } from '../../src/main/computer/tools'

/** Real Chrome end to end (skipped when no Chrome/Chromium is installed). */
const chrome = findChrome()
const d = chrome ? describe : describe.skip

const PAGE = `<!doctype html><title>Meeting</title><body>
<h1>New event</h1>
<form action="/saved" method="post">
  <label>Title <input name="title" placeholder="Event title"></label>
  <label>Pass <input type="password" name="pw" aria-label="Password"></label>
  <select aria-label="Duration"><option>30 min</option><option>1 hour</option></select>
  <button type="button" onclick="document.title='opened menu'">Menu</button>
  <button type="submit">Save</button>
</form></body>`

let server: Server
let base = ''
let saved = 0
let browser: BrowserController

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === '/saved') saved++
    res.setHeader('content-type', 'text/html')
    res.end(PAGE)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as any).port}/`
  browser = new BrowserController({ profileDir: mkdtempSync(join(tmpdir(), 'ziko-chrome-')), port: 9444, headless: true })
})
afterAll(() => {
  browser?.disconnect()
  closeLaunchedChrome()
  server?.close()
})

d('real Chrome', () => {
  const run = (approve: boolean) => {
    const confirms: string[] = []
    const logs: string[] = []
    const bridge: BridgeLike = {
      state: async () => ({ stopped: false }),
      log: async (s) => void logs.push(s),
      confirm: async (_k, s) => (confirms.push(s), approve),
      screenshot: async () => ({}),
      desktop: async () => ({})
    }
    return { tools: createComputerTools(browser, bridge), confirms, logs }
  }
  const refOf = (text: string, needle: string): number => {
    const m = text.split('\n').find((l) => l.includes(needle))
    if (!m) throw new Error(`no "${needle}" in snapshot:\n${text}`)
    return Number(/^\[(\d+)\]/.exec(m)![1])
  }

  it('opens a page, reads it, fills the form, and does not save without a yes', async () => {
    const { tools, confirms } = run(false)
    await tools.call('browser_open', { url: base })
    const snap = ((await tools.call('browser_snapshot', {}))[0] as any).text as string
    expect(snap).toContain('New event')
    expect(snap).toContain('button "Save"')
    await tools.call('browser_type', { ref: refOf(snap, 'Event title'), text: 'Sync with Priya' })
    await tools.call('browser_select', { ref: refOf(snap, 'Duration'), value: '1 hour' })
    await tools.call('browser_click', { ref: refOf(snap, 'button "Menu"') }) // harmless, no confirm
    expect(confirms).toEqual([])
    await expect(tools.call('browser_click', { ref: refOf(snap, 'button "Save"'), summary: 'Save the event' })).rejects.toThrow(/did not approve/)
    expect(confirms.length).toBe(1)
    expect(saved).toBe(0)
    const after = ((await tools.call('browser_snapshot', {}))[0] as any).text as string
    expect(after).toContain('value="Sync with Priya"')
    expect(after).toContain('opened menu')
  }, 60000)

  it('refuses the password box and takes screenshots', async () => {
    const { tools } = run(true)
    await tools.call('browser_open', { url: base })
    const snap = ((await tools.call('browser_snapshot', {}))[0] as any).text as string
    await expect(tools.call('browser_type', { ref: refOf(snap, 'Password'), text: 'x' })).rejects.toThrow(/password/)
    const shot = (await tools.call('browser_screenshot', {}))[0] as any
    expect(shot.type).toBe('image')
    expect(shot.data.length).toBeGreaterThan(500)
  }, 60000)

  it('saves after the user approves', async () => {
    const { tools, confirms } = run(true)
    await tools.call('browser_open', { url: base })
    const snap = ((await tools.call('browser_snapshot', {}))[0] as any).text as string
    await tools.call('browser_click', { ref: refOf(snap, 'button "Save"') })
    expect(confirms.length).toBe(1)
    expect(saved).toBe(1)
  }, 60000)
})
