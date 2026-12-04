import { describe, it, expect } from 'vitest'
import { isHindi, matchWakeWord, speakable, takeSentences } from '../../src/renderer/src/voice/text'
import { SpeechSegmenter } from '../../src/renderer/src/voice/segmenter'

describe('wake word', () => {
  it('hears "Hey Ziko" in the ways Whisper writes it', () => {
    expect(matchWakeWord('Hey Ziko.')).toBe('')
    expect(matchWakeWord('hey zico what is on my list today')).toBe('what is on my list today')
    expect(matchWakeWord('Hi, Jeeko!')).toBe('')
    expect(matchWakeWord('ok zeeko remind me')).toBe('remind me')
    expect(matchWakeWord('हे ज़ीको, आज क्या है?')).toBe('आज क्या है')
    expect(matchWakeWord('जीको')).toBe('')
  })
  it('ignores normal speech', () => {
    expect(matchWakeWord('I went to the zoo today')).toBeNull()
    expect(matchWakeWord('cookies are good')).toBeNull()
    expect(matchWakeWord('')).toBeNull()
  })
})

describe('speech text', () => {
  it('splits streamed text into sentences', () => {
    expect(takeSentences('Hello there. How are')).toEqual([['Hello there.'], 'How are'])
    expect(takeSentences('Version 3.5 is out! Yes')).toEqual([['Version 3.5 is out!'], 'Yes'])
    expect(takeSentences('ठीक है। चलो')).toEqual([['ठीक है।'], 'चलो'])
    expect(takeSentences('Line one\nLine two')).toEqual([['Line one'], 'Line two'])
  })
  it('strips markdown for TTS', () => {
    expect(speakable('**Bold** and `code` and [link](http://x)\n- item')).toBe('Bold and code and link item')
  })
  it('detects Hindi script', () => {
    expect(isHindi('नमस्ते')).toBe(true)
    expect(isHindi('namaste')).toBe(false)
  })
})

describe('voice activity segmenter', () => {
  const frame = (amp: number): Float32Array => Float32Array.from({ length: 512 }, (_, i) => amp * Math.sin(i / 3))
  it('cuts out one utterance between silences', () => {
    const seg = new SpeechSegmenter({ sampleRate: 16000, silenceMs: 300, minMs: 100 })
    let out: Float32Array | null = null
    for (let i = 0; i < 30; i++) seg.push(frame(0.001))
    for (let i = 0; i < 20; i++) out = seg.push(frame(0.3)) ?? out
    expect(seg.isSpeaking).toBe(true)
    for (let i = 0; i < 12 && !out; i++) out = seg.push(frame(0.001))
    expect(out).not.toBeNull()
    expect(out!.length).toBeGreaterThan(512 * 20)
    expect(seg.isSpeaking).toBe(false)
  })
  it('ignores short clicks', () => {
    const seg = new SpeechSegmenter({ sampleRate: 16000, silenceMs: 200, minMs: 500 })
    let out: Float32Array | null = null
    for (let i = 0; i < 4; i++) out = seg.push(frame(0.5)) ?? out
    for (let i = 0; i < 10; i++) out = seg.push(frame(0.0005)) ?? out
    expect(out).toBeNull()
  })
})

describe('wake word look-alikes', () => {
  const sayings = ['Hey Riko', 'Hey Piko.', 'hey viko', 'Hey Biko', 'hey Miko what time is it', 'Hey Tico', 'hey seeko', 'hey Giko', 'hi pico', 'Hey Rico!', 'रीको', 'पीको', 'हे वीको']
  it.each(sayings)('does not wake on %s', (t) => {
    expect(matchWakeWord(t)).toBeNull()
    expect(matchWakeWord(t, 'ziko', { strict: true })).toBeNull()
  })
  it('still wakes on real mis-hearings of Ziko', () => {
    for (const t of ['hey ziko', 'Hey Zico', 'hey Zeeko.', 'Hey Jiko', 'hi zeko', 'ok ziko what is up', 'Hey, Zee-ko']) expect(matchWakeWord(t)).not.toBeNull()
  })
  it('strict mode needs a greeting and a plain spelling', () => {
    expect(matchWakeWord('hey ziko', 'ziko', { strict: true })).toBe('')
    expect(matchWakeWord('ziko', 'ziko', { strict: true })).toBeNull()
    expect(matchWakeWord('hey zyko', 'ziko', { strict: true })).toBeNull()
    expect(matchWakeWord('hey ziko call mom', 'ziko', { strict: true })).toBe('call mom')
  })
})
