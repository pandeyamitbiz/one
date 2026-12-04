import {
  app,
  BrowserWindow,
  Tray,
  Menu,
  globalShortcut,
  ipcMain,
  nativeImage,
  Notification,
  dialog,
  shell,
  session,
  screen,
  desktopCapturer,
  protocol,
  net,
  powerMonitor
} from 'electron'
import { synthesize } from './tts'
import { pathToFileURL } from 'node:url'
import { join, basename, extname } from 'node:path'
import { homedir, userInfo } from 'node:os'
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync, cpSync, rmSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { OneDb } from './db/database'
import { Assistant } from './assistant'
import { claudeHealth, setClaudePath } from './ai/claude'
import { syncFolder } from './sync'
import { isBackupDue, isScheduleDue } from './scheduler'
import { digestText, isDnd, isQuiet, nextMorning, overdue, pruneFired, spokenSummary, upcoming } from './wake'
import type { ItemQuery, NewItem, Settings } from '../shared/types'
import { FEATURES, FEATURE_GROUPS, type FeatureKey } from '../shared/features'
import { moveAcross } from './mcp/tools'
import { ComputerBridge } from './computer/bridge'
import { runDesktop } from './computer/desktop'
import { ensureChrome } from './computer/cdp'
import { dirname } from 'node:path'

const isDev = !app.isPackaged && !!process.env.ELECTRON_RENDERER_URL

// Serve the UI from a secure custom scheme so the mic, Cache API (for the local Whisper model) and fetch all work.
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }
])
app.setAppUserModelId('com.ameetpandey.one')
if (process.env.ONE_USER_DATA) app.setPath('userData', process.env.ONE_USER_DATA)

if (!app.requestSingleInstanceLock()) {
  // Another One is already running (it gets focused via 'second-instance'); stop before opening the database.
  app.exit(0)
  process.exit(0)
}

const dataDir = join(app.getPath('userData'), 'data')
const paths = {
  dataDir,
  dbPath: join(dataDir, 'one.db'),
  attachmentsDir: join(dataDir, 'files'),
  trashDir: join(dataDir, 'trash'),
  mcpScript: join(__dirname, 'mcp.js').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1'),
  computerScript: join(__dirname, 'computer.js').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1'),
  chromeProfileDir: join(app.getPath('userData'), 'ziko-chrome'),
  nodeExe: process.execPath,
  bridge: () => ({ url: bridge.url, token: bridge.token })
}
mkdirSync(dataDir, { recursive: true })
const db = new OneDb(paths.dbPath)

function defaultBackupFolder(): string {
  const od = process.env.OneDrive || process.env.OneDriveConsumer
  return od ? join(od, 'One Backups') : ''
}

const DEFAULTS: Settings = {
  claudePath: '',
  approvedFolders: [homedir()],
  hotkey: 'CommandOrControl+Shift+Space',
  wakeWordEnabled: true,
  wakeWord: 'ziko',
  voiceName: '',
  voiceGender: 'female',
  naturalVoice: true,
  language: 'auto',
  backupFolder: defaultBackupFolder(),
  syncFolder: '',
  startWithWindows: true,
  sortModel: 'haiku',
  chatModel: 'sonnet',
  voiceModel: 'haiku',
  userName: userInfo().username,
  computerEnabled: true,
  desktopInputEnabled: false,
  voiceRepliesEnabled: true,
  cameraEnabled: true,
  remindersEnabled: true,
  notificationsEnabled: true,
  schedulesEnabled: true,
  backupEnabled: true,
  moodTrackingEnabled: true,
  proactiveSpeechEnabled: true,
  headsUpEnabled: true,
  overdueNudgesEnabled: true,
  quietHoursEnabled: true,
  quietStart: '22:00',
  quietEnd: '07:00',
  dndUntil: null,
  theme: 'dark'
}

function getSettings(): Settings {
  return { ...DEFAULTS, ...db.getSetting<Partial<Settings>>('settings', {}) }
}

function saveSettings(patch: Partial<Settings>): Settings {
  const next = { ...getSettings(), ...patch }
  db.setSetting('settings', next)
  db.setSetting('approvedFolders', next.approvedFolders) // read by the MCP tools
  applySettings(next)
  tray?.setContextMenu(trayMenu())
  return next
}

let mainWin: BrowserWindow | null = null
let captureWin: BrowserWindow | null = null
let tray: Tray | null = null
let quitting = false
let registeredHotkey = ''

