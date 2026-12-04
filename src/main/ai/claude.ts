import { spawn, execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { ClaudeHealth } from '../../shared/types'

/**
 * Bridge to the Claude Code CLI that is installed and logged in on this laptop.
 * One never stores an API key: every AI call runs `claude -p` with the prompt on stdin,
 * so it uses the user's own Claude subscription.
 */

export interface ClaudeRunOptions {
  prompt: string
  model?: string
  /** Built-in Claude Code tools to enable. [] disables all of them. */
  tools?: string[]
  /** Tools that run without asking (built-in names and mcp__server__tool names). */
  allowedTools?: string[]
  addDirs?: string[]
  mcpConfigPath?: string
  resume?: string | null
  /** Save the session so a later call can --resume it (chats). */
  persist?: boolean
  cwd?: string
  timeoutMs?: number
  onText?: (delta: string) => void
  onToolUse?: (name: string, input: unknown) => void
  signal?: AbortSignal
}

export interface ClaudeRunResult {
  text: string
  sessionId: string | null
  isError: boolean
  costUsd?: number
}

let cachedPath: string | null = null

export function setClaudePath(p: string): void {
  cachedPath = p || process.env.ONE_CLAUDE_PATH || null
}

/** Find the claude executable. Prefers a native claude.exe over the npm .cmd shim. */
export async function resolveClaude(): Promise<string> {
  if (cachedPath) return cachedPath
  if (process.env.ONE_CLAUDE_PATH) return (cachedPath = process.env.ONE_CLAUDE_PATH)
  const candidates: string[] = []
  if (process.platform === 'win32') {
    const home = homedir()
    candidates.push(
      join(home, '.local', 'bin', 'claude.exe'),
      join(process.env.LOCALAPPDATA ?? join(home, 'AppData', 'Local'), 'Programs', 'claude', 'claude.exe'),
      join(process.env.APPDATA ?? join(home, 'AppData', 'Roaming'), 'npm', 'claude.cmd')
    )
    const found = await new Promise<string[]>((resolve) =>
      execFile('where.exe', ['claude'], { windowsHide: true }, (err, out) =>
        resolve(err ? [] : out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean))
      )
    )
    candidates.unshift(...found.filter((f) => f.toLowerCase().endsWith('.exe')))
    candidates.push(...found)
  } else {
    candidates.push(join(homedir(), '.local', 'bin', 'claude'), '/usr/local/bin/claude', '/opt/claude-code/bin/claude')
  }
  for (const c of candidates) if (existsSync(c)) return (cachedPath = c)
  return (cachedPath = 'claude')
}

/** Quote one argument for cmd.exe (only used for the npm .cmd shim). */
function cmdQuote(a: string): string {
  if (/^[\w\-.:\\/=@]+$/.test(a)) return a
  return `"${a.replace(/"/g, '""')}"`
}

function spawnClaude(exe: string, args: string[], cwd?: string) {
  const env: NodeJS.ProcessEnv = { ...process.env, CLAUDE_CODE_ENTRYPOINT: 'one-app' }
  delete env.ELECTRON_RUN_AS_NODE
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(exe)) {
    return spawn([cmdQuote(exe), ...args.map(cmdQuote)].join(' '), { shell: true, cwd, env, windowsHide: true })
  }
  return spawn(exe, args, { cwd, env, windowsHide: true })
}

export async function claudeHealth(): Promise<ClaudeHealth> {
  try {
    const exe = await resolveClaude()
    const out = await new Promise<string>((resolve, reject) => {
      const p = spawnClaude(exe, ['--version'])
      let s = ''
      p.stdout.on('data', (d) => (s += d))
      p.on('error', reject)
      p.on('close', (code) => (code === 0 ? resolve(s.trim()) : reject(new Error(`exit ${code}`))))
      setTimeout(() => {
        p.kill()
        reject(new Error('timeout'))
      }, 15000)
    })
    return { ok: true, version: out, path: exe }
  } catch (e) {
    return {
      ok: false,
      error:
        'Claude Code was not found. Install it from https://claude.com/claude-code and run "claude" once to log in. ' +
        String((e as Error).message ?? e)
    }
  }
}

