import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts'

/**
 * Natural "neural" voices for Ziko (the same engine as Microsoft Edge's Read Aloud).
 * Needs internet; the renderer falls back to the offline Windows voices when this fails.
 */
export type VoiceGender = 'female' | 'male'

export const NEURAL_VOICES = {
  en: { female: 'en-IN-NeerjaNeural', male: 'en-IN-PrabhatNeural' },
  hi: { female: 'hi-IN-SwaraNeural', male: 'hi-IN-MadhurNeural' }
} as const

const DEVANAGARI = /[ऀ-ॿ]/

export function neuralVoiceFor(text: string, gender: VoiceGender): string {
  return NEURAL_VOICES[DEVANAGARI.test(text) ? 'hi' : 'en'][gender === 'male' ? 'male' : 'female']
}

export function escapeXml(s: string): string {
  return s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]!)
}

const clients = new Map<string, Promise<MsEdgeTTS>>()

function client(voice: string): Promise<MsEdgeTTS> {
  let c = clients.get(voice)
  if (!c) {
    const t = new MsEdgeTTS({ connectionTimeoutMs: 8000, synthesisTimeoutMs: 20000 })
    c = t.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3).then(() => t)
    c.catch(() => clients.delete(voice))
    clients.set(voice, c)
  }
  return c
}

/** Returns MP3 bytes for the text, in the chosen voice. */
export async function synthesize(text: string, gender: VoiceGender): Promise<Buffer> {
  const voice = neuralVoiceFor(text, gender)
  try {
    const t = await client(voice)
    const { audioStream } = t.toStream(escapeXml(text))
    const chunks: Buffer[] = []
    await new Promise<void>((resolve, reject) => {
      audioStream.on('data', (d: Buffer) => chunks.push(d))
      audioStream.on('error', reject)
      audioStream.on('close', () => resolve())
    })
    const out = Buffer.concat(chunks)
    if (!out.length) throw new Error('empty audio')
    return out
  } catch (e) {
    clients.delete(voice) // reconnect next time
    throw e
  }
}
