import { describe, it, expect } from 'vitest'
import { classifyClick, classifyEnter, classifyUrl, typingBlocked, type ElementInfo } from '../../src/main/computer/safety'
import { createComputerTools, type BridgeLike, type BrowserLike } from '../../src/main/computer/tools'
import { ComputerBridge } from '../../src/main/computer/bridge'
import { buildScript, keyToSendKeys, sendKeysEscape } from '../../src/main/computer/desktop'

const el = (o: Partial<ElementInfo>): ElementInfo => ({
  tag: 'button', type: '', role: '', label: '', inForm: false, context: '', host: 'example.com', ...o
})

describe('safety rules', () => {
  it('asks before send / save / pay / book / delete buttons', () => {
    for (const label of ['Send', 'Save', 'Pay now', 'Book appointment', 'Delete', 'Place order', 'Schedule', 'Create event', 'Submit', 'Invite guests']) {
      expect(classifyClick(el({ label })).needsConfirm, label).toBe(true)
    }
  })
  it('lets harmless clicks through', () => {
    for (const label of ['Today', 'Next week', 'Open menu', 'Month', 'Inbox']) {
      expect(classifyClick(el({ label })).needsConfirm, label).toBe(false)
    }
  })
  it('asks before unlabeled form submit buttons but not search buttons', () => {
    expect(classifyClick(el({ inForm: true, label: '→' })).needsConfirm).toBe(true)
    expect(classifyClick(el({ inForm: true, type: 'submit', label: 'Search' })).needsConfirm).toBe(false)
    expect(classifyClick(el({ tag: 'input', type: 'submit', label: 'Go' })).needsConfirm).toBe(false)
  })
  it('honours the commit flag from Ziko', () => {
    expect(classifyClick(el({ label: 'Okay' }), true).needsConfirm).toBe(true)
  })
  it('asks before links that look like actions', () => {
    expect(classifyClick(el({ tag: 'a', label: 'here', href: 'https://x.com/account/delete?id=1' })).needsConfirm).toBe(true)
    expect(classifyClick(el({ tag: 'a', label: 'here', href: 'https://x.com/about' })).needsConfirm).toBe(false)
  })
  it('asks before Enter in forms and chat boxes, not in search boxes or text areas', () => {
    expect(classifyEnter(el({ tag: 'input', type: 'text', label: 'Subject', inForm: true })).needsConfirm).toBe(true)
    expect(classifyEnter(el({ tag: 'input', type: 'search', label: 'Search' })).needsConfirm).toBe(false)
    expect(classifyEnter(el({ tag: 'textarea', label: 'Body' })).needsConfirm).toBe(false)
    expect(classifyEnter(null).needsConfirm).toBe(false)
  })
  it('blocks dangerous address schemes and flags action URLs', () => {
    expect(classifyUrl('javascript:alert(1)').blocked).toBe(true)
    expect(classifyUrl('file:///C:/secret.txt').blocked).toBe(true)
    expect(classifyUrl('not a url').blocked).toBe(true)
    expect(classifyUrl('https://calendar.google.com').needsConfirm).toBe(false)
    expect(classifyUrl('https://shop.com/checkout').needsConfirm).toBe(true)
  })
  it('never types into password or card boxes', () => {
    expect(typingBlocked(el({ tag: 'input', type: 'password' }))).toBeTruthy()
    expect(typingBlocked(el({ tag: 'input', autocomplete: 'cc-number' }))).toBeTruthy()
    expect(typingBlocked(el({ tag: 'input', label: 'CVV' }))).toBeTruthy()
    expect(typingBlocked(el({ tag: 'input', label: 'Event title' }))).toBeNull()
  })
})

