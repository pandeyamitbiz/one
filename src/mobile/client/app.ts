import type { ChatMessage, ChatSession, Item, ItemType, MoodLog } from '../../shared/types'
import { planSections, snooze, type SnoozeKind } from '../../renderer/src/lib/planner'
import { periodRange, reviewHeadline, reviewStats } from '../../renderer/src/lib/review'

// ---------- tiny helpers ----------
const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document): T => root.querySelector(sel) as T
const esc = (s: unknown): string => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const ICON: Record<ItemType, string> = { task: '✓', decision: '⚖', conversation: '💬', note: '✎' }
const LABEL: Record<ItemType, string> = { task: 'Task', decision: 'Decision', conversation: 'Conversation', note: 'Note' }

async function api<T = any>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const r = await fetch('/api/' + path, {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  })
  if (r.status === 401) location.reload()
  const data = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(data.error || `Error ${r.status}`)
  return data as T
}

function fmtDate(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  const now = new Date()
  const tomorrow = new Date(now)
  tomorrow.setDate(now.getDate() + 1)
  const hasTime = !(d.getHours() === 0 && d.getMinutes() === 0) && !(d.getHours() === 23 && d.getMinutes() === 59)
  const time = hasTime ? ' ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ''
  if (d.toDateString() === now.toDateString()) return 'Today' + time
  if (d.toDateString() === tomorrow.toDateString()) return 'Tomorrow' + time
  return d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }) + time
}
const toLocalInput = (iso: string | null): string => (iso ? new Date(new Date(iso).getTime() - new Date(iso).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '')
const overdue = (it: Item): boolean => it.status === 'open' && !!it.dueAt && new Date(it.dueAt).getTime() < Date.now()

let toastTimer = 0
function toast(msg: string, bad = false): void {
  const t = $('#toast')
  t.textContent = msg
  t.className = 'show' + (bad ? ' bad' : '')
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => (t.className = ''), 3200)
}
async function guard<T>(p: Promise<T>, ok?: string): Promise<T | undefined> {
  try {
    const r = await p
    if (ok) toast(ok)
    return r
  } catch (e) {
    toast((e as Error).message, true)
    return undefined
  }
}

