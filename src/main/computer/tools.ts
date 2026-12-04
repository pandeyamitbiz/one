import type { ElementInfo } from './safety'
import { classifyClick, classifyEnter, classifyUrl, describeClick, typingBlocked } from './safety'
import { formatSnapshot, KEY_NAMES, type Snapshot } from './browser'

/**
 * The tools Ziko gets for using the browser and the screen. Served over MCP by mcp/computer.ts.
 * Every action goes through the safety rules first, and every action is written to the activity log.
 */

export interface ToolDef {
  name: string
  description: string
  inputSchema: Record<string, unknown>
}

export type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }

/** What the tools need from the browser (BrowserController implements this). */
export interface BrowserLike {
  open(url: string): Promise<void>
  back(): Promise<void>
  snapshot(): Promise<Snapshot>
  screenshotPng(): Promise<string>
  elementInfo(ref: number): Promise<ElementInfo>
  activeElementInfo(): Promise<ElementInfo | null>
  click(ref: number): Promise<void>
  type(ref: number, text: string, clear: boolean): Promise<void>
  select(ref: number, value: string): Promise<string>
  press(key: string): Promise<void>
  scroll(direction: 'up' | 'down' | 'top' | 'bottom'): Promise<void>
}

/** What the tools need from One's main process (the HTTP bridge). */
export interface BridgeLike {
  state(): Promise<{ stopped: boolean }>
  log(summary: string): Promise<void>
  confirm(kind: 'browser' | 'desktop', summary: string, detail?: string): Promise<boolean>
  screenshot(): Promise<{ data?: string; width?: number; height?: number; error?: string; stopped?: boolean }>
  desktop(req: Record<string, unknown>): Promise<{ result?: string; error?: string; stopped?: boolean }>
}

const commitProps = {
  commit: {
    type: 'boolean',
    description:
      'Set true when this action sends, submits, saves, books, pays, posts, invites or deletes something. The user is then asked to confirm first.'
  },
  summary: { type: 'string', description: 'With commit=true: one plain sentence saying what will happen, shown to the user (e.g. "Send the email to Priya about Friday").' }
}

