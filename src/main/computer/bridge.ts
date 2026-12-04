import { createServer, type Server, type IncomingMessage } from 'node:http'
import { randomBytes, randomUUID } from 'node:crypto'
import type { ComputerConfirm, ComputerState } from '../../shared/types'

/**
 * A small local HTTP bridge (127.0.0.1 only, secret token) between One's main process and the computer-control
 * MCP server that Claude Code starts. It lets that server (1) ask the user to confirm risky actions,
 * (2) write to the activity log, (3) learn about the Stop button, and (4) use the screen.
 */

export type Decision = 'allow' | 'allow5' | 'deny'

export interface DesktopRequest {
  kind: 'click' | 'double_click' | 'right_click' | 'type' | 'key' | 'scroll'
  x?: number
  y?: number
  text?: string
  key?: string
  dy?: number
}

export interface BridgeHooks {
  log: (summary: string) => void
  onState: (s: ComputerState) => void
  /** scale = real screen pixels per picture pixel */
  screenshot: () => Promise<{ data: string; width: number; height: number; scale: number }>
  desktopInput: (r: DesktopRequest) => Promise<string>
  desktopEnabled: () => boolean
}

const CONFIRM_TIMEOUT_MS = 3 * 60 * 1000
const GRANT_MS = 5 * 60 * 1000

export class ComputerBridge {
  private server: Server | null = null
  readonly token = randomBytes(24).toString('hex')
  port = 0
  private stopped = false
  private active = false
  private last = ''
  private pending: { confirm: ComputerConfirm; resolve: (d: Decision) => void; timer: NodeJS.Timeout } | null = null
  private queue: Array<() => void> = []
  private desktopGrantUntil = 0
  private scale = 1

  constructor(private hooks: BridgeHooks) {}

  get url(): string {
    return `http://127.0.0.1:${this.port}`
  }

  state(): ComputerState {
    return { active: this.active, stopped: this.stopped, pending: this.pending?.confirm ?? null, last: this.last }
  }

  private emit(): void {
    this.hooks.onState(this.state())
  }

  /** A chat run starts: clear an earlier Stop. */
  beginSession(): void {
    this.stopped = false
    this.last = ''
    this.emit()
  }

  endSession(): void {
    this.active = false
    this.denyAll()
    this.emit()
  }

  /** The big Stop button: deny every question and tell the MCP server to quit. */
  stopAll(): void {
    this.stopped = true
    this.active = false
    this.desktopGrantUntil = 0
    this.denyAll()
    this.last = 'Stopped'
    this.hooks.log('⏹ You stopped Ziko')
    this.emit()
  }

  private denyAll(): void {
    this.queue = []
    if (this.pending) this.answer(this.pending.confirm.id, 'deny')
  }

  private touch(summary?: string): void {
    this.active = true
    if (summary) this.last = summary
    this.emit()
  }

  /** Ask the user. Resolves false on deny, timeout or Stop. Questions are shown one at a time. */
  async confirm(kind: ComputerConfirm['kind'], summary: string, detail = ''): Promise<boolean> {
    if (this.stopped) return false
    if (kind === 'desktop' && Date.now() < this.desktopGrantUntil) {
      this.hooks.log(`✅ Allowed (5-minute permission): ${summary}`)
      return true
    }
    if (this.pending) await new Promise<void>((r) => this.queue.push(r))
    if (this.stopped) return false
    const confirm: ComputerConfirm = { id: randomUUID(), summary, detail, kind, at: new Date().toISOString() }
    const decision = await new Promise<Decision>((resolve) => {
      const timer = setTimeout(() => this.answer(confirm.id, 'deny'), CONFIRM_TIMEOUT_MS)
      this.pending = { confirm, resolve, timer }
      this.touch(`Waiting for you: ${summary}`)
    })
    const ok = decision !== 'deny'
    if (decision === 'allow5') this.desktopGrantUntil = Date.now() + GRANT_MS
    this.hooks.log(`${ok ? '✅ You allowed' : '🚫 You refused'}: ${summary}`)
    return ok
  }

