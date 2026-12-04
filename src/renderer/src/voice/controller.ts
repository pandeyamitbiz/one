import { store, setZiko, toast } from '../lib/store'
import { Mic } from './mic'
import { SpeechSegmenter, rms } from './segmenter'
import { transcribe, onModelStatus, warmup } from './stt'
import { matchWakeWord, takeSentences } from './text'
import { mfcc } from './features'
import { judge, loadProfile, loadSensitivity, type Verdict } from './wakeProfile'
import { prefetch, speak, stopSpeaking } from './tts'

/**
 * Voice conversations with Ziko.
 *  waiting     → mic on, listening only for "Hey Ziko" (all on this laptop)
 *  listening   → recording what you say
 *  transcribing→ local Whisper turns it into text
 *  thinking    → Claude Code is working
 *  speaking    → Ziko answers out loud, sentence by sentence; talk over it to interrupt
 * After an answer Ziko keeps listening for a follow-up for a few seconds, then goes back to waiting.
 */

type Mode = 'off' | 'waiting' | 'listening' | 'transcribing' | 'thinking' | 'speaking'

const FOLLOW_UP_MS = 8000
const BARGE_IN_RMS = 0.08

class VoiceController {
  private mic = new Mic((f) => this.onFrame(f), () => void this.recover())
  private seg = new SpeechSegmenter()
  private wakeEnabled = false
  private sessionId: string | null = null
  private followUpTimer: ReturnType<typeof setTimeout> | undefined
  private speakQueue: string[] = []
  private speakingLoop: Promise<void> | null = null
  private bargeFrames = 0
  private busy = false
  private generation = 0
  private wakeName = 'ziko'
  private language = 'auto'
  /** while a voice-training recording is running, frames go there and wake detection pauses */
  private training: { seg: SpeechSegmenter; done: (a: Float32Array | null) => void } | null = null

  constructor() {
    onModelStatus((msg) => store.set({ voiceStatus: msg }))
  }

  get mode(): Mode {
    return store.get().voiceMode
  }

  private setMode(m: Mode, status = ''): void {
    store.set({ voiceMode: m, voiceStatus: status })
    if (m === 'listening') setZiko('listening')
    else if (m === 'transcribing' || m === 'thinking') setZiko('thinking')
    else if (m === 'speaking') setZiko('speaking')
    else if (store.get().ziko === 'listening' || store.get().ziko === 'speaking' || store.get().ziko === 'thinking') setZiko('idle')
  }

  configure(opts: { wakeEnabled: boolean; wakeWord: string; language: string }): void {
    this.wakeName = opts.wakeWord || 'ziko'
    this.language = opts.language
    if (opts.wakeEnabled !== this.wakeEnabled) {
      this.wakeEnabled = opts.wakeEnabled
      if (opts.wakeEnabled) void this.startWaiting()
      else if (this.mode === 'waiting') void this.stop()
    }
  }

  /**
   * Record one short phrase for voice training ("Hey Ziko"). Resolves with the audio and what Whisper wrote,
   * or null if nothing was said within the time limit. Wake detection pauses meanwhile.
   */
  async recordSample(timeoutMs = 7000): Promise<{ audio: Float32Array; text: string } | null> {
    if (this.training) return null
    const wasOff = this.mode === 'off'
    if (!(await this.ensureMic())) return null
    this.generation++
    clearTimeout(this.followUpTimer)
    const audio = await new Promise<Float32Array | null>((resolve) => {
      const seg = new SpeechSegmenter({ silenceMs: 500, maxMs: 4000, minMs: 300 })
      const timer = setTimeout(() => finish(null), timeoutMs)
      const finish = (a: Float32Array | null): void => {
        clearTimeout(timer)
        this.training = null
        resolve(a)
      }
      this.training = { seg, done: finish }
    })
    let result: { audio: Float32Array; text: string } | null = null
    if (audio) {
      const copy = audio.slice(0)
      const text = await transcribe(audio, this.language, true).catch(() => '')
      result = { audio: copy, text }
    }
    if (this.wakeEnabled) void this.startWaiting()
    else if (wasOff) void this.stop()
    return result
  }

  /** Same decision the wake word makes, for the "Test it" button in Settings. */
  check(audio: Float32Array, text: string): { heard: boolean; verdict: Verdict } {
    const sensitivity = loadSensitivity()
    const heard = matchWakeWord(text, this.wakeName, { strict: sensitivity < 0.3 }) !== null
    return { heard, verdict: judge(loadProfile(), mfcc(audio), sensitivity) }
  }

  setSession(id: string | null): void {
    this.sessionId = id
  }

  private async ensureMic(): Promise<boolean> {
    try {
      await this.mic.start()
      void warmup().catch(() => undefined)
      return true
    } catch (e) {
      toast(`Microphone unavailable: ${(e as Error).message}`, 'error')
      this.setMode('off')
      return false
    }
  }

  async startWaiting(): Promise<void> {
    if (!(await this.ensureMic())) return
    this.seg.reset()
    this.setMode('waiting', `Say "Hey ${cap(this.wakeName)}"`)
  }

  /** After sleep/resume or a lost microphone: reopen the mic so "Hey Ziko" keeps working. */
  async recover(): Promise<void> {
    if (!this.wakeEnabled) return
    if (this.mode === 'thinking' || this.mode === 'speaking') return
    await this.mic.stop()
    await this.startWaiting()
  }