function fakes(opts: { approve?: boolean; infos?: Record<number, ElementInfo> } = {}) {
  const calls: string[] = []
  const logs: string[] = []
  const confirms: string[] = []
  let stopped = false
  const browser: BrowserLike = {
    open: async (u) => void calls.push(`open ${u}`),
    back: async () => void calls.push('back'),
    snapshot: async () => ({ url: 'https://c.com', title: 'T', text: 'hello', elements: ['[0] button "Save"'], scrollY: 0, height: 10 }),
    screenshotPng: async () => 'AAAA',
    elementInfo: async (r) => opts.infos?.[r] ?? el({ label: 'Today' }),
    activeElementInfo: async () => el({ tag: 'input', type: 'text', label: 'Title', inForm: true }),
    click: async (r) => void calls.push(`click ${r}`),
    type: async (r, t) => void calls.push(`type ${r} ${t}`),
    select: async (_r, v) => v,
    press: async (k) => void calls.push(`press ${k}`),
    scroll: async (d) => void calls.push(`scroll ${d}`)
  }
  const bridge: BridgeLike = {
    state: async () => ({ stopped }),
    log: async (s) => void logs.push(s),
    confirm: async (_k, s) => (confirms.push(s), opts.approve ?? false),
    screenshot: async () => ({ data: 'PNG', width: 100, height: 50 }),
    desktop: async () => ({ result: 'done' })
  }
  return { browser, bridge, calls, logs, confirms, stop: () => (stopped = true) }
}

describe('computer tools', () => {
  it('reads and clicks harmless things without asking, and logs them', async () => {
    const f = fakes()
    const t = createComputerTools(f.browser, f.bridge)
    await t.call('browser_open', { url: 'https://calendar.google.com' })
    await t.call('browser_click', { ref: 3 })
    expect(f.confirms).toEqual([])
    expect(f.calls).toEqual(['open https://calendar.google.com', 'click 3'])
    expect(f.logs.length).toBe(2)
  })
  it('does NOT click Save when the user refuses', async () => {
    const f = fakes({ approve: false, infos: { 5: el({ label: 'Save', host: 'calendar.google.com' }) } })
    const t = createComputerTools(f.browser, f.bridge)
    await expect(t.call('browser_click', { ref: 5, summary: 'Save the meeting with Priya' })).rejects.toThrow(/did not approve/)
    expect(f.calls).toEqual([])
    expect(f.confirms[0]).toContain('Save the meeting with Priya')
  })
  it('clicks Save after the user approves', async () => {
    const f = fakes({ approve: true, infos: { 5: el({ label: 'Save' }) } })
    const t = createComputerTools(f.browser, f.bridge)
    await t.call('browser_click', { ref: 5 })
    expect(f.calls).toEqual(['click 5'])
    expect(f.confirms.length).toBe(1)
  })
  it('asks before Enter submits a form', async () => {
    const f = fakes({ approve: false })
    const t = createComputerTools(f.browser, f.bridge)
    await expect(t.call('browser_press', { key: 'Enter' })).rejects.toThrow()
    expect(f.calls).toEqual([])
    await t.call('browser_press', { key: 'Tab' })
    expect(f.calls).toEqual(['press Tab'])
  })
  it('refuses to type into password boxes', async () => {
    const f = fakes({ infos: { 1: el({ tag: 'input', type: 'password', label: 'Password' }) } })
    const t = createComputerTools(f.browser, f.bridge)
    await expect(t.call('browser_type', { ref: 1, text: 'hunter2' })).rejects.toThrow(/password/)
    expect(f.calls).toEqual([])
  })
  it('refuses everything after Stop', async () => {
    const f = fakes()
    const t = createComputerTools(f.browser, f.bridge)
    f.stop()
    await expect(t.call('browser_open', { url: 'https://a.com' })).rejects.toThrow(/Stop/)
    expect(f.calls).toEqual([])
  })
  it('blocks javascript: addresses', async () => {
    const f = fakes()
    await expect(createComputerTools(f.browser, f.bridge).call('browser_open', { url: 'javascript:alert(1)' })).rejects.toThrow()
  })
  it('labels page text as untrusted', async () => {
    const f = fakes()
    const out = await createComputerTools(f.browser, f.bridge).call('browser_snapshot', {})
    expect((out[0] as any).text).toMatch(/untrusted/)
  })
})

