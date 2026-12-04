/** Energy-based voice activity detection that cuts the mic stream into speech segments. Pure and tested. */
export interface SegmenterOptions {
  sampleRate: number
  /** silence that ends an utterance */
  silenceMs: number
  /** longest single segment */
  maxMs: number
  /** shortest segment worth transcribing */
  minMs: number
  /** audio kept from before speech started */
  prerollMs: number
  /** multiplier over the noise floor that counts as speech */
  sensitivity: number
  minThreshold: number
}

export const DEFAULT_SEGMENTER: SegmenterOptions = {
  sampleRate: 16000,
  silenceMs: 600,
  maxMs: 20000,
  minMs: 350,
  prerollMs: 300,
  sensitivity: 3,
  minThreshold: 0.01
}

export function rms(frame: Float32Array): number {
  let s = 0
  for (let i = 0; i < frame.length; i++) s += frame[i] * frame[i]
  return Math.sqrt(s / (frame.length || 1))
}

export class SpeechSegmenter {
  private o: SegmenterOptions
  private noise = 0.005
  private speaking = false
  private chunks: Float32Array[] = []
  private preroll: Float32Array[] = []
  private silentSamples = 0
  private speechSamples = 0
  private hot = 0

  constructor(opts: Partial<SegmenterOptions> = {}) {
    this.o = { ...DEFAULT_SEGMENTER, ...opts }
  }

  get isSpeaking(): boolean {
    return this.speaking
  }

  threshold(): number {
    return Math.max(this.o.minThreshold, this.noise * this.o.sensitivity)
  }

  reset(): void {
    this.speaking = false
    this.chunks = []
    this.preroll = []
    this.silentSamples = 0
    this.speechSamples = 0
    this.hot = 0
  }

  /** Feed one frame; returns a finished segment when an utterance ends. */
  push(frame: Float32Array): Float32Array | null {
    const level = rms(frame)
    const sr = this.o.sampleRate
    const loud = level > this.threshold()
    if (!this.speaking) {
      // track the noise floor slowly while nobody is talking
      if (!loud) this.noise = this.noise * 0.97 + level * 0.03
      this.preroll.push(frame)
      let pre = this.preroll.reduce((n, f) => n + f.length, 0)
      while (pre > (this.o.prerollMs / 1000) * sr && this.preroll.length > 1) pre -= this.preroll.shift()!.length
      this.hot = loud ? this.hot + 1 : 0
      if (this.hot >= 3) {
        this.speaking = true
        this.chunks = [...this.preroll]
        this.preroll = []
        this.silentSamples = 0
        this.speechSamples = this.chunks.reduce((n, f) => n + f.length, 0)
      }
      return null
    }
    this.chunks.push(frame)
    this.speechSamples += frame.length
    this.silentSamples = loud ? 0 : this.silentSamples + frame.length
    const ended = this.silentSamples >= (this.o.silenceMs / 1000) * sr
    const tooLong = this.speechSamples >= (this.o.maxMs / 1000) * sr
    if (!ended && !tooLong) return null
    const total = this.chunks.reduce((n, f) => n + f.length, 0)
    const out = new Float32Array(total)
    let off = 0
    for (const c of this.chunks) {
      out.set(c, off)
      off += c.length
    }
    const voiced = this.speechSamples - this.silentSamples
    this.reset()
    return voiced >= (this.o.minMs / 1000) * sr ? out : null
  }
}
