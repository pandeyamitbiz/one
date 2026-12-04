/**
 * One for phone and tablet: a small web server that runs in Termux (inside Ubuntu via proot-distro) and
 * serves a mobile-friendly One to the browser on the same device. Ziko's chat runs through the Claude Code
 * that is installed and logged in there. Data is kept in a local database and synced through a shared folder.
 *
 *   node mobile/server.mjs [--port 8787] [--data ~/.one] [--sync ~/storage/shared/One] [--lan]
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from 'node:fs'
import { homedir, hostname, networkInterfaces } from 'node:os'
import { dirname, extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { OneDb } from '../main/db/database'
import { Assistant } from '../main/assistant'
import { claudeHealth, setClaudePath } from '../main/ai/claude'
import { makeSnapshot, mergeSnapshot, syncFolder, deviceId } from '../main/sync'
import type { ItemQuery, NewItem, Settings } from '../shared/types'

const here = dirname(fileURLToPath(import.meta.url))

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : (process.env[`ONE_${name.toUpperCase()}`] ?? fallback)
}
const flag = (name: string): boolean => process.argv.includes(`--${name}`)

const PORT = Number(arg('port', '8787'))
const DATA = resolve(arg('data', join(homedir(), '.one')))
const LAN = flag('lan')
const PUBLIC_DIR = resolve(arg('public', join(here, 'public')))
mkdirSync(join(DATA, 'files'), { recursive: true })
mkdirSync(join(DATA, 'trash'), { recursive: true })

const db = new OneDb(join(DATA, 'one.db'))

const DEFAULTS: Settings = {
  claudePath: '',
  approvedFolders: [homedir()],
  hotkey: '',
  wakeWordEnabled: false,
  wakeWord: 'ziko',
  voiceName: '',
  voiceGender: 'female',
  naturalVoice: false,
  language: 'auto',
  backupFolder: '',
  syncFolder: process.env.ONE_SYNC || '',
  startWithWindows: false,
  sortModel: 'haiku',
  chatModel: 'sonnet',
  userName: '',
  voiceModel: 'haiku',
  computerEnabled: false,
  desktopInputEnabled: false,
  voiceRepliesEnabled: false,
  cameraEnabled: false,
  remindersEnabled: true,
  notificationsEnabled: false,
  schedulesEnabled: true,
  backupEnabled: false,
  moodTrackingEnabled: true,
  proactiveSpeechEnabled: false,
  headsUpEnabled: false,
  overdueNudgesEnabled: false,
  quietHoursEnabled: true,
  quietStart: '22:00',
  quietEnd: '07:00',
  dndUntil: null,
  theme: 'dark'
}
type MobileSettings = Settings
const getSettings = (): MobileSettings => ({
  ...DEFAULTS,
  ...db.getSetting<Partial<MobileSettings>>('settings', {})
})
function saveSettings(patch: Partial<MobileSettings>): MobileSettings {
  const next = { ...getSettings(), ...patch }
  db.setSetting('settings', next)
  db.setSetting('approvedFolders', next.approvedFolders) // read by the MCP tools
  if (patch.claudePath !== undefined) setClaudePath(next.claudePath)
  return next
}
if (process.argv.includes('--sync')) saveSettings({ syncFolder: resolve(arg('sync', '')) })
setClaudePath(getSettings().claudePath)

const assistant = new Assistant(
  db,
  {
    dataDir: DATA,
    attachmentsDir: join(DATA, 'files'),
    trashDir: join(DATA, 'trash'),
    dbPath: join(DATA, 'one.db'),
    mcpScript: resolve(arg('mcp', join(here, 'mcp.mjs'))),
    nodeExe: process.execPath,
    computerScript: '',
    chromeProfileDir: '',
    bridge: () => ({ url: '', token: '' }),
    deviceName: 'Android phone or tablet (Termux), small screen, keep answers short'
  },
  getSettings,
  { onChanged: () => undefined, onZiko: () => undefined }
)
assistant.ensureDirs()

// ---------- access key ----------
// The server only listens on this device, but any app on the phone could still reach it,
// so every request needs the secret key (kept in a cookie after the first visit).
const keyFile = join(DATA, 'access-key')
let KEY = existsSync(keyFile) ? readFileSync(keyFile, 'utf8').trim() : ''
if (!KEY) {
  KEY = randomBytes(18).toString('base64url')
  writeFileSync(keyFile, KEY)
  try {
    chmodSync(keyFile, 0o600)
  } catch {
    /* some phone file systems ignore permissions */
  }
}
const same = (a: string, b: string): boolean => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))
const cookieKey = (req: IncomingMessage): string => /(?:^|;\s*)one_key=([^;]+)/.exec(req.headers.cookie ?? '')?.[1] ?? ''