export const COMPUTER_TOOLS: ToolDef[] = [
  {
    name: 'browser_open',
    description:
      "Open a web page in Ziko's Chrome window (the user's own sign-ins live there). Then call browser_snapshot to read it. Examples: https://calendar.google.com, https://mail.google.com.",
    inputSchema: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] }
  },
  {
    name: 'browser_snapshot',
    description:
      'Read the current page: its visible text and a numbered list of clickable or typeable items like [12] button "Save". Use the numbers with browser_click, browser_type and browser_select. Numbers change after every snapshot.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'browser_screenshot',
    description: 'Look at the current browser page as a picture. Use when the text snapshot is not enough (charts, calendars, layout).',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'browser_click',
    description: 'Click an item from the latest snapshot. Buttons like Send, Save, Pay, Book, Delete make the user confirm first.',
    inputSchema: { type: 'object', properties: { ref: { type: 'integer' }, ...commitProps }, required: ['ref'] }
  },
  {
    name: 'browser_type',
    description: 'Type into a text box from the latest snapshot (replaces what is there unless clear=false). Never works on password or card boxes.',
    inputSchema: {
      type: 'object',
      properties: { ref: { type: 'integer' }, text: { type: 'string' }, clear: { type: 'boolean', default: true } },
      required: ['ref', 'text']
    }
  },
  {
    name: 'browser_select',
    description: 'Choose an option in a dropdown (<select>) from the latest snapshot, by its visible text.',
    inputSchema: { type: 'object', properties: { ref: { type: 'integer' }, value: { type: 'string' } }, required: ['ref', 'value'] }
  },
  {
    name: 'browser_press',
    description: `Press a key in the page. Enter can submit or send, so the user may be asked to confirm. Keys: ${KEY_NAMES.join(', ')}.`,
    inputSchema: { type: 'object', properties: { key: { type: 'string' }, ...commitProps }, required: ['key'] }
  },
  {
    name: 'browser_scroll',
    description: 'Scroll the page.',
    inputSchema: { type: 'object', properties: { direction: { type: 'string', enum: ['up', 'down', 'top', 'bottom'] } }, required: ['direction'] }
  },
  { name: 'browser_back', description: 'Go back one page.', inputSchema: { type: 'object', properties: {} } },
  {
    name: 'ask_user_to_confirm',
    description:
      'Ask the user to approve something before you do it, with a card on their screen. Use for anything you are unsure about. Returns approved or refused. Do not proceed when refused.',
    inputSchema: { type: 'object', properties: { summary: { type: 'string' }, detail: { type: 'string' } }, required: ['summary'] }
  },
  {
    name: 'screen_screenshot',
    description: 'Take a picture of the whole screen (all apps, not only the browser). Coordinates for screen_click refer to this picture.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'screen_click',
    description: 'Click at a point on the screen picture. The user must allow every use (or allow 5 minutes).',
    inputSchema: {
      type: 'object',
      properties: { x: { type: 'integer' }, y: { type: 'integer' }, button: { type: 'string', enum: ['left', 'right', 'double'] }, why: { type: 'string' } },
      required: ['x', 'y']
    }
  },
  {
    name: 'screen_type',
    description: 'Type text into whatever has focus on the screen. The user must allow it.',
    inputSchema: { type: 'object', properties: { text: { type: 'string' }, why: { type: 'string' } }, required: ['text'] }
  },
  {
    name: 'screen_key',
    description: 'Press a key or shortcut on the screen, like "Enter" or "ctrl+s". The user must allow it.',
    inputSchema: { type: 'object', properties: { key: { type: 'string' }, why: { type: 'string' } }, required: ['key'] }
  },
  {
    name: 'screen_scroll',
    description: 'Scroll the wheel on the screen. dy > 0 scrolls down. The user must allow it.',
    inputSchema: { type: 'object', properties: { dy: { type: 'integer' }, x: { type: 'integer' }, y: { type: 'integer' } }, required: ['dy'] }
  }
]

export class Stopped extends Error {
  constructor() {
    super('The user pressed Stop. Do not continue; tell them you stopped.')
  }
}

const text = (t: string): Content[] => [{ type: 'text', text: t }]

