/**
 * Ziko's computer-control MCP server (stdio). Claude Code starts it via --mcp-config.
 * Run as: electron (ELECTRON_RUN_AS_NODE=1) computer.js <chromeProfileDir>
 * with ONE_BRIDGE_URL and ONE_BRIDGE_TOKEN pointing at One's local bridge.
 */
import { createInterface } from 'node:readline'
import { BrowserController } from '../computer/browser'
import { createComputerTools, type BridgeLike } from '../computer/tools'

const [profileDir] = process.argv.slice(2)
const base = process.env.ONE_BRIDGE_URL
const token = process.env.ONE_BRIDGE_TOKEN
if (!profileDir || !base || !token) {
  process.stderr.write('usage: computer.js <profileDir> (with ONE_BRIDGE_URL and ONE_BRIDGE_TOKEN set)\n')
  process.exit(2)
}

async function post(path: string, body: unknown = {}): Promise<any> {
  const r = await fetch(base + path, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body)
  })
  if (!r.ok) throw new Error(`One did not answer (${r.status})`)
  return r.json()
}

const bridge: BridgeLike = {
  state: () => post('/state'),
  log: async (summary) => {
    await post('/log', { summary })
  },
  confirm: async (kind, summary, detail) => Boolean((await post('/confirm', { kind, summary, detail })).approved),
  screenshot: () => post('/screenshot'),
  desktop: (req) => post('/desktop', req)
}

const browser = new BrowserController({ profileDir, headless: process.env.ONE_CHROME_HEADLESS === '1' })
const { tools, call } = createComputerTools(browser, bridge)

function send(msg: unknown): void {
  process.stdout.write(JSON.stringify(msg) + '\n')
}

async function handle(req: { method: string; params?: any }): Promise<unknown | undefined> {
  switch (req.method) {
    case 'initialize':
      return {
        protocolVersion: req.params?.protocolVersion ?? '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'ziko_computer', version: '0.1.0' }
      }
    case 'ping':
      return {}
    case 'tools/list':
      return { tools }
    case 'tools/call':
      try {
        return { content: await call(req.params?.name, req.params?.arguments ?? {}) }
      } catch (e) {
        return { content: [{ type: 'text', text: `Error: ${(e as Error).message}` }], isError: true }
      }
    default:
      return undefined
  }
}

const rl = createInterface({ input: process.stdin })
rl.on('line', (line) => {
  if (!line.trim()) return
  let req: any
  try {
    req = JSON.parse(line)
  } catch {
    return
  }
  if (req.id === undefined || req.id === null) return
  void handle(req).then((result) =>
    result === undefined
      ? send({ jsonrpc: '2.0', id: req.id, error: { code: -32601, message: 'Method not found' } })
      : send({ jsonrpc: '2.0', id: req.id, result })
  )
})
rl.on('close', () => {
  browser.disconnect()
  process.exit(0)
})
