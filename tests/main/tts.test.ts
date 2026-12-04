import { describe, expect, it } from 'vitest'
import { escapeXml, neuralVoiceFor } from '../../src/main/tts'

describe('neural voice choice', () => {
  it('defaults to a female voice and switches by gender', () => {
    expect(neuralVoiceFor('Hello there', 'female')).toBe('en-IN-NeerjaNeural')
    expect(neuralVoiceFor('Hello there', 'male')).toBe('en-IN-PrabhatNeural')
  })
  it('uses Hindi voices for Devanagari and the Indian English voice for Hinglish', () => {
    expect(neuralVoiceFor('नमस्ते', 'female')).toBe('hi-IN-SwaraNeural')
    expect(neuralVoiceFor('नमस्ते', 'male')).toBe('hi-IN-MadhurNeural')
    expect(neuralVoiceFor('Aap kaise ho?', 'female')).toBe('en-IN-NeerjaNeural')
  })
  it('escapes XML', () => expect(escapeXml(`a<b>&"c'`)).toBe('a&lt;b&gt;&amp;&quot;c&apos;'))
})