  /** Push-to-talk / click on Ziko. */
  async talk(): Promise<void> {
    if (this.mode === 'speaking' || this.mode === 'thinking') return this.interrupt()
    if (!(await this.ensureMic())) return
    this.seg.reset()
    this.setMode('listening', 'Listening…')
    this.armFollowUp()
  }

  async stop(): Promise<void> {
    this.generation++
    clearTimeout(this.followUpTimer)
    stopSpeaking()
    this.speakQueue = []
    await this.mic.stop()
    this.setMode('off')
    store.set({ level: 0 })
  }

  interrupt(): void {
    this.generation++
    stopSpeaking()
    this.speakQueue = []
    if (this.sessionId) void window.one.chat.stop(this.sessionId)
    this.busy = false
    this.seg.reset()
    this.setMode('listening', 'Listening…')
    this.armFollowUp()
  }

  private armFollowUp(): void {
    clearTimeout(this.followUpTimer)
    this.followUpTimer = setTimeout(() => {
      if (this.mode !== 'listening' || this.seg.isSpeaking) return this.armFollowUp()
      if (this.wakeEnabled) void this.startWaiting()
      else void this.stop()
    }, FOLLOW_UP_MS)
  }

  private onFrame(frame: Float32Array): void {
    const level = rms(frame)
    store.set({ level: Math.min(1, level * 8) })
    if (this.training) {
      const clip = this.training.seg.push(frame)
      if (clip) this.training.done(clip)
      return
    }
    const mode = this.mode
    if (mode === 'speaking') {
      // barge-in: a clearly loud voice over Ziko interrupts it
      this.bargeFrames = level > BARGE_IN_RMS ? this.bargeFrames + 1 : 0
      if (this.bargeFrames > 8) {
        this.bargeFrames = 0
        this.interrupt()
      }
      return
    }
    if (mode !== 'waiting' && mode !== 'listening') return
    const segment = this.seg.push(frame)
    if (segment) void this.onSegment(segment, mode)
  }

  private async onSegment(audio: Float32Array, mode: Mode): Promise<void> {
    if (this.busy) return
    this.busy = true
    const gen = this.generation
    try {
      if (mode === 'waiting') {
        if (audio.length > 16000 * 4) return // long talk, not a wake phrase
        const text = await transcribe(audio, this.language, true)
        if (gen !== this.generation) return
        const sensitivity = loadSensitivity()
        const rest = matchWakeWord(text, this.wakeName, { strict: sensitivity < 0.3 })
        if (rest === null) return
        // Whisper heard "Ziko"; if the owner taught Ziko their voice, the sound must match too
        const verdict = judge(loadProfile(), mfcc(audio), sensitivity)
        if (!verdict.accepted) return
        if (rest.split(' ').length >= 2) return void (await this.handleUtterance(rest, gen))
        this.setMode('listening', 'Listening…')
        this.armFollowUp()
        return
      }
      clearTimeout(this.followUpTimer)
      this.setMode('transcribing', 'Understanding…')
      const text = await transcribe(audio, this.language)
      if (gen !== this.generation) return
      if (!text || /^\[.*\]$|^\(.*\)$/.test(text)) {
        this.setMode('listening', 'Listening…')
        this.armFollowUp()
        return
      }
      if (/^(stop|bas|ruko|रुको|बस|cancel|never ?mind)[.!]?$/i.test(text.trim())) {
        return void (this.wakeEnabled ? this.startWaiting() : this.stop())
      }
      await this.handleUtterance(text, gen)
    } catch (e) {
      if (gen !== this.generation || /stopped/i.test(String((e as Error).message))) return // interrupted on purpose
      toast(`Voice: ${(e as Error).message}`, 'error')
      setZiko('error')
      if (this.wakeEnabled) void this.startWaiting()
      else this.setMode('off')
    } finally {
      this.busy = false
    }
  }

  private async handleUtterance(text: string, gen: number): Promise<void> {
    if (!this.sessionId) {
      const s = await window.one.chat.create('Voice chat')
      this.sessionId = s.id
      store.set({ chatSessionId: s.id })
    }
    const sid = this.sessionId
    this.setMode('thinking', `“${text}”`)
    store.set({ lastHeard: text })
    let buffer = ''
    const off = window.one.chat.onDelta((id, d) => {
      if (id !== sid || gen !== this.generation) return
      buffer += d
      const [sentences, rest] = takeSentences(buffer)
      buffer = rest
      for (const s of sentences) this.enqueue(s, gen)
    })
    try {
      const answer = await window.one.chat.send(sid, text, true)
      if (gen !== this.generation) return
      if (buffer.trim()) this.enqueue(buffer.trim(), gen)
      if (!this.speakingLoop && !this.speakQueue.length && answer) this.enqueue(answer, gen)
      await this.speakingLoop
    } finally {
      off()
    }
    if (gen !== this.generation) return
    this.seg.reset()
    this.setMode('listening', 'Anything else?')
    this.armFollowUp()
  }

  private enqueue(sentence: string, gen: number): void {
    this.speakQueue.push(sentence)
    prefetch(sentence)
    if (this.speakingLoop) return
    this.speakingLoop = (async () => {
      this.setMode('speaking', '')
      while (this.speakQueue.length && gen === this.generation) {
        await speak(this.speakQueue.shift()!)
      }
      this.speakingLoop = null
    })()
  }
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

export const voice = new VoiceController()