export function createComputerTools(browser: BrowserLike, bridge: BridgeLike) {
  let lastLoggedUrl = ''

  const alive = async (): Promise<void> => {
    if ((await bridge.state()).stopped) throw new Stopped()
  }

  /** Ask when the rules say so. Throws when the user refuses. */
  const gate = async (needs: boolean, summary: string, detail: string): Promise<void> => {
    if (!needs) return
    if (!(await bridge.confirm('browser', summary, detail))) throw new Error('The user did not approve this. Do not do it, and do not try another way to do the same thing. Ask them what they want instead.')
  }

  async function call(name: string, a: Record<string, any>): Promise<Content[]> {
    await alive()
    switch (name) {
      case 'browser_open': {
        const url = String(a.url ?? '')
        const v = classifyUrl(url)
        if (v.blocked) throw new Error(v.reason)
        await gate(v.needsConfirm, `Open ${url}`, v.reason)
        await browser.open(url)
        await bridge.log(`🌐 Opened ${url}`)
        lastLoggedUrl = url
        return text(`Opened ${url}. Call browser_snapshot to read it.`)
      }
      case 'browser_snapshot': {
        const s = await browser.snapshot()
        if (s.url !== lastLoggedUrl) {
          lastLoggedUrl = s.url
          await bridge.log(`👀 Read “${s.title.slice(0, 60) || s.url}”`)
        }
        return text(formatSnapshot(s))
      }
      case 'browser_screenshot': {
        const data = await browser.screenshotPng()
        await bridge.log('📸 Looked at the browser page')
        return [{ type: 'image', data, mimeType: 'image/png' }]
      }
      case 'browser_click': {
        const ref = Number(a.ref)
        const el = await browser.elementInfo(ref)
        if (el.disabled) throw new Error('That item is disabled.')
        const v = classifyClick(el, Boolean(a.commit))
        await gate(v.needsConfirm, describeClick(el, a.summary), [v.reason, el.context && `On the page: ${el.context}`].filter(Boolean).join('\n'))
        await browser.click(ref)
        await bridge.log(`🖱 Clicked “${el.label.slice(0, 60) || el.tag}” on ${el.host}`)
        return text(`Clicked “${el.label.slice(0, 60)}”. Call browser_snapshot to see what changed.`)
      }
      case 'browser_type': {
        const ref = Number(a.ref)
        const el = await browser.elementInfo(ref)
        const blocked = typingBlocked(el)
        if (blocked) throw new Error(blocked)
        const value = String(a.text ?? '')
        await browser.type(ref, value, a.clear !== false)
        await bridge.log(`⌨ Typed “${value.slice(0, 50)}${value.length > 50 ? '…' : ''}” into “${el.label.slice(0, 40)}” on ${el.host}`)
        return text(`Typed into “${el.label.slice(0, 40)}”. Nothing has been sent or saved yet.`)
      }
      case 'browser_select': {
        const ref = Number(a.ref)
        const el = await browser.elementInfo(ref)
        const chosen = await browser.select(ref, String(a.value ?? ''))
        await bridge.log(`☑ Chose “${chosen}” in “${el.label.slice(0, 40)}” on ${el.host}`)
        return text(`Chose “${chosen}”.`)
      }
      case 'browser_press': {
        const key = String(a.key ?? '')
        if (key === 'Enter') {
          const el = await browser.activeElementInfo()
          const v = classifyEnter(el, Boolean(a.commit))
          await gate(v.needsConfirm, a.summary?.trim() || `Press Enter${el ? ` in “${el.label.slice(0, 50)}”` : ''} (on ${el?.host ?? 'the page'})`, [v.reason, el?.context && `On the page: ${el.context}`].filter(Boolean).join('\n'))
        } else if (a.commit) {
          await gate(true, a.summary?.trim() || `Press ${key}`, '')
        }
        await browser.press(key)
        await bridge.log(`⌨ Pressed ${key}`)
        return text(`Pressed ${key}.`)
      }
      case 'browser_scroll':
        await browser.scroll(a.direction)
        return text('Scrolled.')
      case 'browser_back':
        await browser.back()
        await bridge.log('↩ Went back')
        return text('Went back.')
      case 'ask_user_to_confirm': {
        const ok = await bridge.confirm('browser', String(a.summary ?? 'Continue?'), String(a.detail ?? ''))
        return text(ok ? 'The user approved. You may continue.' : 'The user refused. Do not do it.')
      }
      case 'screen_screenshot': {
        const r = await bridge.screenshot()
        if (r.stopped) throw new Stopped()
        if (r.error || !r.data) throw new Error(r.error ?? 'Could not capture the screen')
        return [
          { type: 'image', data: r.data, mimeType: 'image/png' },
          { type: 'text', text: `Screen picture is ${r.width}×${r.height}. Use coordinates from this picture.` }
        ]
      }
      case 'screen_click':
      case 'screen_type':
      case 'screen_key':
      case 'screen_scroll': {
        const kind = name === 'screen_click' ? (a.button === 'right' ? 'right_click' : a.button === 'double' ? 'double_click' : 'click') : name.slice(7)
        const r = await bridge.desktop({ kind, x: a.x, y: a.y, text: a.text, key: a.key, dy: a.dy, why: a.why })
        if (r.stopped) throw new Stopped()
        if (r.error) throw new Error(r.error)
        await bridge.log(`🖥 ${kind.replace('_', ' ')} on screen${a.why ? `: ${String(a.why).slice(0, 80)}` : ''}`)
        return text(`Done (${kind}). Take a screen_screenshot to check the result.`)
      }
      default:
        throw new Error(`Unknown tool ${name}`)
    }
  }

  return { tools: COMPUTER_TOOLS, call }
}
