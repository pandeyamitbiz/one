/**
 * Rules for when Ziko must ask before acting in the browser.
 * Reading (open a page, look, scroll, type into a box) is free.
 * Anything that sends, submits, pays, books, saves, posts or deletes needs a yes from the user.
 * Pure functions so they are easy to unit-test.
 */

export interface ElementInfo {
  tag: string
  type: string
  role: string
  /** Visible label: text, aria-label, value, title or placeholder */
  label: string
  /** Element sits inside a <form> */
  inForm: boolean
  /** Text of the surrounding form or dialog, to show the user what they approve */
  context: string
  host: string
  disabled?: boolean
  /** href of a link */
  href?: string
  autocomplete?: string
  name?: string
}

/** Words that mean "this does something that is hard to take back". English, Hindi and Hinglish. */
const RISKY_WORDS = [
  'send', 'submit', 'pay', 'purchase', 'buy', 'order', 'book', 'confirm', 'checkout', 'check out', 'place',
  'delete', 'remove', 'discard', 'trash', 'erase', 'clear all', 'empty', 'cancel subscription', 'unsubscribe',
  'post', 'publish', 'share', 'invite', 'schedule', 'save', 'create', 'add guests', 'accept', 'decline', 'reject',
  'rsvp', 'apply', 'sign up', 'register', 'transfer', 'donate', 'subscribe', 'reply', 'forward', 'tweet',
  'update', 'change password', 'deactivate', 'close account', 'authorize', 'authorise', 'grant', 'allow access',
  'agree', 'i accept', 'done', 'finish', 'complete', 'upload', 'request', 'reserve', 'bhejo', 'bhej', 'delete karo', 'hatao'
]
const RISKY_RE = new RegExp(`(^|[^a-z])(${RISKY_WORDS.map((w) => w.replace(/ /g, '\\s+')).join('|')})([^a-z]|$)`, 'i')

/** Labels of buttons that submit a form but only look things up. */
const HARMLESS_SUBMIT_RE = /^(search|find|go|filter|show|view|next|previous|prev|continue|more|look ?up|ok|close|dismiss|got it|not now|skip)$/i

const RISKY_URL_RE = /(^|[/?&=_-])(delete|remove|unsubscribe|checkout|pay|payment|purchase|logout|signout|sign-out|cancel|confirm)([/?&=_.-]|$)/i

export interface Verdict {
  needsConfirm: boolean
  reason: string
}

const ok: Verdict = { needsConfirm: false, reason: '' }

export function classifyClick(el: ElementInfo, commitFlag = false): Verdict {
  if (commitFlag) return { needsConfirm: true, reason: 'Ziko marked this as an action that sends, saves, pays, books or deletes' }
  const label = el.label.trim()
  if (RISKY_RE.test(label)) return { needsConfirm: true, reason: `The button says “${label.slice(0, 60)}”` }
  const isSubmit =
    (el.tag === 'input' && (el.type === 'submit' || el.type === 'image')) ||
    (el.tag === 'button' && (el.type === 'submit' || (el.type === '' && el.inForm)))
  if (isSubmit && !HARMLESS_SUBMIT_RE.test(label)) return { needsConfirm: true, reason: 'This submits a form' }
  if (el.tag === 'a' && el.href && RISKY_URL_RE.test(safePath(el.href))) return { needsConfirm: true, reason: 'This link looks like an action (delete, pay, cancel…)' }
  return ok
}

/** Pressing Enter submits forms and sends chat messages. Search boxes are fine. */
export function classifyEnter(el: ElementInfo | null, commitFlag = false): Verdict {
  if (commitFlag) return { needsConfirm: true, reason: 'Ziko marked this as an action that sends, saves, pays, books or deletes' }
  if (!el) return ok
  const searchy = el.type === 'search' || el.role === 'searchbox' || /search|query|find|filter|\bq\b/i.test(`${el.name ?? ''} ${el.label}`)
  if (searchy) return ok
  if (el.tag === 'textarea') return ok // a new line
  if (el.tag === 'button' || el.tag === 'a') return classifyClick(el)
  if (el.inForm || el.role === 'textbox' || el.tag === 'input') return { needsConfirm: true, reason: 'Enter would submit or send this' }
  return ok
}

export function classifyUrl(raw: string): Verdict & { blocked?: boolean } {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return { needsConfirm: false, reason: 'Not a valid address', blocked: true }
  }
  if (u.protocol === 'about:' && raw === 'about:blank') return ok
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return { needsConfirm: false, reason: `Ziko does not open ${u.protocol} addresses`, blocked: true }
  if (RISKY_URL_RE.test(u.pathname + u.search)) return { needsConfirm: true, reason: 'This address looks like an action (delete, pay, cancel…)' }
  return ok
}

/** Typing is allowed, but never into password or card fields: the user does those themselves. */
export function typingBlocked(el: ElementInfo): string | null {
  if (el.type === 'password') return 'This is a password box. Ask the user to type their password themselves in the Ziko Chrome window.'
  if (/^cc-|one-time-code/.test(el.autocomplete ?? '')) return 'This is a card or security-code box. Ask the user to fill it in themselves.'
  if (/card.?num|cvv|cvc|security.?code|otp|pin\b/i.test(`${el.name ?? ''} ${el.label}`)) return 'This looks like a card, PIN or one-time-code box. Ask the user to fill it in themselves.'
  return null
}

function safePath(href: string): string {
  try {
    const u = new URL(href)
    return u.pathname + u.search
  } catch {
    return href
  }
}

/** Describe an action for the confirmation card. */
export function describeClick(el: ElementInfo, summary?: string): string {
  const what = summary?.trim() || `Click “${el.label.slice(0, 80) || el.tag}”`
  return `${what} (on ${el.host})`
}
