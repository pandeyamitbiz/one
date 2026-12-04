import type { ReactElement } from 'react'
import type { Settings } from '@shared/types'
import { guard, store, useApp } from '../lib/store'
import { applyTheme } from '../lib/features'
import { Icon } from './Icon'

const THEMES: { id: Settings['theme']; label: string; icon: string }[] = [
  { id: 'dark', label: 'Dark', icon: 'moon' },
  { id: 'light', label: 'Light', icon: 'sun' },
  { id: 'system', label: 'Match Windows', icon: 'settings' }
]

export function ThemePicker(): ReactElement {
  const theme = useApp((s) => s.settings?.theme ?? 'dark')
  const pick = async (t: Settings['theme']): Promise<void> => {
    applyTheme(t)
    const saved = await guard(window.one.settings.set({ theme: t }))
    if (saved) store.set({ settings: saved })
  }
  return (
    <div className="chips" role="radiogroup" aria-label="Theme">
      {THEMES.map((t) => (
        <button key={t.id} role="radio" aria-checked={theme === t.id} className={`chip theme-chip${theme === t.id ? ' on' : ''}`} onClick={() => void pick(t.id)}>
          <Icon name={t.icon} size={14} /> {t.label}
        </button>
      ))}
    </div>
  )
}