function broadcast(channel: string, ...args: unknown[]): void {
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(channel, ...args)
}

// ---------------- computer control (browser + screen) ----------------

let overlayWin: BrowserWindow | null = null
let overlayHideTimer: NodeJS.Timeout | null = null

const bridge = new ComputerBridge({
  log: (summary) => {
    db.logActivity('computer', 'computer', '', summary, null)
    broadcast('data:changed')
  },
  onState: (st) => {
    broadcast('computer:state', st)
    syncOverlay(st.active || !!st.pending)
  },
  desktopEnabled: () => getSettings().desktopInputEnabled,
  desktopInput: (r) => runDesktop(r),
  screenshot: async () => {
    const d = screen.getPrimaryDisplay()
    const w = Math.round(d.size.width * d.scaleFactor)
    const h = Math.round(d.size.height * d.scaleFactor)
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: w, height: h } })
    const src = sources.find((x) => x.display_id === String(d.id)) ?? sources[0]
    if (!src) throw new Error('No screen found')
    const img = w > 1568 ? src.thumbnail.resize({ width: 1568 }) : src.thumbnail
    const size = img.getSize()
    return { data: img.toPNG().toString('base64'), width: size.width, height: size.height, scale: w / size.width }
  }
})

function createOverlay(): void {
  overlayWin = new BrowserWindow({
    width: 400,
    height: 96,
    show: false,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: true,
    title: 'Ziko is working',
    icon: iconPath('icon.png'),
    webPreferences: { preload: join(__dirname, '../preload/index.js'), sandbox: false }
  })
  overlayWin.setAlwaysOnTop(true, 'screen-saver')
  overlayWin.on('closed', () => (overlayWin = null))
  loadRoute(overlayWin, '/overlay')
}

/** Show the always-on-top Stop / confirmation card while Ziko controls the computer; hide it shortly after. */
function syncOverlay(wanted: boolean): void {
  if (overlayHideTimer) clearTimeout(overlayHideTimer)
  overlayHideTimer = null
  if (wanted) {
    if (!overlayWin) createOverlay()
    const st = bridge.state()
    const { workArea } = screen.getPrimaryDisplay()
    const height = st.pending ? (st.pending.detail ? 330 : 250) : 96
    overlayWin!.setBounds({ x: workArea.x + workArea.width - 420, y: workArea.y + workArea.height - height - 16, width: 400, height })
    if (!overlayWin!.isVisible()) overlayWin!.showInactive()
    if (st.pending) overlayWin!.flashFrame(true)
  } else {
    overlayHideTimer = setTimeout(() => overlayWin?.hide(), 2500)
  }
}

/** The big Stop: cancel every chat run, deny open questions, drop the browser connection. */
function stopComputer(): void {
  bridge.stopAll()
  for (const ac of chatAborts.values()) ac.abort()
  broadcast('ziko:state', 'idle')
  notify('Ziko stopped', 'Ziko has stopped controlling your computer.')
}

const assistant = new Assistant(db, paths, getSettings, {
  onChanged: () => broadcast('data:changed'),
  onZiko: (s) => broadcast('ziko:state', s),
  onChatStart: () => bridge.beginSession(),
  onChatEnd: () => bridge.endSession()
})
assistant.ensureDirs()

function iconPath(name: string): string {
  const packaged = join(process.resourcesPath ?? '', 'resources', name)
  return existsSync(packaged) ? packaged : join(__dirname, '../../resources', name)
}

function loadRoute(win: BrowserWindow, route: string): void {
  if (isDev) win.loadURL(`${process.env.ELECTRON_RENDERER_URL}#${route}`)
  else win.loadURL(`app://one/index.html#${route}`)
}

function createMainWindow(show: boolean): void {
  mainWin = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 860,
    minHeight: 560,
    show: false,
    title: 'One',
    icon: iconPath('icon.png'),
    backgroundColor: '#0f1115',
    autoHideMenuBar: true,
    webPreferences: { preload: join(__dirname, '../preload/index.js'), sandbox: false, backgroundThrottling: false }
  })
  mainWin.once('ready-to-show', () => show && mainWin?.show())
  mainWin.on('close', (e) => {
    if (!quitting) {
      e.preventDefault()
      mainWin?.hide()
    }
  })
  mainWin.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })
  loadRoute(mainWin, '/')
}

