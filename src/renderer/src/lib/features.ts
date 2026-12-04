import type { Settings } from '@shared/types'
import { FEATURES, featureByKey, type FeatureKey } from '@shared/features'
import { guard, store, toast } from './store'
import { stopSpeaking } from '../voice/tts'

/** Turn one feature on or off. Takes effect immediately and is remembered. */
export async function setFeature(key: FeatureKey, on: boolean, quiet = false): Promise<void> {
  const prev = store.get().settings
  if (prev) store.set({ settings: { ...prev, [key]: on } }) // flip instantly, then confirm with the saved copy
  const saved = await guard(window.one.settings.set({ [key]: on } as Partial<Settings>))
  if (saved) {
    store.set({ settings: saved })
    if (!quiet) toast(`${featureByKey(key)?.label ?? key} is ${on ? 'on' : 'off'}`)
    if (key === 'voiceRepliesEnabled' && !on) stopSpeaking()
  } else if (prev) store.set({ settings: prev })
}

/** Switch off everything that listens, watches or acts for you, in one go. */
export async function pauseSensitive(): Promise<void> {
  const keys = FEATURES.filter((f) => f.sensitive || f.key === 'wakeWordEnabled' || f.key === 'cameraEnabled').map((f) => f.key)
  const patch = Object.fromEntries(keys.map((k) => [k, false])) as Partial<Settings>
  const saved = await guard(window.one.settings.set(patch))
  if (saved) {
    store.set({ settings: saved })
    stopSpeaking()
    toast('Mic, camera and computer control are off')
  }
}

export function applyTheme(theme: Settings['theme']): void {
  const dark = theme === 'system' ? !window.matchMedia('(prefers-color-scheme: light)').matches : theme === 'dark'
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
}
