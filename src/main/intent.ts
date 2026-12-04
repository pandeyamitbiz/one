/** Does this message (or the last reply it follows up on) need Ziko's browser/screen tools? Starting them costs seconds, so skip them otherwise. */
const COMPUTER =
  /\b(browser|chrome|website|web ?page|webpage|url|http|www\.|calendar|meeting|schedule a|invite|gmail|email|e-mail|inbox|google|youtube|screen|click|type into|fill|form|book|order|login|sign in|open (the )?(site|page|link)|tab)\b|\.com\b|\.in\b/i

export function needsComputer(text: string, lastReply = ''): boolean {
  return COMPUTER.test(text) || (/\b(browser_|screen_|confirmation card|Chrome window)\b/i.test(lastReply) && text.length < 80)
}
