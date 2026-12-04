import { Mic } from './mic'
import { SpeechSegmenter } from './segmenter'
import { transcribe } from './stt'

/** Record one utterance (until you pause) and return the text. Used by the capture box mic button. */
export async function dictate(language = 'auto', onLevel?: (l: number) => void): Promise<string> {
  const seg = new SpeechSegmenter({ silenceMs: 1200, maxMs: 60000 })
  let done: (a: Float32Array | null) => void = () => undefined
  const result = new Promise<Float32Array | null>((r) => (done = r))
  const mic = new Mic((f) => {
    let s = 0
    for (let i = 0; i < f.length; i++) s += f[i] * f[i]
    onLevel?.(Math.min(1, Math.sqrt(s / f.length) * 8))
    const out = seg.push(f)
    if (out) done(out)
  })
  await mic.start()
  const timeout = setTimeout(() => done(null), 65000)
  const audio = await result
  clearTimeout(timeout)
  await mic.stop()
  onLevel?.(0)
  return audio ? transcribe(audio, language) : ''
}
