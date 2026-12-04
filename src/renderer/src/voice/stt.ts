/** Speech-to-text with local Whisper in a web worker. */
type Pending = { resolve: (t: string) => void; reject: (e: Error) => void }

let worker: Worker | null = null
let seq = 0
const pending = new Map<number, Pending>()
let readyListeners: ((msg: string) => void)[] = []

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./whisper.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (ev) => {
      const m = ev.data
      if (m.type === 'progress') readyListeners.forEach((f) => f(`Downloading voice model… ${Math.round(m.progress ?? 0)}%`))
      else if (m.type === 'ready') readyListeners.forEach((f) => f(''))
      else if (m.type === 'result') {
        pending.get(m.id)?.resolve(m.text)
        pending.delete(m.id)
      } else if (m.type === 'error') {
        pending.get(m.id)?.reject(new Error(m.error))
        pending.delete(m.id)
      }
    }
  }
  return worker
}

export function onModelStatus(fn: (msg: string) => void): () => void {
  readyListeners.push(fn)
  return () => (readyListeners = readyListeners.filter((f) => f !== fn))
}

export function transcribe(audio: Float32Array, language = 'auto', short = false): Promise<string> {
  const id = ++seq
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    getWorker().postMessage({ id, audio, language, short }, [audio.buffer])
  })
}

export function warmup(): Promise<string> {
  const id = ++seq
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    getWorker().postMessage({ id, warmup: true })
  })
}
