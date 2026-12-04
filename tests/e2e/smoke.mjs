// End-to-end smoke test: launches the real Electron app with a fake Claude Code CLI.
// Run: npm run build && xvfb-run -a node tests/e2e/smoke.mjs [screenshotDir]
const { _electron: electron } = (await import('node:module')).createRequire(import.meta.url)('playwright')
import { mkdtempSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const shots = process.argv[2] ? resolve(process.argv[2]) : null
if (shots) mkdirSync(shots, { recursive: true })
const userData = mkdtempSync(join(tmpdir(), 'one-e2e-'))
const app = await electron.launch({
  // ONE_E2E_EXE=dist/linux-unpacked/one tests the packaged app instead of the dev build
  executablePath: process.env.ONE_E2E_EXE ? resolve(process.env.ONE_E2E_EXE) : require('electron'),
  args: process.env.ONE_E2E_EXE ? ['--no-sandbox'] : [resolve('out/main/index.js'), '--no-sandbox'],
  env: { ...process.env, ONE_USER_DATA: userData, ONE_CLAUDE_PATH: resolve('tests/e2e/fake-claude.mjs') }
})
const fail = (m) => {
  console.error('FAIL:', m)
  process.exitCode = 1
}
await app.firstWindow()
let win = null
for (let i = 0; i < 50 && !win; i++) {
  win = app.windows().find((w) => !w.url().includes('capture') && w.url().includes('index.html')) ?? null
  if (!win) await new Promise((r) => setTimeout(r, 200))
}
if (!win) throw new Error('main window not found: ' + app.windows().map((w) => w.url()).join(', '))
win.on('pageerror', (e) => console.log('[pageerror]', e.message, e.stack?.split('\n').slice(1,12).join(' | ')))
win.on('console', (m) => m.type() === 'error' && console.log('[renderer]', m.text()))
await win.setViewportSize({ width: 1280, height: 820 })
await win.waitForSelector('text=Briefing')
const snap = async (name) => shots && (await win.screenshot({ path: join(shots, `${name}.png`) }))

// 1. capture a dump -> sorted by (fake) AI into a task
await win.fill('textarea', 'remind me to call Rahul about the invoice')
await win.keyboard.press('Enter')
await win.waitForSelector('text=call Rahul about the invoice', { timeout: 15000 })
await win.waitForSelector('text=needs a look', { timeout: 15000 })
await snap('1-today')

// 2. inbox confirm
await win.click('button.nav:has-text("Inbox")')
await win.waitForSelector('text=Looks right')
await snap('2-inbox')
await win.click('text=Looks right')
await win.waitForSelector('text=Nothing to confirm')

// 3. task list + editor + complete
await win.click('button.nav:has-text("Tasks")')
await win.waitForSelector('.it:has-text("call Rahul")', { timeout: 30000 })
await win.click('.it:has-text("call Rahul") .title')
await win.waitForSelector('.drawer')
await snap('3-task-editor')
await win.click('.drawer button:has-text("Mark done")')
await win.click('.drawer button:has-text("Save")')
await win.click('.chip:has-text("done")')
await win.waitForSelector('.it.done:has-text("call Rahul")')

// 4. chat with Ziko -> MCP tool creates a task
await win.click('button.nav:has-text("Ask Ziko")')
await win.fill('textarea', 'Please add buy milk')
await win.keyboard.press('Enter')
try {
  await win.waitForSelector('.msg.assistant:has-text("Buy milk (from chat)")', { timeout: 20000 })
} catch (e) {
  await win.screenshot({ path: '/tmp/fail.png' })
  console.log(await win.locator('.toast').allInnerTexts(), await win.locator('.chat').innerText())
  throw e
}
await snap('4-ask')
await win.click('button.nav:has-text("Tasks")')
await win.click('.chip:has-text("open")')
await win.waitForSelector('.it:has-text("Buy milk (from chat)")')

// 5. mood check-in + detected mood
await win.click('button.nav:has-text("Mind")')
await win.click('.scale button[aria-label="Good"]')
await win.fill('input[type=number]', '7')
await win.click('button:has-text("Check in")')
await win.waitForSelector('td:has-text("check-in")')
await win.waitForSelector('td:has-text("detected")')
await snap('5-mind')

// 6. schedules: create from preset and run now (fake Claude)
await win.click('button.nav:has-text("Schedules")')
await win.click('.chip:has-text("Morning briefing")')
await win.click('button:has-text("Save")')
await win.click('button:has-text("Run now")')
await win.waitForSelector('text=/Last run .*Done!/', { timeout: 20000 })
await snap('6-schedules')

// 7. delete + undo via activity
await win.click('button.nav:has-text("Tasks")')
await win.click('.it:has-text("Buy milk") .title')
await win.click('.drawer button:has-text("Delete")')
await win.click('button.nav:has-text("Activity")')
await win.waitForSelector('text=Moved task "Buy milk (from chat)" to trash')
await snap('7-activity')
await win.click('button:has-text("Restore")')
await win.click('button.nav:has-text("Tasks")')
await win.waitForSelector('.it:has-text("Buy milk (from chat)")')

// 8. settings + Ziko gallery, search
await win.click('button.nav:has-text("Settings")')
await win.waitForSelector('text=Connected: 9.9.9')
await win.click('.chip:has-text("hop")')
await snap('8-settings')
await win.click('button.nav:has-text("Search")')
await win.waitForSelector('input[placeholder^="Type to search"]')
await win.fill('input[placeholder^="Type to search"]', 'rahu')
await win.waitForSelector('.it:has-text("call Rahul")', { timeout: 30000 })

// 8a. features: switch one off live, theme, quick toggle
await win.click('button.nav:has-text("Features")')
await win.waitForSelector('[role=switch][aria-label="Reminders"][aria-checked=true]')
await win.click('[role=switch][aria-label="Reminders"]')
await win.waitForSelector('[role=switch][aria-label="Reminders"][aria-checked=false]')
await win.click('.quick-btn[aria-label^="Webcam scanning"]')
await win.waitForSelector('.quick-btn[aria-label="Webcam scanning: off"]')
await snap('11-features')
await win.click('.theme-chip:has-text("Light")')
await win.waitForSelector('html[data-theme=light]')
await snap('12-features-light')
await win.click('.theme-chip:has-text("Dark")')
await win.click('[role=switch][aria-label="Reminders"]')

// 8b. plan: snooze a task, review page, command palette, focus timer
await win.click('button.nav:has-text("Plan")')
await win.waitForSelector('.plan-row')
await win.click(".plan-row >> nth=0 >> button:has-text(\"Tomorrow\")")
await win.waitForSelector('h3:has-text("Tomorrow")')
await snap('9-plan')
await win.click('button.nav:has-text("Review")')
await win.waitForSelector('.stat')
await win.click('.chip:has-text("Last 7 days")')
await win.waitForSelector('text=/You finished \\d+ task/')
await snap('10-review')
await win.keyboard.press('Control+k')
await win.fill('.palette input', 'rahu')
await win.waitForSelector('.palette-row:has-text("call Rahul")')
await snap('11-palette')
await win.keyboard.press('Escape')
await win.click('button.nav:has-text("Plan")')
await win.click('.plan-row >> nth=0 >> button:has-text("Focus")')
await win.waitForSelector('.focusbar')
await win.click('.focusbar button:has-text("Cancel focus"), .focusbar button[aria-label="Cancel focus"]')

// 9. quick capture window exists
const wins = app.windows()
if (!wins.some((w) => w.url().includes('#/capture'))) fail('capture window missing')

await app.close()
console.log(process.exitCode ? 'E2E FAILED' : 'E2E PASSED')
