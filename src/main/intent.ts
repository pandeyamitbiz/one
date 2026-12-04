/**
 * Does this message (or the chat it belongs to) need Ziko's browser/screen tools? Starting them costs seconds,
 * so they only start when the request looks like it needs them, and then they stay on for the rest of the chat.
 * (Dropping them after one turn made Ziko answer "I can't see Chrome" to the very next question.)
 */
const COMPUTER =
  /\b(browser|chrome|website|web ?page|webpage|url|http|https|www|calendar|meeting|schedule a|invite|gmail|email|e-mail|inbox|google|youtube|screen|screenshot|desktop|monitor|display|window|windows|tabs?|click|type into|fill|form|book|order|login|log in|sign in|open (the |a |an )?(site|page|link|app|tab)|go to|visit|browse|search (for|on)|what'?s (up )?open|what is open|opened|see (my|the|what)|look at (my|the|this)|watch (my|the))\b|\.com\b|\.in\b|\.org\b/i

/** How long a chat keeps the browser/screen tools after the last time they were needed. */
export const COMPUTER_STICKY_MS = 30 * 60 * 1000

export function needsComputer(text: string, lastReply = '', stickyActive = false): boolean {
  if (COMPUTER.test(text)) return true
  if (/\b(browser_|screen_|confirmation card|Chrome window)\b/i.test(lastReply) && text.length < 80) return true
  // Short follow-ups in a chat that was already using the browser/screen ("do you see it now?", "ok go ahead").
  return stickyActive
}

/** Remembers which chats are in "computer mode" so follow-up questions keep the tools. */
export class ComputerSessions {
  private until = new Map<string, number>()
  constructor(private now: () => number = Date.now) {}
  active(id: string): boolean {
    const t = this.until.get(id)
    if (t === undefined) return false
    if (t < this.now()) {
      this.until.delete(id)
      return false
    }
    return true
  }
  mark(id: string): void {
    this.until.set(id, this.now() + COMPUTER_STICKY_MS)
  }
}
