/** Pure text helpers for voice (tested). */

const GREET = '(?:hey|hi|hello|ok|okay|oye|arre|are|he|hay|hai)'
/** First sound must be Z/J ("Zi-", "Jee-"). R, P, V, S, G, B... start other names and are NOT accepted. */
const ZIKO = '(?:z|j|zh)(?:i|ee|e|ea|y)(?:k|c|kk|ck|q)(?:o|oh|ou|u|ow|oo)'
const ZIKO_STRICT = '(?:z|j)(?:i|ee|e)(?:k|c)(?:o|oh)'
const ZIKO_HI = /(?:हे|है|ओए|अरे)?\s*(?:ज़ी|जी|ज़ि|जि)को/

export interface WakeMatchOptions {
  /** strict: the greeting ("Hey", "Hi", "OK"...) is required and only the common spellings pass */
  strict?: boolean
}

const clean = (s: string): string => s.toLowerCase().replace(/[-]/g, '').replace(/[.,!?।"'’]/g, ' ').replace(/\s+/g, ' ').trim()

/** Does a transcript contain the wake word? Returns the text after it ('' if only the wake word), or null. */
export function matchWakeWord(transcript: string, name = 'ziko', opts: WakeMatchOptions = {}): string | null {
  const t = clean(transcript)
  const custom = name.toLowerCase().replace(/[^a-z]/g, '')
  const patterns: RegExp[] = []
  if (custom && custom !== 'ziko') patterns.push(new RegExp(`\\b${GREET}?\\s*${custom}\\b`))
  else if (opts.strict) patterns.push(new RegExp(`\\b${GREET}\\s*${ZIKO_STRICT}\\b`))
  else patterns.push(new RegExp(`\\b${GREET}?\\s*${ZIKO}\\b`))
  patterns.push(ZIKO_HI)
  for (const re of patterns) {
    const m = re.exec(t)
    if (m) return t.slice(m.index + m[0].length).trim()
  }
  return null
}

/** Remove markdown so TTS doesn't read symbols aloud. */
export function speakable(s: string): string {
  return s
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_#>|~]+/g, '')
    .replace(/^\s*[-•]\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Split streaming text into complete sentences; returns [sentences, remainder]. */
export function takeSentences(buffer: string): [string[], string] {
  const out: string[] = []
  let last = 0
  const re = /[.!?।]+["')\]]?(\s+|$)|\n+/g
  let m: RegExpExecArray | null
  while ((m = re.exec(buffer))) {
    if (m.index + m[0].length === buffer.length && !/\s|\n/.test(m[0].slice(-1))) break // may continue (e.g. "3.5")
    const s = buffer.slice(last, m.index + m[0].length).trim()
    if (s) out.push(s)
    last = m.index + m[0].length
  }
  return [out, buffer.slice(last)]
}

export function isHindi(s: string): boolean {
  return /[ऀ-ॿ]/.test(s)
}
