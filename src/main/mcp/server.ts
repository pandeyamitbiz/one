/**
 * One's MCP server (stdio). Claude Code starts it via --mcp-config so Ziko can
 * read and change One's data. Run as: electron (ELECTRON_RUN_AS_NODE=1) mcp.js <dbPath> <trashDir>
 */
import { createInterface } from 'node:readline'
import { OneDb } from '../db/database'
import { TOOLS, callTool } from './tools'

const [dbPath, trashDir] = process.argv.slice(2)
if (!dbPath || !trashDir) {
  process.stderr.write('usage: mcp.js <dbPath> <trashDir>\n')
  process.exit(2)
}

const db = new OneDb(dbPath)

function send(msg: unknown): void {
  process.stdout.write(JSON.stringify(msg) + '\n')
}

export function handle(req: { id?: number | string; method: string; params?: any }): unknown | undefined {
  switch (req.method) {
    case 'initialize':
      return {
        protocolVersion: req.params?.protocolVersion ?? '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'one', version: '0.1.0' }
      }
    case 'ping':
      return {}
    case 'tools/list':
      return { tools: TOOLS }
    case 'tools/call': {
      try {
        const out = callTool({ db, trashDir }, req.params?.name, req.params?.arguments ?? {})
        return { content: [{ type: 'text', text: JSON.stringify(out, null, 1) }] }
      } catch (e) {
        return { content: [{ type: 'text', text: `Error: ${(e as Error).message}` }], isError: true }
      }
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
  if (req.id === undefined || req.id === null) return // notification
  const result = handle(req)
  if (result === undefined) send({ jsonrpc: '2.0', id: req.id, error: { code: -32601, message: 'Method not found' } })
  else send({ jsonrpc: '2.0', id: req.id, result })
})
rl.on('close', () => {
  db.close()
  process.exit(0)
})