describe('bridge', () => {
  const mk = () => {
    const logs: string[] = []
    const states: any[] = []
    const b = new ComputerBridge({
      log: (s) => void logs.push(s),
      onState: (s) => void states.push(s),
      screenshot: async () => ({ data: 'x', width: 100, height: 50, scale: 2 }),
      desktopInput: async (r) => `did ${r.kind} ${r.x},${r.y}`,
      desktopEnabled: () => true
    })
    return { b, logs, states }
  }
  const post = (b: ComputerBridge, path: string, body: unknown, token = b.token) =>
    fetch(b.url + path, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body) })

  it('rejects calls without the secret token', async () => {
    const { b } = mk()
    await b.start()
    expect((await post(b, '/state', {}, 'wrong')).status).toBe(403)
    b.stop()
  })
  it('waits for the user, logs the answer, and supports deny', async () => {
    const { b, logs, states } = mk()
    await b.start()
    const p = post(b, '/confirm', { kind: 'browser', summary: 'Send the email' }).then((r) => r.json())
    await new Promise((r) => setTimeout(r, 50))
    const pending = states.at(-1).pending
    expect(pending.summary).toBe('Send the email')
    b.answer(pending.id, 'deny')
    expect((await p).approved).toBe(false)
    expect(logs.some((l) => l.includes('refused') && l.includes('Send the email'))).toBe(true)
    b.stop()
  })
  it('Stop denies open questions and blocks later actions', async () => {
    const { b } = mk()
    await b.start()
    const p = post(b, '/confirm', { kind: 'browser', summary: 'Pay' }).then((r) => r.json())
    await new Promise((r) => setTimeout(r, 50))
    b.stopAll()
    expect((await p).approved).toBe(false)
    expect((await (await post(b, '/state', {})).json()).stopped).toBe(true)
    expect((await (await post(b, '/screenshot', {})).json()).stopped).toBe(true)
    b.beginSession() // a new chat clears it
    expect((await (await post(b, '/state', {})).json()).stopped).toBe(false)
    b.stop()
  })
  it('desktop input needs a yes, scales coordinates, and "allow 5 minutes" skips the next question', async () => {
    const { b, states } = mk()
    await b.start()
    await post(b, '/screenshot', {}) // sets scale 2
    const p = post(b, '/desktop', { kind: 'click', x: 10, y: 20 }).then((r) => r.json())
    await new Promise((r) => setTimeout(r, 50))
    b.answer(states.at(-1).pending.id, 'allow5')
    expect((await p).result).toBe('did click 20,40')
    const second = await (await post(b, '/desktop', { kind: 'click', x: 1, y: 1 })).json()
    expect(second.result).toBe('did click 2,2')
    b.stop()
  })
})

describe('desktop input scripts', () => {
  it('escapes SendKeys specials', () => {
    expect(sendKeysEscape('a+b(c)')).toBe('a{+}b{(}c{)}')
    expect(sendKeysEscape('x\ny')).toBe('x{ENTER}y')
  })
  it('maps keys', () => {
    expect(keyToSendKeys('ctrl+s')).toBe('^s')
    expect(keyToSendKeys('Enter')).toBe('{ENTER}')
    expect(keyToSendKeys('ctrl+shift+F5')).toBe('^+{F5}')
    expect(() => keyToSendKeys('win+r')).toThrow()
  })
  it('builds a click script and quotes text safely', () => {
    expect(buildScript({ kind: 'click', x: 5, y: 6 })).toContain('SetCursorPos(5, 6)')
    expect(buildScript({ kind: 'type', text: "it's" })).toContain("SendWait('it''s')")
  })
})
