/** Microphone capture at 16 kHz mono via an AudioWorklet. */
const WORKLET = `
class Tap extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(512); this.n = 0 }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0]
    if (ch) for (let i = 0; i < ch.length; i++) {
      this.buf[this.n++] = ch[i]
      if (this.n === 512) { this.port.postMessage(this.buf.slice(0)); this.n = 0 }
    }
    return true
  }
}
registerProcessor('one-tap', Tap)
`

export class Mic {
  private ctx: AudioContext | null = null
  private stream: MediaStream | null = null
  private node: AudioWorkletNode | null = null

  constructor(
    private onFrame: (frame: Float32Array) => void,
    private onLost: () => void = () => undefined
  ) {}

  get running(): boolean {
    return !!this.ctx
  }

  private starting: Promise<void> | null = null

  start(): Promise<void> {
    if (this.ctx) return Promise.resolve()
    if (!this.starting) this.starting = this.open().finally(() => (this.starting = null))
    return this.starting
  }

  private async open(): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 }
    })
    // The mic can end by itself (device unplugged, sleep/resume): tell the owner so it can reopen.
    this.stream.getAudioTracks().forEach((t) => {
      t.onended = () => {
        if (this.stream) this.onLost()
      }
    })
    this.ctx = new AudioContext({ sampleRate: 16000 })
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }))
    await this.ctx.audioWorklet.addModule(url)
    URL.revokeObjectURL(url)
    const src = this.ctx.createMediaStreamSource(this.stream)
    this.node = new AudioWorkletNode(this.ctx, 'one-tap')
    this.node.port.onmessage = (e) => this.onFrame(e.data as Float32Array)
    src.connect(this.node)
  }

  async stop(): Promise<void> {
    await this.starting?.catch(() => undefined)
    this.node?.disconnect()
    this.stream?.getTracks().forEach((t) => t.stop())
    await this.ctx?.close().catch(() => undefined)
    this.ctx = null
    this.stream = null
    this.node = null
  }
}