// ---------- voice (the phone browser's own speech, optional) ----------
const SR: any = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
function listen(onText: (t: string) => void, onEnd: () => void): (() => void) | null {
  if (!SR) return null
  const r = new SR()
  r.lang = navigator.language || 'en-US'
  r.interimResults = false
  r.onresult = (e: any) => onText(Array.from(e.results).map((x: any) => x[0].transcript).join(' '))
  r.onend = onEnd
  r.onerror = () => onEnd()
  r.start()
  return () => r.stop()
}
function speak(text: string): void {
  if (!('speechSynthesis' in window)) return
  speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text.replace(/[*_`#]/g, ''))
  u.lang = navigator.language || 'en-US'
  speechSynthesis.speak(u)
}

// ---------- item editor sheet ----------
function openEditor(it: Item, done: () => void): void {
  const sheet = document.createElement('div')
  sheet.className = 'sheet-bg'
  sheet.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="Edit">
    <label>Title<input id="e-title" value="${esc(it.title)}"></label>
    <label>Type<select id="e-type">${(Object.keys(LABEL) as ItemType[]).map((t) => `<option value="${t}"${t === it.type ? ' selected' : ''}>${LABEL[t]}</option>`).join('')}</select></label>
    <label>Details<textarea id="e-body" rows="4">${esc(it.body)}</textarea></label>
    <label>Due<input id="e-due" type="datetime-local" value="${toLocalInput(it.dueAt)}"></label>
    <label>Remind me<input id="e-remind" type="datetime-local" value="${toLocalInput(it.remindAt)}"></label>
    <label>Status<select id="e-status">${['open', 'done', 'archived'].map((s) => `<option${s === it.status ? ' selected' : ''}>${s}</option>`).join('')}</select></label>
    ${it.type === 'decision' ? `<label>What I chose<input id="e-chosen" value="${esc(it.data.chosen ?? '')}"></label><label>How it turned out<textarea id="e-outcome" rows="2">${esc(it.data.outcome ?? '')}</textarea></label>` : ''}
    <div class="row"><button class="btn primary grow" id="e-save">Save</button><button class="btn" id="e-del">Move to trash</button><button class="btn" id="e-close">Close</button></div>
  </div>`
  document.body.append(sheet)
  const close = (): void => sheet.remove()
  sheet.addEventListener('click', (e) => e.target === sheet && close())
  $('#e-close', sheet).onclick = close
  $('#e-save', sheet).onclick = async (): Promise<void> => {
    const v = (id: string): string => ($(id, sheet) as HTMLInputElement).value
    const patch: Record<string, unknown> = {
      title: v('#e-title').trim() || it.title,
      type: v('#e-type'),
      body: v('#e-body'),
      status: v('#e-status'),
      dueAt: v('#e-due') ? new Date(v('#e-due')).toISOString() : null,
      remindAt: v('#e-remind') ? new Date(v('#e-remind')).toISOString() : null,
      sortState: 2
    }
    if (it.type === 'decision') patch.data = { chosen: v('#e-chosen') || null, outcome: v('#e-outcome') }
    if (await guard(api(`items/${it.id}`, 'PATCH', patch), 'Saved')) {
      close()
      done()
    }
  }
  $('#e-del', sheet).onclick = async (): Promise<void> => {
    if (await guard(api(`items/${it.id}`, 'DELETE'), 'Moved to trash. Undo it from More → Trash.')) {
      close()
      done()
    }
  }
}

function itemRow(it: Item, extra = ''): string {
  const meta = [LABEL[it.type], it.dueAt ? fmtDate(it.dueAt) : '', ...it.tags.slice(0, 2).map((t) => '#' + t)].filter(Boolean).join(' · ')
  return `<div class="item${it.status === 'done' ? ' done' : ''}" data-id="${it.id}">
    ${it.type === 'task' ? `<button class="check" data-act="toggle" aria-label="${it.status === 'done' ? 'Mark not done' : 'Mark done'}">${it.status === 'done' ? '✓' : ''}</button>` : `<span class="ico">${ICON[it.type]}</span>`}
    <button class="grow open" data-act="open"><b>${esc(it.title)}</b><small class="${overdue(it) ? 'bad' : ''}">${esc(meta)}</small></button>${extra}
  </div>`
}

/** Wires check-off and open clicks inside `root`. */
function wire(root: HTMLElement, items: Item[], refresh: () => void): void {
  root.onclick = async (e) => {
    const btn = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null
    const row = btn?.closest('[data-id]') as HTMLElement | null
    if (!btn || !row) return
    const it = items.find((x) => x.id === row.dataset.id)
    if (!it) return
    const act = btn.dataset.act
    if (act === 'toggle') await guard(api(`items/${it.id}`, 'PATCH', { status: it.status === 'done' ? 'open' : 'done' }))
    else if (act === 'open') return openEditor(it, refresh)
    else if (act === 'confirm') await guard(api(`items/${it.id}`, 'PATCH', { sortState: 2 }), 'Saved')
    else if (act === 'tomorrow' || act === 'nextweek') await guard(api(`items/${it.id}`, 'PATCH', snooze(it, act as SnoozeKind)), act === 'tomorrow' ? 'Moved to tomorrow' : 'Moved to next Monday')
    refresh()
  }
}

// ---------- screens ----------
const view = (): HTMLElement => $('#view')
let chatBusy = false

async function Today(): Promise<void> {
  const [items, moods] = await Promise.all([api<Item[]>('items?limit=1000'), api<MoodLog[]>('moods?since=' + encodeURIComponent(new Date(Date.now() - 2 * 86400000).toISOString()))])
  const end = new Date()
  end.setHours(23, 59, 59, 999)
  const open = items.filter((i) => i.status === 'open')
  const due = open.filter((i) => i.type === 'task' && i.dueAt && new Date(i.dueAt) <= end).sort((a, b) => a.dueAt!.localeCompare(b.dueAt!))
  const unsorted = open.filter((i) => i.sortState < 2)
  const reviews = open.filter((i) => i.type === 'decision' && i.data.reviewOn && new Date(String(i.data.reviewOn)) <= end)
  const hour = new Date().getHours()
  const hi = hour < 5 ? 'Still up?' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const lastMood = moods[moods.length - 1]
  view().innerHTML = `
    <h1>${hi} 👋</h1>
    <form id="cap" class="card"><textarea id="cap-text" rows="3" placeholder="Dump anything: a task, a decision, what someone said…"></textarea>
      <div class="row"><button class="btn primary grow" type="submit">Save it</button>${SR ? '<button class="btn" type="button" id="cap-mic" aria-label="Speak">🎙</button>' : ''}</div>
      <small class="muted">Ziko sorts it for you when Claude is reachable.</small></form>
    ${unsorted.length ? `<div class="card"><h3>Inbox · ${unsorted.length}</h3>${unsorted.map((i) => itemRow(i, i.sortState === 1 ? '<button class="btn small" data-act="confirm">Confirm</button>' : '<small class="muted">sorting…</small>')).join('')}</div>` : ''}
    <div class="card"><h3>Due today and overdue · ${due.length}</h3>${due.map((i) => itemRow(i)).join('') || '<p class="muted">Nothing due. Enjoy the calm.</p>'}</div>
    ${reviews.length ? `<div class="card"><h3>Decisions to follow up</h3>${reviews.map((i) => itemRow(i)).join('')}</div>` : ''}
    <div class="card"><h3>How are you feeling?${lastMood ? ` <small class="muted">last: ${new Date(lastMood.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</small>` : ''}</h3>
      <div class="moods">${[['😞', -2], ['🙁', -1], ['😐', 0], ['🙂', 1], ['😄', 2]].map(([e, v]) => `<button class="btn mood" data-mood="${v}" aria-label="Mood ${v}">${e}</button>`).join('')}</div></div>`
  const refresh = (): void => void Today()
  wire(view(), items, refresh)
  $('#cap').onsubmit = async (e): Promise<void> => {
    e.preventDefault()
    const t = ($('#cap-text') as HTMLTextAreaElement).value.trim()
    if (t && (await guard(api('items/capture', 'POST', { text: t }), 'Saved'))) refresh()
  }
  const mic = document.getElementById('cap-mic')
  if (mic)
    mic.onclick = (): void => {
      mic.textContent = '…'
      listen(
        (t) => (($('#cap-text') as HTMLTextAreaElement).value += (($('#cap-text') as HTMLTextAreaElement).value ? ' ' : '') + t),
        () => (mic.textContent = '🎙')
      )
    }
  view().querySelectorAll<HTMLElement>('[data-mood]').forEach((b) => {
    b.onclick = async (): Promise<void> => {
      if (await guard(api('moods', 'POST', { mood: Number(b.dataset.mood) }), 'Logged. Thanks for checking in.')) refresh()
    }
  })
}

async function Plan(): Promise<void> {
  const tasks = await api<Item[]>('items?type=task&status=open&limit=1000')
  const sections = planSections(tasks)
  view().innerHTML = `<h1>Plan</h1><p class="muted">Open tasks by day. Move what won't happen today.</p>` +
    (sections.length ? '' : '<div class="card"><p class="muted">No open tasks. Add one from Today.</p></div>') +
    sections.map((s) => `<div class="card"><h3 class="${s.key === 'overdue' ? 'bad' : ''}">${esc(s.label)} · ${s.items.length}</h3>${s.items.map((t) => itemRow(t, '<span class="acts"><button class="btn small" data-act="tomorrow">Tomorrow</button><button class="btn small" data-act="nextweek">Mon</button></span>')).join('')}</div>`).join('')
  wire(view(), tasks, () => void Plan())
}

let browseType = ''
let browseQ = ''
async function Browse(): Promise<void> {
  const q = new URLSearchParams({ limit: '300' })
  if (browseType) q.set('type', browseType)
  if (browseQ) q.set('search', browseQ)
  const items = await api<Item[]>('items?' + q)
  view().innerHTML = `<h1>Everything</h1>
    <input id="q" type="search" placeholder="Search…" value="${esc(browseQ)}">
    <div class="chips">${['', 'task', 'decision', 'conversation', 'note'].map((t) => `<button class="chip${browseType === t ? ' on' : ''}" data-t="${t}">${t ? LABEL[t as ItemType] + 's' : 'All'}</button>`).join('')}</div>
    <div class="card">${items.map((i) => itemRow(i)).join('') || '<p class="muted">Nothing here yet.</p>'}</div>`
  wire(view(), items, () => void Browse())
  let timer = 0
  $('#q').oninput = (e): void => {
    browseQ = (e.target as HTMLInputElement).value
    clearTimeout(timer)
    timer = window.setTimeout(() => void Browse().then(() => ($('#q') as HTMLInputElement).focus()), 300)
  }
  view().querySelectorAll<HTMLElement>('[data-t]').forEach((b) => (b.onclick = (): void => ((browseType = b.dataset.t!), void Browse())))
}

let reviewKind: 'day' | 'week' = 'day'
async function Review(): Promise<void> {
  const { from, to } = periodRange(reviewKind)
  const [items, moods] = await Promise.all([api<Item[]>('items?limit=2000'), api<MoodLog[]>('moods?since=' + encodeURIComponent(from.toISOString()))])
  const s = reviewStats(items, moods, from, to)
  const f1 = (n: number | null): string => (n === null ? '–' : n.toFixed(1))
  const list = (xs: Item[], empty: string): string => xs.map((i) => itemRow(i)).join('') || `<p class="muted">${empty}</p>`
  view().innerHTML = `<h1>Review</h1>
    <div class="chips">${(['day', 'week'] as const).map((k) => `<button class="chip${reviewKind === k ? ' on' : ''}" data-k="${k}">${k === 'day' ? 'Today' : 'Last 7 days'}</button>`).join('')}</div>
    <p>${esc(reviewHeadline(s, reviewKind))}</p>
    <div class="stats">${[[s.completed.length, 'done'], [s.captured, 'captured'], [s.decided.length, 'decided'], [s.overdue, 'overdue'], [f1(s.mood), 'mood'], [f1(s.sleep), 'sleep h']].map(([n, l]) => `<div class="stat"><b>${n}</b><span>${l}</span></div>`).join('')}</div>
    <div class="card"><button class="btn primary" id="ask-review">Write my ${reviewKind === 'day' ? 'evening' : 'weekly'} review with Ziko</button></div>
    <div class="card"><h3>Finished</h3>${list(s.completed, 'Nothing finished yet.')}</div>
    <div class="card"><h3>Still open and due</h3>${list(s.carryOver, 'Nothing left over. 🎉')}</div>
    <div class="card"><h3>Decisions to follow up</h3>${list(s.decisionsToReview, 'None waiting.')}</div>`
  wire(view(), items, () => void Review())
  view().querySelectorAll<HTMLElement>('[data-k]').forEach((b) => (b.onclick = (): void => ((reviewKind = b.dataset.k as 'day' | 'week'), void Review())))
  $('#ask-review').onclick = (): void => {
    pendingAsk =
      reviewKind === 'day'
        ? 'Do my end-of-day review: what I finished today, what moves to tomorrow, and one kind reflection based on my mood. Under 120 words.'
        : 'Do my weekly review: what I completed, what slipped, open decisions and my mood and sleep patterns this week. Under 200 words, end with 3 priorities for next week.'
    go('ziko')
  }
}

let pendingAsk = ''
let sessionId = ''
let speakOn = false
async function Ziko(): Promise<void> {
  const sessions = await api<ChatSession[]>('chats')
  if (!sessionId || !sessions.some((s) => s.id === sessionId)) sessionId = sessions[0]?.id ?? (await api<ChatSession>('chats', 'POST', { title: 'New chat' })).id
  const msgs = await api<ChatMessage[]>(`chats/${sessionId}/messages`)
  view().innerHTML = `<div class="chat"><div class="row"><h1 class="grow">Ziko</h1><button class="btn small" id="new">New chat</button><button class="btn small${speakOn ? ' on' : ''}" id="spk" aria-label="Read answers aloud">🔊</button></div>
    <div id="log" class="log">${msgs.map((m) => `<div class="msg ${m.role}">${esc(m.content)}</div>`).join('') || '<p class="muted">Ask me anything, or tell me what to add. I use Claude Code on this device.</p>'}</div>
    <form id="chat-form" class="chat-form"><textarea id="chat-text" rows="1" placeholder="Message Ziko…"></textarea>${SR ? '<button class="btn" type="button" id="chat-mic" aria-label="Speak">🎙</button>' : ''}<button class="btn primary" id="send" type="submit">Send</button></form></div>`
  const log = $('#log')
  log.scrollTop = log.scrollHeight
  const input = $('#chat-text') as HTMLTextAreaElement
  $('#new').onclick = async (): Promise<void> => {
    sessionId = (await api<ChatSession>('chats', 'POST', { title: 'New chat' })).id
    void Ziko()
  }
  $('#spk').onclick = (): void => {
    speakOn = !speakOn
    $('#spk').classList.toggle('on', speakOn)
    if (!speakOn) speechSynthesis?.cancel()
  }
  const mic = document.getElementById('chat-mic')
  if (mic) mic.onclick = (): void => void listen((t) => (input.value += (input.value ? ' ' : '') + t), () => undefined)
  const sendMsg = async (text: string): Promise<void> => {
    if (!text.trim() || chatBusy) return
    chatBusy = true
    input.value = ''
    if (log.querySelector('p.muted')) log.innerHTML = ''
    log.insertAdjacentHTML('beforeend', `<div class="msg user">${esc(text)}</div><div class="msg assistant" id="live">…</div>`)
    const live = $('#live')
    const send = $('#send') as HTMLButtonElement
    send.textContent = 'Stop'
    send.type = 'button'
    send.onclick = (): void => void api(`chats/${sessionId}/stop`, 'POST', {})
    let acc = ''
    try {
      const r = await fetch(`/api/chats/${sessionId}/send`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) })
      const reader = r.body!.getReader()
      const dec = new TextDecoder()
      let buf = ''
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        buf += dec.decode(value, { stream: true })
        let i: number
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i)
          buf = buf.slice(i + 1)
          if (!line.trim()) continue
          const ev = JSON.parse(line)
          if (ev.delta) {
            acc += ev.delta
            live.textContent = acc
            log.scrollTop = log.scrollHeight
          } else if (ev.done) {
            live.textContent = ev.done
            if (speakOn) speak(ev.done)
          } else if (ev.error) {
            live.textContent = ev.error === 'stopped' ? acc || 'Stopped.' : '⚠ ' + ev.error
            live.classList.add('err')
          }
        }
      }
    } catch (e) {
      live.textContent = '⚠ ' + (e as Error).message
    } finally {
      live.removeAttribute('id')
      chatBusy = false
      send.textContent = 'Send'
      send.type = 'submit'
      send.onclick = null
    }
  }
  $('#chat-form').onsubmit = (e): void => {
    e.preventDefault()
    void sendMsg(input.value)
  }
  input.onkeydown = (e): void => {
    if (e.key === 'Enter' && !e.shiftKey && window.innerWidth > 700) {
      e.preventDefault()
      void sendMsg(input.value)
    }
  }
  if (pendingAsk) {
    const q = pendingAsk
    pendingAsk = ''
    void sendMsg(q)
  }
}

