import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

/**
 * A tiny Chrome DevTools Protocol client (no dependencies) and a Chrome launcher.
 * Ziko drives its own Chrome window with its own profile ("Ziko's Chrome") so the user's everyday
 * Chrome is never touched; the user signs in to Google etc. once in that window and it stays signed in.
 */

export const DEFAULT_PORT = 9333

export function findChrome(): string | null {
  if (process.env.ONE_CHROME_PATH && existsSync(process.env.ONE_CHROME_PATH)) return process.env.ONE_CHROME_PATH
  const pf = process.env.PROGRAMFILES ?? 'C:\\Program Files'
  const pf86 = process.env['PROGRAMFILES(X86)'] ?? 'C:\\Program Files (x86)'
  const local = process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local')
  const candidates =
    process.platform === 'win32'
      ? [
          join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
          join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
          join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'),
          join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
          join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe')
        ]
      : process.platform === 'darwin'
        ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
        : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/opt/pw-browsers/chromium']
  return candidates.find((c) => existsSync(c)) ?? null
}

export interface LaunchOptions {
  profileDir: string
  port?: number
  url?: string
  headless?: boolean
}

async function version(port: number): Promise<{ webSocketDebuggerUrl: string } | null> {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1500) })
    return r.ok ? ((await r.json()) as { webSocketDebuggerUrl: string }) : null
  } catch {
    return null
  }
}

let launched: ChildProcess | null = null

/** Start Ziko's Chrome (or reuse it when it is already running). Returns the browser websocket URL. */
export async function ensureChrome(o: LaunchOptions): Promise<string> {
  const port = o.port ?? DEFAULT_PORT
  const running = await version(port)
  if (running) return running.webSocketDebuggerUrl
  const exe = findChrome()
  if (!exe) throw new Error('Chrome was not found. Install Google Chrome (or set ONE_CHROME_PATH).')
  mkdirSync(o.profileDir, { recursive: true })
  const args = [
    `--remote-debugging-port=${port}`,
    '--remote-debugging-address=127.0.0.1',
    `--user-data-dir=${o.profileDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-features=Translate',
    '--window-size=1280,900'
  ]
  if (o.headless) args.push('--headless=new')
  if (process.getuid?.() === 0) args.push('--no-sandbox')
  args.push(o.url ?? 'about:blank')
  launched = spawn(exe, args, { stdio: 'ignore', detached: false, windowsHide: false })
  launched.on('error', () => (launched = null))
  launched.on('exit', () => (launched = null))
  for (let i = 0; i < 60; i++) {
    const v = await version(port)
    if (v) return v.webSocketDebuggerUrl
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error('Chrome started but did not answer. Close any Ziko Chrome window and try again.')
}

export function closeLaunchedChrome(): void {
  launched?.kill()
  launched = null
}

type Pending = { resolve: (v: any) => void; reject: (e: Error) => void }

/** Minimal CDP connection over the browser websocket, using flat target sessions. */
export class Cdp {
  private ws!: WebSocket
  private nextId = 1
  private pending = new Map<number, Pending>()

  static async connect(wsUrl: string): Promise<Cdp> {
    const c = new Cdp()
    c.ws = new WebSocket(wsUrl)
    await new Promise<void>((resolve, reject) => {
      c.ws.addEventListener('open', () => resolve(), { once: true })
      c.ws.addEventListener('error', () => reject(new Error('Could not connect to Chrome')), { once: true })
    })
    c.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data))
      if (msg.id && c.pending.has(msg.id)) {
        const p = c.pending.get(msg.id)!
        c.pending.delete(msg.id)
        if (msg.error) p.reject(new Error(`${msg.error.message}`))
        else p.resolve(msg.result)
      }
    })
    c.ws.addEventListener('close', () => {
      for (const p of c.pending.values()) p.reject(new Error('Chrome closed'))
      c.pending.clear()
    })
    return c
  }

  get open(): boolean {
    return this.ws?.readyState === WebSocket.OPEN
  }

  send<T = any>(method: string, params: Record<string, unknown> = {}, sessionId?: string, timeoutMs = 30000): Promise<T> {
    const id = this.nextId++
    return new Promise<T>((resolve, reject) => {
      const t = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`Chrome did not answer ${method}`))
      }, timeoutMs)
      this.pending.set(id, {
        resolve: (v) => (clearTimeout(t), resolve(v)),
        reject: (e) => (clearTimeout(t), reject(e))
      })
      this.ws.send(JSON.stringify({ id, method, params, sessionId }))
    })
  }

  close(): void {
    try {
      this.ws.close()
    } catch {
      /* already closed */
    }
  }
}