  answer(id: string, d: Decision): boolean {
    if (!this.pending || this.pending.confirm.id !== id) return false
    const p = this.pending
    clearTimeout(p.timer)
    this.pending = null
    p.resolve(d)
    this.queue.shift()?.()
    this.emit()
    return true
  }

  // ---------------- HTTP ----------------

  async start(): Promise<void> {
    this.server = createServer((req, res) => void this.handle(req, res))
    await new Promise<void>((resolve) => this.server!.listen(0, '127.0.0.1', resolve))
    const addr = this.server.address()
    this.port = typeof addr === 'object' && addr ? addr.port : 0
  }

  stop(): void {
    this.server?.close()
  }

  private async body(req: IncomingMessage): Promise<any> {
    let s = ''
    for await (const c of req) {
      s += c
      if (s.length > 1_000_000) break
    }
    return s ? JSON.parse(s) : {}
  }

  private async handle(req: IncomingMessage, res: import('node:http').ServerResponse): Promise<void> {
    const send = (code: number, obj: unknown): void => {
      res.writeHead(code, { 'content-type': 'application/json' })
      res.end(JSON.stringify(obj))
    }
    if (req.headers.authorization !== `Bearer ${this.token}` || req.method !== 'POST') return send(403, { error: 'forbidden' })
    try {
      const b = await this.body(req)
      switch (req.url) {
        case '/state':
          return send(200, { stopped: this.stopped, desktopEnabled: this.hooks.desktopEnabled() })
        case '/log':
          if (this.stopped) return send(200, { stopped: true })
          this.hooks.log(String(b.summary ?? '').slice(0, 400))
          this.touch(String(b.summary ?? '').replace(/^\S+\s/, '').slice(0, 120))
          return send(200, { ok: true })
        case '/confirm':
          return send(200, { approved: await this.confirm(b.kind === 'desktop' ? 'desktop' : 'browser', String(b.summary ?? ''), String(b.detail ?? '')) })
        case '/screenshot': {
          if (this.stopped) return send(200, { stopped: true })
          if (!this.hooks.desktopEnabled()) return send(200, { error: 'Screen control is switched off. Ask the user to turn on “Screen and mouse control” on the Features page (or Settings → Computer control), then try again.' })
          this.hooks.log('📸 Looked at your screen')
          this.touch('Looking at the screen')
          const shot = await this.hooks.screenshot()
          this.scale = shot.scale
          return send(200, { data: shot.data, width: shot.width, height: shot.height })
        }
        case '/desktop': {
          if (this.stopped) return send(200, { stopped: true })
          if (!this.hooks.desktopEnabled()) return send(200, { error: 'Mouse and keyboard control is switched off. Ask the user to turn on “Screen and mouse control” on the Features page (or Settings → Computer control), then try again.' })
          const r = b as DesktopRequest
          const what =
            r.kind === 'type' ? `Type “${String(r.text ?? '').slice(0, 60)}” on your screen` :
            r.kind === 'key' ? `Press ${r.key} on your screen` :
            r.kind === 'scroll' ? 'Scroll on your screen' :
            `${r.kind.replace('_', '-')} at (${r.x}, ${r.y}) on your screen`
          if (!(await this.confirm('desktop', what, String(b.why ?? '')))) return send(200, { error: 'The user did not allow this.' })
          if (this.stopped) return send(200, { stopped: true })
          this.touch(what)
          const real: DesktopRequest = {
            ...r,
            x: r.x === undefined ? undefined : Math.round(r.x * this.scale),
            y: r.y === undefined ? undefined : Math.round(r.y * this.scale)
          }
          return send(200, { result: await this.hooks.desktopInput(real) })
        }
        default:
          return send(404, { error: 'not found' })
      }
    } catch (e) {
      send(500, { error: (e as Error).message })
    }
  }
}
