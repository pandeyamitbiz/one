import { describe, expect, it } from 'vitest'
import { FEATURES, FEATURE_GROUPS, featureByKey } from '../../src/shared/features'
import { friendlyError } from '../../src/renderer/src/lib/store'
import { ICON_NAMES } from '../../src/renderer/src/components/Icon'
import { readFileSync } from 'node:fs'

describe('feature registry', () => {
  it('has unique keys, known groups and real icons', () => {
    expect(new Set(FEATURES.map((f) => f.key)).size).toBe(FEATURES.length)
    for (const f of FEATURES) {
      expect(FEATURE_GROUPS).toContain(f.group)
      expect(ICON_NAMES).toContain(f.icon)
      expect(f.help.length).toBeGreaterThan(10)
    }
    expect(featureByKey('computerEnabled')?.sensitive).toBe(true)
  })
  it('every feature has a default in the main process', () => {
    const src = readFileSync('src/main/index.ts', 'utf8')
    for (const f of FEATURES) expect(src).toMatch(new RegExp(`\\n  ${f.key}: (true|false)`))
  })
})

describe('friendlyError', () => {
  it('explains common failures kindly', () => {
    expect(friendlyError("Error invoking remote method 'x': Error: fetch failed")).toMatch(/internet/)
    expect(friendlyError('spawn claude ENOENT')).toMatch(/Claude Code/)
    expect(friendlyError('NotAllowedError: Permission denied')).toMatch(/Windows/)
    expect(friendlyError('Something odd')).toBe('Something odd')
  })
})
