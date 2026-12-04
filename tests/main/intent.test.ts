import { describe, it, expect } from 'vitest'
import { ComputerSessions, COMPUTER_STICKY_MS, needsComputer } from '../../src/main/intent'

describe('needsComputer', () => {
  it('only starts browser tools when asked', () => {
    expect(needsComputer('what do I have today?')).toBe(false)
    expect(needsComputer('check my calendar for tomorrow')).toBe(true)
    expect(needsComputer('open youtube.com')).toBe(true)
    expect(needsComputer('yes do it', 'Shall I click Save? Please tap Yes on the confirmation card')).toBe(true)
  })
  it('recognises the phrases that failed on the real laptop', () => {
    for (const t of ['on the chrome browser.', "do you see what's up open?", 'what is open right now', 'can you see my screen', 'look at my screen', 'take a screenshot', 'go to amazon', 'what tabs do I have'])
      expect(needsComputer(t), t).toBe(true)
  })
  it('keeps the tools on for follow-ups in a chat that already used them', () => {
    expect(needsComputer('Okay, it is on now.')).toBe(false)
    expect(needsComputer('Okay, it is on now.', '', true)).toBe(true)
    expect(needsComputer('and now?', '', true)).toBe(true)
  })
})

describe('ComputerSessions', () => {
  it('stays active for 30 minutes per chat, then lets go', () => {
    let t = 1000
    const c = new ComputerSessions(() => t)
    expect(c.active('a')).toBe(false)
    c.mark('a')
    expect(c.active('a')).toBe(true)
    expect(c.active('b')).toBe(false)
    t += COMPUTER_STICKY_MS - 1
    expect(c.active('a')).toBe(true)
    t += 2
    expect(c.active('a')).toBe(false)
  })
})
