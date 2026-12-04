/// <reference lib="webworker" />
import { pipeline, env, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers'

// Runs Whisper locally (WebGPU when available, otherwise WASM). The model downloads once and is cached.
env.allowLocalModels = false

const MODEL = 'onnx-community/whisper-base'
let asr: Promise<AutomaticSpeechRecognitionPipeline> | null = null

function load(): Promise<AutomaticSpeechRecognitionPipeline> {
  if (!asr) {
    const progress = (p: { status: string; progress?: number; file?: string }): void => {
      if (p.status === 'progress') self.postMessage({ type: 'progress', file: p.file, progress: p.progress })
    }
    const make = (device: 'webgpu' | 'wasm') =>
      pipeline('automatic-speech-recognition', MODEL, {
        device,
        dtype: device === 'webgpu' ? { encoder_model: 'fp32', decoder_model_merged: 'q4' } : 'q8',
        progress_callback: progress
      }) as Promise<AutomaticSpeechRecognitionPipeline>
    asr = ('gpu' in navigator ? make('webgpu').catch(() => make('wasm')) : make('wasm')).then((p) => {
      self.postMessage({ type: 'ready' })
      return p
    })
    asr.catch(() => (asr = null))
  }
  return asr
}

self.onmessage = async (ev: MessageEvent<{ id: number; audio?: Float32Array; language?: string; warmup?: boolean; short?: boolean }>) => {
  const { id, audio, language, warmup, short } = ev.data
  try {
    const p = await load()
    if (warmup || !audio) return self.postMessage({ type: 'result', id, text: '' })
    const out = (await p(audio, {
      language: language && language !== 'auto' ? language : undefined,
      task: 'transcribe',
      // a wake phrase is a few words: stop decoding early
      max_new_tokens: short ? 24 : 224,
      chunk_length_s: 30
    })) as { text: string }
    self.postMessage({ type: 'result', id, text: (out.text ?? '').trim() })
  } catch (e) {
    self.postMessage({ type: 'error', id, error: String((e as Error).message ?? e) })
  }
}