async function More(): Promise<void> {
  const info = await api('info')
  const trash = await api<Item[]>('items?trash=1&limit=50')
  const c = info.claude
  view().innerHTML = `<h1>More</h1>
    <div class="card"><h3>Ziko and Claude Code</h3>
      <p>${c.ok ? `✅ Claude Code ${esc(c.version)} is ready.` : `⚠ ${esc(c.error)}`}</p></div>
    <div class="card"><h3>Sync with your laptop</h3>
      <p class="muted">Pick a folder that Syncthing (or OneDrive) shares with your laptop. One keeps a small file per device in it. See docs/MOBILE.md.</p>
      <label>Sync folder on this device<input id="sf" value="${esc(info.syncFolder)}" placeholder="/sdcard/One-sync or ~/storage/shared/One"></label>
      <div class="row"><button class="btn primary" id="sf-save">Save and sync now</button></div>
      <p id="sync-msg" class="muted">${info.lastSync ? `${info.lastSync.ok ? '✅' : '⚠'} ${esc(new Date(info.lastSync.at).toLocaleTimeString())}: ${esc(info.lastSync.message)}` : 'Not synced yet. It syncs every minute once a folder is set.'}</p>
      <details><summary>Without a sync folder</summary><p class="muted">Send this phone's data to another device by file, and merge a file from another device. Nothing is lost either way.</p>
      <div class="row"><a class="btn" href="/api/export" download>Download my data</a><label class="btn">Merge a file<input id="imp" type="file" accept=".json" hidden></label></div></details></div>
    <div class="card"><h3>About you</h3><label>Your name (Ziko uses it)<input id="uname" value="${esc(info.userName)}"></label><button class="btn" id="uname-save">Save</button></div>
    <div class="card"><h3>Trash · ${trash.length}</h3>${trash.map((i) => `<div class="item" data-id="${i.id}"><span class="grow"><b>${esc(i.title)}</b></span><button class="btn small" data-restore="${i.id}">Restore</button></div>`).join('') || '<p class="muted">Empty.</p>'}</div>
    <p class="muted small">This device: ${esc(info.device)} (${esc(info.deviceId)})</p>`
  $('#sf-save').onclick = async (): Promise<void> => {
    await guard(api('settings', 'POST', { syncFolder: ($('#sf') as HTMLInputElement).value }))
    const r = await guard(api('sync', 'POST', {}))
    if (r) toast(r.message, !r.ok)
    void More()
  }
  $('#uname-save').onclick = (): void => void guard(api('settings', 'POST', { userName: ($('#uname') as HTMLInputElement).value }), 'Saved')
  $('#imp').onchange = async (e): Promise<void> => {
    const f = (e.target as HTMLInputElement).files?.[0]
    if (!f) return
    const r = await guard(api('import', 'POST', JSON.parse(await f.text())))
    if (r) toast(`Merged: ${r.added} new, ${r.updated} updated`)
  }
  view().querySelectorAll<HTMLElement>('[data-restore]').forEach((b) => (b.onclick = async (): Promise<void> => {
    if (await guard(api(`items/${b.dataset.restore}/restore`, 'POST', {}), 'Restored')) void More()
  }))
}

// ---------- navigation ----------
const SCREENS: Record<string, () => Promise<void>> = { today: Today, plan: Plan, browse: Browse, ziko: Ziko, review: Review, more: More }
let current = 'today'
function go(name: string): void {
  current = SCREENS[name] ? name : 'today'
  history.replaceState(null, '', '#' + current)
  document.querySelectorAll<HTMLElement>('nav button').forEach((b) => b.classList.toggle('on', b.dataset.go === current))
  view().innerHTML = '<p class="muted">Loading…</p>'
  SCREENS[current]().catch((e) => (view().innerHTML = `<div class="card"><p class="bad">Could not load: ${esc((e as Error).message)}</p></div>`))
}
document.querySelectorAll<HTMLElement>('nav button').forEach((b) => (b.onclick = (): void => go(b.dataset.go!)))
// Pick up changes that arrived through sync when the app comes back to the front.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !chatBusy && current !== 'ziko') go(current)
})
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => undefined)
go(location.hash.slice(1) || 'today')