// ---------- sync ----------
let lastSync: { at: string; ok: boolean; message: string } | null = null
function runSync(): { at: string; ok: boolean; message: string } {
  const folder = getSettings().syncFolder
  if (!folder) return (lastSync = { at: new Date().toISOString(), ok: false, message: 'No sync folder chosen yet.' })
  try {
    const r = syncFolder(db, folder)
    const bits = [`${r.devices} other device${r.devices === 1 ? '' : 's'}`, `${r.added} new`, `${r.updated} updated`]
    return (lastSync = { at: new Date().toISOString(), ok: !r.errors.length, message: bits.join(', ') + (r.errors.length ? `. Problems: ${r.errors.join('; ')}` : '') })
  } catch (e) {
    return (lastSync = { at: new Date().toISOString(), ok: false, message: (e as Error).message })
  }
}
setInterval(() => {
  if (getSettings().syncFolder) runSync()
}, 60000).unref()

// ---------- http helpers ----------
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png'
}

function send(res: ServerResponse, status: number, body: unknown): void {
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  res.writeHead(status, { 'content-type': typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json', 'cache-control': 'no-store' })
  res.end(text)
}

function readBody(req: IncomingMessage, limit = 60 * 1024 * 1024): Promise<any> {
  return new Promise((ok, fail) => {
    let size = 0
    const parts: Buffer[] = []
    req.on('data', (c: Buffer) => {
      size += c.length
      if (size > limit) {
        fail(new Error('Too big'))
        req.destroy()
      } else parts.push(c)
    })
    req.on('end', () => {
      try {
        ok(parts.length ? JSON.parse(Buffer.concat(parts).toString('utf8')) : {})
      } catch {
        fail(new Error('Bad JSON'))
      }
    })
    req.on('error', fail)
  })
}

const chatAborts = new Map<string, AbortController>()

async function api(req: IncomingMessage, res: ServerResponse, path: string, url: URL): Promise<void> {
  const m = req.method ?? 'GET'
  const seg = path.split('/').filter(Boolean).slice(1) // after "api"
  const body = m === 'GET' ? {} : await readBody(req)

  if (seg[0] === 'items') {
    if (!seg[1] && m === 'GET') {
      const q: ItemQuery = { limit: Math.min(Number(url.searchParams.get('limit')) || 500, 2000) }
      const t = url.searchParams.get('type')
      const st = url.searchParams.get('status')
      const ss = url.searchParams.get('sortState')
      if (t) q.type = t as ItemQuery['type']
      if (st) q.status = st as ItemQuery['status']
      if (ss !== null && ss !== '') q.sortState = Number(ss) as ItemQuery['sortState']
      if (url.searchParams.get('search')) q.search = url.searchParams.get('search')!
      if (url.searchParams.get('trash')) q.onlyDeleted = true
      return send(res, 200, db.listItems(q))
    }
    if (!seg[1] && m === 'POST') {
      return send(res, 200, db.createItem({ ...(body as NewItem), sortState: (body as NewItem).sortState ?? 2 }))
    }
    if (seg[1] === 'capture' && m === 'POST') {
      const text = String(body.text ?? '').trim()
      if (!text) return send(res, 400, { error: 'Nothing to capture' })
      const it = db.createItem({ type: 'note', rawDump: text, title: text.slice(0, 80), sortState: 0 })
      assistant.sortItem(it.id).catch(() => undefined) // sorted in the background; stays an unsorted note if Claude is unavailable
      return send(res, 200, it)
    }
    if (seg[1] && seg[2] === 'restore' && m === 'POST') {
      db.restoreItem(seg[1])
      return send(res, 200, db.getItem(seg[1]))
    }
    if (seg[1] && seg[2] === 'resort' && m === 'POST') return send(res, 200, await assistant.sortItem(seg[1]))
    if (seg[1] && m === 'PATCH') return send(res, 200, db.updateItem(seg[1], body as NewItem))
    if (seg[1] && m === 'DELETE') {
      db.deleteItem(seg[1])
      return send(res, 200, { ok: true })
    }
  }
  if (seg[0] === 'moods') {
    if (m === 'GET') return send(res, 200, db.listMoods(url.searchParams.get('since') ?? undefined))
    if (m === 'POST')
      return send(res, 200, db.addMood({ mood: body.mood ?? null, energy: body.energy ?? null, stress: body.stress ?? null, sleepHours: body.sleepHours ?? null, note: String(body.note ?? ''), source: 'checkin' }))
  }
  if (seg[0] === 'chats') {
    if (!seg[1] && m === 'GET') return send(res, 200, db.listChatSessions())
    if (!seg[1] && m === 'POST') return send(res, 200, db.createChatSession(String(body.title ?? 'New chat')))
    if (seg[1] && seg[2] === 'messages' && m === 'GET') return send(res, 200, db.listChatMessages(seg[1]))
    if (seg[1] && seg[2] === 'stop' && m === 'POST') {
      chatAborts.get(seg[1])?.abort()
      return send(res, 200, { ok: true })
    }
    if (seg[1] && m === 'DELETE') {
      db.deleteChatSession(seg[1])
      return send(res, 200, { ok: true })
    }
    if (seg[1] && seg[2] === 'send' && m === 'POST') {
      // Streamed as one JSON object per line: {delta}, then {done} or {error}.
      res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store', 'x-accel-buffering': 'no' })
      const ac = new AbortController()
      chatAborts.set(seg[1], ac)
      res.on('close', () => {
        if (!res.writableEnded) ac.abort()
      })
      try {
        const answer = await assistant.chat(seg[1], String(body.text ?? ''), (d) => res.write(JSON.stringify({ delta: d }) + '\n'), ac.signal)
        res.write(JSON.stringify({ done: answer }) + '\n')
      } catch (e) {
        res.write(JSON.stringify({ error: (e as Error).message }) + '\n')
      } finally {
        chatAborts.delete(seg[1])
        res.end()
      }
      return
    }
  }
  if (seg[0] === 'info' && m === 'GET') {
    const s = getSettings()
    return send(res, 200, {
      device: hostname(),
      deviceId: deviceId(db),
      userName: s.userName,
      syncFolder: s.syncFolder,
      lastSync,
      claude: await claudeHealth(),
      lan: LAN ? lanAddresses() : []
    })
  }
  if (seg[0] === 'settings' && m === 'POST') {
    const patch: Partial<MobileSettings> = {}
    if (typeof body.userName === 'string') patch.userName = body.userName.slice(0, 60)
    if (typeof body.syncFolder === 'string') patch.syncFolder = body.syncFolder.trim() ? resolve(body.syncFolder.trim()) : ''
    if (typeof body.claudePath === 'string') patch.claudePath = body.claudePath.trim()
    saveSettings(patch)
    return send(res, 200, { ok: true })
  }
  if (seg[0] === 'sync' && m === 'POST') return send(res, 200, runSync())
  if (seg[0] === 'export' && m === 'GET') {
    res.writeHead(200, {
      'content-type': 'application/json',
      'content-disposition': `attachment; filename="one-sync-${deviceId(db)}.json"`
    })
    return void res.end(JSON.stringify(makeSnapshot(db, deviceId(db))))
  }
  if (seg[0] === 'import' && m === 'POST') return send(res, 200, mergeSnapshot(db, body))
  send(res, 404, { error: 'Not found' })
}

function lanAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((n) => n && n.family === 'IPv4' && !n.internal)
    .map((n) => n!.address)
}

function serveStatic(res: ServerResponse, path: string): void {
  const rel = path === '/' ? '/index.html' : path
  const file = resolve(PUBLIC_DIR, '.' + rel)
  if (!file.startsWith(PUBLIC_DIR + sep) || !existsSync(file)) return void send(res, 404, 'Not found')
  res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' })
  res.end(readFileSync(file))
}

const hostOk = (host: string | undefined): boolean => {
  const h = (host ?? '').replace(/:\d+$/, '').toLowerCase()
  // Only accept names we serve on, so a web page cannot reach the server through a rebinding trick.
  if (h === 'localhost' || h === '127.0.0.1' || h === '[::1]') return true
  return LAN && /^\d{1,3}(\.\d{1,3}){3}$/.test(h)
}

const server = createServer((req, res) => {
  void (async () => {
    try {
      if (!hostOk(req.headers.host)) return send(res, 403, 'Wrong address')
      const url = new URL(req.url ?? '/', 'http://x')
      const given = url.searchParams.get('key')
      if (given !== null && same(given, KEY)) {
        // First visit from the link printed in the terminal: remember the key and clean the address bar.
        res.writeHead(302, {
          'set-cookie': `one_key=${KEY}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000`,
          location: url.pathname
        })
        return void res.end()
      }
      if (!same(cookieKey(req), KEY)) {
        res.writeHead(401, { 'content-type': 'text/html; charset=utf-8' })
        return void res.end(
          '<meta name=viewport content="width=device-width"><body style="font:18px system-ui;padding:24px"><h2>One</h2><p>Open the full link that the terminal printed when you started One (it ends with <code>?key=…</code>).</p>'
        )
      }
      if (url.pathname.startsWith('/api/')) {
        // Browsers send Origin on cross-site posts; refuse anything not from our own page.
        const origin = req.headers.origin
        if (origin && new URL(origin).host !== req.headers.host) return send(res, 403, { error: 'Wrong origin' })
        return await api(req, res, url.pathname, url)
      }
      serveStatic(res, decodeURIComponent(url.pathname))
    } catch (e) {
      if (!res.headersSent) send(res, 500, { error: (e as Error).message })
      else res.end()
    }
  })()
})

server.listen(PORT, LAN ? '0.0.0.0' : '127.0.0.1', () => {
  const base = `http://localhost:${PORT}/?key=${KEY}`
  console.log('\n  One is running. Open this link in your phone browser (Chrome):\n')
  console.log(`    ${base}\n`)
  if (LAN) for (const a of lanAddresses()) console.log(`    From another device on your Wi-Fi: http://${a}:${PORT}/?key=${KEY}`)
  console.log('  Then use the browser menu → "Add to Home screen" / "Install app".')
  console.log('  Keep this terminal open (or run it with: nohup node mobile/server.mjs &). Stop with Ctrl+C.\n')
  if (getSettings().syncFolder) runSync()
})
server.on('error', (e: NodeJS.ErrnoException) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. One may already be running; try --port ${PORT + 1}.` : e.message)
  process.exit(1)
})
process.on('SIGINT', () => process.exit(0))