function showMain(route?: string): void {
  if (!mainWin) createMainWindow(true)
  if (route) mainWin!.webContents.send('nav', route)
  mainWin!.show()
  mainWin!.focus()
}

function createCaptureWindow(): void {
  captureWin = new BrowserWindow({
    width: 640,
    height: 220,
    show: false,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    transparent: true,
    icon: iconPath('icon.png'),
    webPreferences: { preload: join(__dirname, '../preload/index.js'), sandbox: false }
  })
  captureWin.on('blur', () => captureWin?.hide())
  captureWin.on('close', (e) => {
    if (!quitting) {
      e.preventDefault()
      captureWin?.hide()
    }
  })
  loadRoute(captureWin, '/capture')
}

function toggleCapture(): void {
  if (!captureWin) createCaptureWindow()
  if (captureWin!.isVisible()) return captureWin!.hide()
  const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  captureWin!.setPosition(Math.round(workArea.x + (workArea.width - 640) / 2), Math.round(workArea.y + workArea.height * 0.25))
  captureWin!.show()
  captureWin!.focus()
  captureWin!.webContents.send('capture:focus')
}

function trayMenu(): Electron.Menu {
  const s = getSettings()
  const toggle = (label: string, key: FeatureKey): Electron.MenuItemConstructorOptions => ({
    label,
    type: 'checkbox',
    checked: s[key],
    click: (mi) => {
      saveSettings({ [key]: mi.checked })
      broadcast('settings:changed')
    }
  })
  return Menu.buildFromTemplate([
    { label: 'Open One', click: () => showMain() },
    { label: 'Quick capture', accelerator: 'CommandOrControl+Shift+Space', click: () => toggleCapture() },
    { label: 'Talk to Ziko', click: () => showMain('/ask?voice=1') },
    { label: '⏹ Stop Ziko (Ctrl+Alt+Esc)', click: () => stopComputer() },
    { type: 'separator' },
    {
      label: isDnd(s, new Date()) ? `Do not disturb until ${new Date(s.dndUntil!).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Do not disturb',
      submenu: [
        { label: 'For 1 hour', click: () => setDnd(new Date(Date.now() + 3600000)) },
        { label: 'Until tomorrow morning', click: () => setDnd(nextMorning(s, new Date())) },
        { label: 'Turn off', enabled: isDnd(s, new Date()), click: () => setDnd(null) }
      ]
    },
    {
      label: 'Features',
      submenu: [
        ...FEATURE_GROUPS.flatMap((g, i) => [
          ...(i ? [{ type: 'separator' } as const] : []),
          { label: g, enabled: false } as Electron.MenuItemConstructorOptions,
          ...FEATURES.filter((f) => f.group === g).map((f) => toggle(f.label, f.key))
        ]),
        { type: 'separator' },
        { label: 'All feature settings…', click: () => showMain('/features') }
      ]
    },
    { type: 'separator' },
    {
      label: 'Quit One',
      click: () => {
        quitting = true
        app.quit()
      }
    }
  ])
}

function createTray(): void {
  tray = new Tray(nativeImage.createFromPath(iconPath('tray.png')))
  tray.setToolTip('One — say "Hey Ziko" or press Ctrl+Shift+Space')
  tray.setContextMenu(trayMenu())
  tray.on('click', () => showMain())
}

function applySettings(s: Settings): void {
  setClaudePath(s.claudePath)
  if (registeredHotkey !== s.hotkey) {
    const previous = registeredHotkey
    if (previous) globalShortcut.unregister(previous)
    registeredHotkey = ''
    let ok = false
    try {
      ok = globalShortcut.register(s.hotkey, toggleCapture)
    } catch {
      ok = false
    }
    if (ok) registeredHotkey = s.hotkey
    else if (previous && globalShortcut.register(previous, toggleCapture)) registeredHotkey = previous
  }
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: s.startWithWindows, args: ['--hidden'] })
}

function notify(title: string, body: string, route?: string): void {
  broadcast('notify', { title, body })
  if (!getSettings().notificationsEnabled || !Notification.isSupported()) return
  const n = new Notification({ title, body, icon: iconPath('icon.png') })
  n.on('click', () => showMain(route))
  n.show()
}

// ---------------- waking up by itself: alerts, quiet hours, do not disturb ----------------

interface Alert {
  kind: 'reminder' | 'headsup' | 'overdue' | 'schedule' | 'digest' | 'timer'
  title: string
  body: string
  /** what Ziko says out loud (omit to stay silent) */
  say?: string
  route?: string
}

interface HeldAlert {
  at: string
  title: string
  body: string
}

/** Show a pop-up and have Ziko react and speak, unless it is quiet time. Returns false when it was held. */
function wakeAlert(a: Alert, opts: { hold?: boolean } = {}): boolean {
  const cfg = getSettings()
  if (opts.hold !== false && isQuiet(cfg, new Date()) && a.kind !== 'timer') {
    const held = db.getSetting<HeldAlert[]>('heldAlerts', [])
    held.push({ at: new Date().toISOString(), title: a.title, body: a.body })
    db.setSetting('heldAlerts', held.slice(-50))
    return false
  }
  notify(a.title, a.body, a.route)
  if (mainWin && !mainWin.isVisible() && !mainWin.isFocused()) mainWin.flashFrame(true)
  broadcast('wake:alert', { kind: a.kind, title: a.title, body: a.body, say: cfg.proactiveSpeechEnabled ? a.say : undefined })
  return true
}

/** After quiet hours or DND end, one short digest of what was held. */
function flushHeld(): void {
  const held = db.getSetting<HeldAlert[]>('heldAlerts', [])
  if (!held.length) return
  db.setSetting('heldAlerts', [])
  const titles = held.map((h) => h.title)
  wakeAlert(
    {
      kind: 'digest',
      title: `While you were away (${held.length})`,
      body: digestText(titles),
      say: `Welcome back. While it was quiet: ${digestText(titles)}.`,
      route: '/activity'
    },
    { hold: false }
  )
}

function setDnd(until: Date | null): void {
  saveSettings({ dndUntil: until ? until.toISOString() : null })
  broadcast('settings:changed')
  if (!until) flushHeld()
}

// ---------------- background ticker: reminders, schedules, backups ----------------

const running = new Set<string>()

async function runSchedule(id: string): Promise<string> {
  const s = db.listSchedules().find((x) => x.id === id)
  if (!s) throw new Error('Schedule not found')
  if (running.has(id)) return 'Already running'
  running.add(id)
  db.markScheduleRun(id, 'Running…')
  broadcast('ziko:state', 'working')
  try {
    const out = await assistant.runJob(s.prompt)
    db.markScheduleRun(id, out)
    wakeAlert({ kind: 'schedule', title: `Ziko · ${s.name}`, body: out.slice(0, 240), say: spokenSummary(`${s.name}. ${out}`), route: '/schedules' })
    broadcast('ziko:state', 'done')
    return out
  } catch (e) {
    const msg = `Failed: ${(e as Error).message}`
    db.markScheduleRun(id, msg)
    wakeAlert({ kind: 'schedule', title: `Ziko · ${s.name}`, body: msg, route: '/schedules' })
    broadcast('ziko:state', 'error')
    return msg
  } finally {
    running.delete(id)
    broadcast('data:changed')
  }
}

function backupNow(): string | null {
  const s = getSettings()
  if (!s.backupFolder) return null
  mkdirSync(s.backupFolder, { recursive: true })
  const d = new Date()
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const file = join(s.backupFolder, `one-${stamp}.db`)
  const tmp = file + '.tmp'
  if (existsSync(tmp)) rmSync(tmp)
  db.backupTo(tmp)
  renameSync(tmp, file)
  db.setSetting('lastBackupAt', new Date().toISOString())
  return file
}

let lastSync = 0
function syncNow(): string {
  const folder = getSettings().syncFolder
  if (!folder) throw new Error('Choose a sync folder in Settings first.')
  const r = syncFolder(db, folder)
  if (r.added || r.updated) broadcast('data:changed')
  if (r.errors.length) throw new Error(r.errors.join('; '))
  return `${r.devices} other device${r.devices === 1 ? '' : 's'}: ${r.added} new, ${r.updated} updated`
}

let lastSortRetry = 0
async function tick(): Promise<void> {
  const now = new Date()
  const cfg = getSettings()
  // Back from quiet hours or DND (also covers an expired "until" time): deliver the digest.
  if (cfg.dndUntil && !isDnd(cfg, now)) saveSettings({ dndUntil: null })
  const quiet = isQuiet(cfg, now)
  if (!quiet) flushHeld()
  // Reminders stay unmarked while quiet, so they fire right after. Many at once (e.g. after sleep) become one alert.
  const due = cfg.remindersEnabled && !quiet ? db.dueReminders(now.toISOString()) : []
  for (const it of due) db.markReminded(it.id)
  if (due.length === 1) {
    const it = due[0]
    wakeAlert({
      kind: 'reminder',
      title: `⏰ ${it.title}`,
      body: it.dueAt ? `Due ${new Date(it.dueAt).toLocaleString()}` : 'Reminder from Ziko',
      say: `Reminder: ${it.title}.`,
      route: '/tasks'
    })
    broadcast('ziko:state', 'reminder')
  } else if (due.length > 1) {
    const titles = due.map((d) => d.title)
    wakeAlert({ kind: 'reminder', title: `⏰ ${due.length} reminders`, body: digestText(titles), say: `You have ${due.length} reminders: ${digestText(titles)}.`, route: '/tasks' })
    broadcast('ziko:state', 'reminder')
  }
  if (!quiet && (cfg.headsUpEnabled || cfg.overdueNudgesEnabled)) {
    const open = db.listItems({ status: 'open', dueBefore: new Date(now.getTime() + 20 * 60000).toISOString(), limit: 200 })
    let fired = pruneFired(db.getSetting<Record<string, string>>('wakeFired', {}), now)
    const once = (kind: string, it: { id: string; dueAt: string | null }): boolean => {
      const key = `${kind}:${it.id}:${it.dueAt}`
      if (fired[key]) return false
      fired[key] = now.toISOString()
      return true
    }
    if (cfg.headsUpEnabled) {
      for (const it of upcoming(open, now, 15)) {
        if (!once('up', it)) continue
        const mins = Math.max(1, Math.round((new Date(it.dueAt!).getTime() - now.getTime()) / 60000))
        wakeAlert({ kind: 'headsup', title: `Coming up: ${it.title}`, body: `In about ${mins} min`, say: `Heads up. ${it.title} in about ${mins} minutes.`, route: '/tasks' })
      }
    }
    if (cfg.overdueNudgesEnabled) {
      const late = overdue(open, now).filter((it) => once('od', it))
      if (late.length === 1) wakeAlert({ kind: 'overdue', title: `Overdue: ${late[0].title}`, body: 'This slipped past its due time.', say: `${late[0].title} is overdue.`, route: '/tasks' })
      else if (late.length > 1) wakeAlert({ kind: 'overdue', title: `${late.length} things are overdue`, body: digestText(late.map((l) => l.title)), say: `${late.length} things are overdue: ${digestText(late.map((l) => l.title))}.`, route: '/tasks' })
    }
    db.setSetting('wakeFired', fired)
  }
  if (cfg.schedulesEnabled) for (const s of db.listSchedules()) if (isScheduleDue(s, now)) void runSchedule(s.id)
  if (cfg.backupEnabled && isBackupDue(db.getSetting<string | null>('lastBackupAt', null), now)) {
    try {
      backupNow()
      db.purgeTrash(30)
    } catch {
      /* backup folder unavailable; try next tick */
    }
  }
  if (getSettings().syncFolder && Date.now() - lastSync > 60000) {
    lastSync = Date.now()
    try {
      syncNow()
    } catch {
      /* folder unavailable or a file still uploading; try next minute */
    }
  }
  if (Date.now() - lastSortRetry > 5 * 60000) {
    lastSortRetry = Date.now()
    void assistant.sortPending()
  }
}

// ---------------- IPC ----------------

function addFiles(filePaths: string[], itemId: string | null) {
  return filePaths.map((p) => {
    const id = randomUUID()
    const dest = join(paths.attachmentsDir, `${id.slice(0, 8)}-${basename(p)}`)
    if (statSync(p).isDirectory()) cpSync(p, dest, { recursive: true })
    else copyFileSync(p, dest)
    return db.addAttachment({ itemId, name: basename(p), path: dest, mime: extname(p).slice(1).toLowerCase(), size: statSync(p).size })
  })
}

const chatAborts = new Map<string, AbortController>()

function registerIpc(): void {
  const MUTATING = new Set(['schedules:save', 'schedules:delete', 'chat:new', 'chat:delete', 'settings:set'])
  const h = (ch: string, fn: (...a: any[]) => unknown): void => {
    ipcMain.handle(ch, async (_e, ...args) => {
      const r = await fn(...args)
      if (MUTATING.has(ch)) broadcast('data:changed')
      return r
    })
  }
  h('items:list', (q: ItemQuery) => db.listItems(q))
  h('items:get', (id: string) => db.getItem(id))
  h('items:create', (input: NewItem) => {
    const it = db.createItem(input)
    broadcast('data:changed')
    return it
  })
  h('items:capture', (text: string, filePaths: string[] = []) => {
    const it = db.createItem({ type: 'note', rawDump: text, title: text.slice(0, 80), sortState: 0 })
    if (filePaths.length) addFiles(filePaths, it.id)
    broadcast('data:changed')
    assistant.sortItem(it.id).catch(() => undefined)
    return it
  })
  h('items:update', (id: string, patch: NewItem) => {
    const it = db.updateItem(id, patch)
    broadcast('data:changed')
    return it
  })
  h('items:delete', (id: string) => {
    db.deleteItem(id)
    broadcast('data:changed')
  })
  h('items:restore', (id: string) => {
    db.restoreItem(id)
    broadcast('data:changed')
  })
  h('items:resort', (id: string) => assistant.sortItem(id))
  h('activity:list', () => db.listActivity(200))
  h('activity:undo', (id: string) => {
    const r = db.undoActivity(id)
    if (r.startsWith('file:')) {
      const [to, from] = r.slice(5).split('=>')
      if (existsSync(from)) throw new Error('The original location is taken; cannot undo.')
      if (!existsSync(to)) throw new Error('The file is no longer in One trash; cannot undo.')
      mkdirSync(dirname(from), { recursive: true })
      moveAcross(to, from)
      db.db.prepare('DELETE FROM activity_log WHERE id = ?').run(id)
      broadcast('data:changed')
      return `Restored ${from}`
    }
    broadcast('data:changed')
    return r
  })
  h('attachments:add', (filePaths: string[], itemId: string | null) => {
    const out = addFiles(filePaths, itemId)
    broadcast('data:changed')
    return out
  })
  h('attachments:pick', async (itemId: string | null) => {
    const r = await dialog.showOpenDialog({ properties: ['openFile', 'multiSelections'] })
    if (r.canceled) return []
    const out = addFiles(r.filePaths, itemId)
    broadcast('data:changed')
    return out
  })
  h('attachments:list', (itemId?: string) => db.listAttachments(itemId))
  h('attachments:open', (p: string) => shell.openPath(p))
  h('attachments:delete', (id: string) => {
    const a = db.deleteAttachment(id)
    if (a && existsSync(a.path)) {
      mkdirSync(paths.trashDir, { recursive: true })
      renameSync(a.path, join(paths.trashDir, `${Date.now()}-${basename(a.path)}`))
    }
    broadcast('data:changed')
  })
  h('scan:image', async (dataUrl: string) => {
    const m = /^data:image\/(png|jpeg|webp);base64,(.+)$/.exec(dataUrl)
    if (!m) throw new Error('Not an image')
    const name = `scan-${new Date().toISOString().replace(/[:.]/g, '-')}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`
    const dest = join(paths.attachmentsDir, name)
    writeFileSync(dest, Buffer.from(m[2], 'base64'))
    const att = db.addAttachment({ itemId: null, name, path: dest, mime: m[1], size: statSync(dest).size })
    return assistant.scan(dest, att.id)
  })
  h('scan:file', async (filePath: string) => {
    const [att] = addFiles([filePath], null)
    return assistant.scan(att.path, att.id)
  })
  h('chat:sessions', () => db.listChatSessions())
  h('chat:new', (title?: string) => db.createChatSession(title || 'New chat'))
  h('chat:messages', (id: string) => db.listChatMessages(id))
  h('chat:delete', (id: string) => db.deleteChatSession(id))
  h('chat:send', async (sessionId: string, text: string, fast?: boolean) => {
    const ac = new AbortController()
    chatAborts.set(sessionId, ac)
    try {
      return await assistant.chat(sessionId, text, (d) => broadcast('chat:delta', sessionId, d), ac.signal, !!fast)
    } finally {
      chatAborts.delete(sessionId)
      broadcast('settings:changed') // Ziko may have changed its voice
    }
  })
  h('chat:stop', (sessionId: string) => chatAborts.get(sessionId)?.abort())
  h('schedules:list', () => db.listSchedules())
  h('schedules:save', (s) => db.saveSchedule(s))
  h('schedules:delete', (id: string) => db.deleteSchedule(id))
  h('schedules:run', (id: string) => runSchedule(id))
  h('mood:add', (m) => {
    const r = db.addMood({ ...m, source: 'checkin' })
    broadcast('data:changed')
    return r
  })
  h('mood:list', (sinceIso?: string) => db.listMoods(sinceIso))
  h('mood:delete', (id: string) => {
    db.deleteMood(id)
    broadcast('data:changed')
  })
  h('settings:get', () => getSettings())
  h('settings:set', (patch: Partial<Settings>) => {
    const s = saveSettings(patch)
    broadcast('settings:changed')
    return s
  })
  h('tts:synth', async (text: string) => {
    const s = getSettings()
    if (!s.naturalVoice || typeof text !== 'string' || !text.trim()) return null
    return new Uint8Array(await synthesize(text.slice(0, 1500), s.voiceGender))
  })
  h('computer:state', () => bridge.state())
  h('computer:answer', (id: string, decision: 'allow' | 'allow5' | 'deny') => bridge.answer(id, decision))
  h('computer:stop', () => stopComputer())
  h('computer:openChrome', async (url?: string) => {
    await ensureChrome({ profileDir: paths.chromeProfileDir, url: url || 'https://accounts.google.com' })
    return true
  })
  h('claude:health', () => claudeHealth())
  h('briefing:run', () => assistant.briefing())
  h('backup:now', () => backupNow())
  h('sync:now', () => syncNow())
  h('backup:export', async () => {
    const r = await dialog.showSaveDialog({ defaultPath: `one-export-${new Date().toISOString().slice(0, 10)}.json` })
    if (r.canceled || !r.filePath) return null
    writeFileSync(r.filePath, JSON.stringify(db.exportAll()))
    return r.filePath
  })
  h('backup:import', async () => {
    const r = await dialog.showOpenDialog({ filters: [{ name: 'One export', extensions: ['json'] }] })
    if (r.canceled || !r.filePaths[0]) return false
    db.importAll(JSON.parse(readFileSync(r.filePaths[0], 'utf8')))
    broadcast('data:changed')
    return true
  })
  h('folders:pick', async () => {
    const r = await dialog.showOpenDialog({ properties: ['openDirectory'] })
    return r.canceled ? null : r.filePaths[0]
  })
  h('wake:notify', (title: string, body: string) => notify(title, body, '/plan'))
  h('app:openMain', (route?: string) => showMain(route))
  h('capture:hide', () => captureWin?.hide())
  h('app:paths', () => paths)
}

// ---------------- lifecycle ----------------

app.on('second-instance', () => showMain())

app.whenReady().then(async () => {
  const rendererDir = join(__dirname, '../renderer')
  protocol.handle('app', (req) => {
    const { pathname } = new URL(req.url)
    const file = join(rendererDir, decodeURIComponent(pathname))
    if (!file.startsWith(rendererDir)) return new Response('Not found', { status: 404 })
    return net.fetch(pathToFileURL(file).toString())
  })
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => {
    cb(['media', 'notifications', 'clipboard-read', 'clipboard-sanitized-write'].includes(permission))
  })
  session.defaultSession.setPermissionCheckHandler((_wc, permission) =>
    ['media', 'notifications', 'clipboard-read', 'clipboard-sanitized-write'].includes(permission)
  )
  registerIpc()
  await bridge.start()
  globalShortcut.register('Control+Alt+Escape', stopComputer)
  const s = getSettings()
  db.setSetting('approvedFolders', s.approvedFolders)
  applySettings(s)
  createTray()
  createMainWindow(!process.argv.includes('--hidden'))
  createCaptureWindow()
  // Laptop sleep/wake: timers pause during sleep, so catch up right after resume and revive the mic.
  const afterResume = (): void => {
    setTimeout(() => void tick(), 3000)
    broadcast('power:resume')
  }
  powerMonitor.on('resume', afterResume)
  powerMonitor.on('unlock-screen', () => setTimeout(() => void tick(), 1000))
  setInterval(() => void tick(), 30000)
  setTimeout(() => void tick(), 5000)
})

app.on('before-quit', () => {
  quitting = true
})
app.on('will-quit', () => {
  globalShortcut.unregisterAll()
  bridge.stop()
  db.close()
})
app.on('window-all-closed', () => {
  /* stay in the tray */
})
