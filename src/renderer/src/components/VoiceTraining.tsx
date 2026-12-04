import { useState, type ReactElement } from 'react'
import { voice } from '../voice/controller'
import { mfcc } from '../voice/features'
import {
  DEFAULT_SENSITIVITY,
  MIN_POSITIVES,
  emptyProfile,
  isTrained,
  loadProfile,
  loadSensitivity,
  resetWake,
  saveProfile,
  saveSensitivity,
  type WakeProfile
} from '../voice/wakeProfile'
import { toast } from '../lib/store'

const POSITIVE_GOAL = 5
const NEGATIVE_GOAL = 6

type Step = 'idle' | 'ziko' | 'lookalikes'

/** Settings card: sensitivity slider, "Teach Ziko my voice", test, reset. */
export function VoiceTraining(): ReactElement {
  const [profile, setProfile] = useState<WakeProfile>(() => loadProfile() ?? emptyProfile())
  const [sens, setSens] = useState(loadSensitivity)
  const [step, setStep] = useState<Step>('idle')
  const [busy, setBusy] = useState(false)
  const [heard, setHeard] = useState('')
  const [testResult, setTestResult] = useState('')
  const trained = isTrained(profile)

  const update = (p: WakeProfile): void => {
    setProfile(p)
    saveProfile(p)
  }

  const record = async (kind: 'positives' | 'negatives'): Promise<void> => {
    setBusy(true)
    setHeard('')
    const r = await voice.recordSample()
    setBusy(false)
    if (!r) return toast('I did not hear anything. Try again, a little closer to the mic.', 'error')
    const features = mfcc(r.audio)
    if (features.length < 12) return toast('That was too short. Say the whole phrase.', 'error')
    setHeard(r.text || '(nothing recognised)')
    update({ ...profile, [kind]: [...profile[kind], { features, text: r.text }] })
  }

  const test = async (): Promise<void> => {
    setBusy(true)
    setTestResult('')
    const r = await voice.recordSample()
    setBusy(false)
    if (!r) return setTestResult('Nothing heard. Try again.')
    const { heard: said, verdict } = voice.check(r.audio, r.text)
    const woke = said && verdict.accepted
    const why = !said ? 'it did not sound like "Ziko" to the speech recogniser' : verdict.reason === 'closer-to-lookalike' ? 'it sounded closer to a look-alike you taught it to ignore' : verdict.reason === 'too-different' ? 'it did not sound like your "Hey Ziko"' : ''
    setTestResult(`Heard "${r.text}". ${woke ? 'Ziko WOULD wake up.' : `Ziko would NOT wake up: ${why}.`}`)
  }

  const positives = profile.positives.length
  const negatives = profile.negatives.length

  return (
    <div style={{ marginTop: 12 }}>
      <label className="field">
        Wake word strictness: {sens < 0.3 ? 'strict' : sens > 0.7 ? 'loose' : 'balanced'}
        <input
          type="range"
          min={0}
          max={100}
          value={Math.round(sens * 100)}
          onChange={(e) => {
            const v = Number(e.target.value) / 100
            setSens(v)
            saveSensitivity(v)
          }}
        />
        <span className="small muted">
          Strict: fewest false wakes (Riko, Piko, Viko), you may need to say it clearly. Loose: catches it easily but may wake by mistake.
        </span>
      </label>

      {step === 'idle' && (
        <div className="row" style={{ marginTop: 8, flexWrap: 'wrap' }}>
          <button className="btn" onClick={() => setStep('ziko')}>
            {trained ? 'Teach Ziko my voice again' : 'Teach Ziko my voice'}
          </button>
          {trained && (
            <button className="btn" disabled={busy} onClick={() => void test()}>
              {busy ? 'Listening…' : 'Test it: say something'}
            </button>
          )}
          {(positives > 0 || negatives > 0 || sens !== DEFAULT_SENSITIVITY) && (
            <button
              className="btn"
              onClick={() => {
                resetWake()
                setProfile(emptyProfile())
                setSens(DEFAULT_SENSITIVITY)
                setTestResult('')
                toast('Voice lessons cleared. Wake word is back to the default.')
              }}
            >
              Reset
            </button>
          )}
          <span className="small muted">
            {trained ? `Trained: ${positives} “Hey Ziko” and ${negatives} look-alike recordings.` : 'Not trained yet: any voice that sounds like “Ziko” can wake it.'}
          </span>
        </div>
      )}
      {testResult && <p className="small">{testResult}</p>}

      {step === 'ziko' && (
        <div className="card" style={{ marginTop: 8 }}>
          <h3>
            Step 1 of 2: say “Hey Ziko” ({positives}/{POSITIVE_GOAL})
          </h3>
          <p className="small muted">Press Record, then say “Hey Ziko” in your normal voice. Repeat {POSITIVE_GOAL} times, a bit differently each time (closer, further, faster).</p>
          <div className="row">
            <button className="btn primary" disabled={busy} onClick={() => void record('positives')}>
              {busy ? 'Listening… say it now' : 'Record'}
            </button>
            <button className="btn" disabled={busy || positives < MIN_POSITIVES} onClick={() => setStep('lookalikes')}>
              {positives >= POSITIVE_GOAL ? 'Next' : positives >= MIN_POSITIVES ? 'Next (more is better)' : `Need ${MIN_POSITIVES - positives} more`}
            </button>
            <button className="btn" disabled={busy} onClick={() => update({ ...profile, positives: [] })}>
              Start over
            </button>
          </div>
          {heard && <p className="small muted">Ziko understood: “{heard}”</p>}
        </div>
      )}

      {step === 'lookalikes' && (
        <div className="card" style={{ marginTop: 8 }}>
          <h3>
            Step 2 of 2: say the look-alikes ({negatives}/{NEGATIVE_GOAL})
          </h3>
          <p className="small muted">
            These should NOT wake Ziko. Press Record and say “Hey Riko”, then “Hey Piko”, then “Hey Viko”, and a couple of others that fool it. You can skip this, but it makes Ziko a lot stricter.
          </p>
          <div className="row">
            <button className="btn primary" disabled={busy} onClick={() => void record('negatives')}>
              {busy ? 'Listening… say it now' : 'Record'}
            </button>
            <button
              className="btn"
              disabled={busy}
              onClick={() => {
                setStep('idle')
                setHeard('')
                toast('Done. Ziko now listens for your voice. Try “Test it”.')
              }}
            >
              Finish
            </button>
            <button className="btn" disabled={busy} onClick={() => update({ ...profile, negatives: [] })}>
              Clear look-alikes
            </button>
          </div>
          {heard && <p className="small muted">Ziko understood: “{heard}”</p>}
        </div>
      )}
    </div>
  )
}
