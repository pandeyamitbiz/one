import { isHindi, speakable } from './text'

/** Text-to-speech with the Windows voices (SAPI / Natural voices) through speechSynthesis. */
let preferred = ''

export function setPreferredVoice(name: string): void {
  preferred = name
}

export function listVoices(): SpeechSynthesisVoice[] {
  return window.speechSynthesis?.getVoices() ?? []
}

function pickVoice(text: string): SpeechSynthesisVoice | undefined {
  const voices = listVoices()
  if (isHindi(text)) return voices.find((v) => v.lang.toLowerCase().startsWith('hi'))
  if (preferred) {
    const v = voices.find((x) => x.name === preferred)
    if (v) return v
  }
  return (
    voices.find((v) => /natural/i.test(v.name) && v.lang === 'en-IN') ??
    voices.find((v) => v.lang === 'en-IN') ??
    voices.find((v) => /natural/i.test(v.name) && v.lang.startsWith('en')) ??
    voices.find((v) => v.lang.startsWith('en'))
  )
}

export function speak(text: string, onBoundary?: () => void): Promise<void> {
  const clean = speakable(text)
  if (!clean || !window.speechSynthesis) return Promise.resolve()
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(clean)
    const v = pickVoice(clean)
    if (v) {
      u.voice = v
      u.lang = v.lang
    } else if (isHindi(clean)) u.lang = 'hi-IN'
    u.rate = 1.03
    u.onend = () => resolve()
    u.onerror = () => resolve()
    if (onBoundary) u.onboundary = onBoundary
    window.speechSynthesis.speak(u)
  })
}

export function stopSpeaking(): void {
  window.speechSynthesis?.cancel()
}