export function buildArgs(o: ClaudeRunOptions): string[] {
  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages']
  if (o.model) args.push('--model', o.model)
  args.push('--tools', o.tools && o.tools.length ? o.tools.join(',') : '')
  if (o.allowedTools?.length) args.push('--allowedTools', o.allowedTools.join(','))
  args.push('--permission-mode', 'dontAsk')
  for (const d of o.addDirs ?? []) args.push('--add-dir', d)
  if (o.mcpConfigPath) args.push('--mcp-config', o.mcpConfigPath, '--strict-mcp-config')
  if (o.resume) args.push('--resume', o.resume)
  else if (!o.persist) args.push('--no-session-persistence')
  return args
}

/** Parse one line of Claude Code stream-json output. Exported for tests. */
export function parseStreamLine(
  line: string,
  state: { text: string; sessionId: string | null; result: ClaudeRunResult | null; sawDelta: boolean },
  o: Pick<ClaudeRunOptions, 'onText' | 'onToolUse'>
): void {
  let ev: Record<string, any>
  try {
    ev = JSON.parse(line)
  } catch {
    return
  }
  if (ev.session_id) state.sessionId = ev.session_id
  if (ev.type === 'stream_event') {
    const e = ev.event
    if (e?.type === 'content_block_delta' && e.delta?.type === 'text_delta') {
      state.sawDelta = true
      state.text += e.delta.text
      o.onText?.(e.delta.text)
    }
  } else if (ev.type === 'assistant' && Array.isArray(ev.message?.content)) {
    for (const c of ev.message.content) {
      if (c.type === 'tool_use') o.onToolUse?.(c.name, c.input)
      if (c.type === 'text' && !state.sawDelta) {
        state.text += c.text
        o.onText?.(c.text)
      }
    }
    // A new assistant turn after tool use: separate paragraphs.
    state.sawDelta = false
    if (state.text && !state.text.endsWith('\n')) state.text += '\n'
  } else if (ev.type === 'result') {
    state.result = {
      text: typeof ev.result === 'string' ? ev.result : state.text,
      sessionId: ev.session_id ?? state.sessionId,
      isError: Boolean(ev.is_error),
      costUsd: ev.total_cost_usd
    }
  }
}

export async function runClaude(o: ClaudeRunOptions): Promise<ClaudeRunResult> {
  const exe = await resolveClaude()
  const args = buildArgs(o)
  return new Promise((resolve, reject) => {
    const p = spawnClaude(exe, args, o.cwd)
    const state = { text: '', sessionId: null as string | null, result: null as ClaudeRunResult | null, sawDelta: false }
    let buf = ''
    let err = ''
    const timer = setTimeout(() => {
      p.kill()
      reject(new Error('Claude took too long to answer'))
    }, o.timeoutMs ?? 300000)
    o.signal?.addEventListener('abort', () => {
      p.kill()
      clearTimeout(timer)
      reject(new Error('stopped'))
    })
    p.stdout.setEncoding('utf8')
    p.stdout.on('data', (chunk: string) => {
      buf += chunk
      let i: number
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim()
        buf = buf.slice(i + 1)
        if (line) parseStreamLine(line, state, o)
      }
    })
    p.stderr.on('data', (d) => (err += d))
    p.on('error', (e) => {
      clearTimeout(timer)
      reject(new Error(`Could not start Claude Code (${e.message}). Is it installed?`))
    })
    p.on('close', (code) => {
      clearTimeout(timer)
      if (buf.trim()) parseStreamLine(buf.trim(), state, o)
      if (state.result) {
        if (state.result.isError) reject(new Error(state.result.text || 'Claude returned an error'))
        else resolve(state.result)
      } else if (code === 0) resolve({ text: state.text, sessionId: state.sessionId, isError: false })
      else
        reject(
          new Error(
            /log ?in|auth|credential/i.test(err)
              ? 'Claude Code is not logged in. Open a terminal and run "claude" to log in.'
              : err.trim() || `Claude Code exited with code ${code}`
          )
        )
    })
    p.stdin.end(o.prompt, 'utf8')
  })
}

/** Pull the first JSON object out of a model reply (handles ```json fences and chatter). */
export function extractJson<T = unknown>(text: string): T | null {
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/)
  const src = fence ? fence[1] : text
  const start = src.indexOf('{')
  if (start < 0) return null
  let depth = 0
  let inStr = false
  for (let i = start; i < src.length; i++) {
    const ch = src[i]
    if (inStr) {
      if (ch === '\\') i++
      else if (ch === '"') inStr = false
    } else if (ch === '"') inStr = true
    else if (ch === '{') depth++
    else if (ch === '}' && --depth === 0) {
      try {
        return JSON.parse(src.slice(start, i + 1)) as T
      } catch {
        return null
      }
    }
  }
  return null
}
