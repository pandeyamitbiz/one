import { execFile } from 'node:child_process'
import type { DesktopRequest } from './bridge'

/**
 * Mouse and keyboard outside the browser, on Windows, through PowerShell (no extra software).
 * Coordinates are physical screen pixels. Every call is confirmed by the user in the bridge before it gets here.
 */

const PRELUDE = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System; using System.Runtime.InteropServices;
public class ZikoInput {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, int d, UIntPtr e);
}
"@
[void][ZikoInput]::SetProcessDPIAware()
`

const LEFT_DOWN = 0x2, LEFT_UP = 0x4, RIGHT_DOWN = 0x8, RIGHT_UP = 0x10, WHEEL = 0x800

/** Escape text for SendKeys, where + ^ % ~ ( ) { } [ ] are special. */
export function sendKeysEscape(text: string): string {
  return text.replace(/[+^%~(){}[\]]/g, (c) => `{${c}}`).replace(/\r?\n/g, '{ENTER}')
}

const NAMED: Record<string, string> = {
  enter: '{ENTER}', tab: '{TAB}', escape: '{ESC}', esc: '{ESC}', backspace: '{BACKSPACE}', delete: '{DELETE}',
  up: '{UP}', down: '{DOWN}', left: '{LEFT}', right: '{RIGHT}', home: '{HOME}', end: '{END}',
  pageup: '{PGUP}', pagedown: '{PGDN}', space: ' '
}

/** "ctrl+shift+t" → "^+t", "Enter" → "{ENTER}". Windows key combos are not supported on purpose. */
export function keyToSendKeys(spec: string): string {
  const parts = spec.toLowerCase().split('+').map((s) => s.trim()).filter(Boolean)
  if (!parts.length) throw new Error('No key given')
  const key = parts.pop()!
  let mods = ''
  for (const m of parts) {
    if (m === 'ctrl' || m === 'control') mods += '^'
    else if (m === 'shift') mods += '+'
    else if (m === 'alt') mods += '%'
    else throw new Error(`Unsupported modifier "${m}"`)
  }
  const fn = /^f([1-9]|1[0-2])$/.exec(key)
  const k = NAMED[key] ?? (fn ? `{F${fn[1]}}` : key.length === 1 ? sendKeysEscape(key) : null)
  if (!k) throw new Error(`Unknown key "${spec}"`)
  return mods + k
}

export function buildScript(r: DesktopRequest): string {
  const x = Math.round(Number(r.x ?? 0))
  const y = Math.round(Number(r.y ?? 0))
  const move = `[void][ZikoInput]::SetCursorPos(${x}, ${y}); Start-Sleep -Milliseconds 60;`
  const click = (down: number, up: number): string =>
    `[ZikoInput]::mouse_event(${down},0,0,0,[UIntPtr]::Zero); [ZikoInput]::mouse_event(${up},0,0,0,[UIntPtr]::Zero);`
  let body: string
  switch (r.kind) {
    case 'click':
      body = move + click(LEFT_DOWN, LEFT_UP)
      break
    case 'double_click':
      body = move + click(LEFT_DOWN, LEFT_UP) + 'Start-Sleep -Milliseconds 80;' + click(LEFT_DOWN, LEFT_UP)
      break
    case 'right_click':
      body = move + click(RIGHT_DOWN, RIGHT_UP)
      break
    case 'scroll':
      body = (r.x !== undefined ? move : '') + `[ZikoInput]::mouse_event(${WHEEL},0,0,${Math.round(-(r.dy ?? 3) * 120)},[UIntPtr]::Zero);`
      break
    case 'type':
      body = `[System.Windows.Forms.SendKeys]::SendWait('${sendKeysEscape(String(r.text ?? '')).replace(/'/g, "''")}');`
      break
    case 'key':
      body = `[System.Windows.Forms.SendKeys]::SendWait('${keyToSendKeys(String(r.key ?? '')).replace(/'/g, "''")}');`
      break
    default:
      throw new Error('Unknown action')
  }
  return PRELUDE + body
}

export function runDesktop(r: DesktopRequest): Promise<string> {
  if (process.platform !== 'win32') return Promise.reject(new Error('Mouse and keyboard control works on Windows only.'))
  const encoded = Buffer.from(buildScript(r), 'utf16le').toString('base64')
  return new Promise((resolve, reject) =>
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], { windowsHide: true, timeout: 15000 }, (err, _out, stderr) =>
      err ? reject(new Error(stderr.trim() || err.message)) : resolve('done')
    )
  )
}
