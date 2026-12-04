import type { ReactElement } from 'react'
import type { FeatureKey } from '@shared/features'
import { featureByKey } from '@shared/features'
import { useApp } from '../lib/store'
import { setFeature } from '../lib/features'
import { Icon } from './Icon'

const QUICK: FeatureKey[] = ['wakeWordEnabled', 'voiceRepliesEnabled', 'computerEnabled', 'cameraEnabled', 'notificationsEnabled']

/** One-tap switches for the features people flip most, with live status (the mic pulses while Ziko is listening). */
export function QuickToggles(): ReactElement | null {
  const s = useApp((x) => x.settings)
  const mode = useApp((x) => x.voiceMode)
  const control = useApp((x) => x.ziko === 'working')
  if (!s) return null
  return (
    <div className="quick" role="group" aria-label="Quick feature switches">
      {QUICK.map((k) => {
        const f = featureByKey(k)!
        const on = s[k]
        const live = (k === 'wakeWordEnabled' && on && (mode === 'listening' || mode === 'waiting')) || (k === 'computerEnabled' && on && control)
        return (
          <button
            key={k}
            className={`quick-btn${on ? ' on' : ''}${live ? ' live' : ''}`}
            aria-pressed={on}
            title={`${f.label}: ${on ? 'on' : 'off'}. Click to turn ${on ? 'off' : 'on'}.`}
            aria-label={`${f.label}: ${on ? 'on' : 'off'}`}
            onClick={() => void setFeature(k, !on)}
          >
            <Icon name={f.icon} size={16} />
            {!on && <span className="slash" />}
          </button>
        )
      })}
    </div>
  )
}
