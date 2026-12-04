import { useEffect, useRef, useState, type ReactElement } from 'react'
import type { Item } from '@shared/types'
import { guard, useApp } from '../lib/store'
import { navigate } from '../lib/router'
import { ItemEditor } from '../components/ui'

export function Scan(): ReactElement {
  const video = useRef<HTMLVideoElement>(null)
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Item | null>(null)
  const [open, setOpen] = useState<Item | null>(null)
  const [cams, setCams] = useState<MediaDeviceInfo[]>([])
  const [cam, setCam] = useState('')

  const camOn = useApp((s) => s.settings?.cameraEnabled !== false)
  useEffect(() => () => stream?.getTracks().forEach((t) => t.stop()), [stream])
  // Turning the webcam feature off stops it straight away.
  useEffect(() => {
    if (!camOn && stream) {
      stream.getTracks().forEach((t) => t.stop())
      setStream(null)
    }
  }, [camOn, stream])

  const start = async (deviceId?: string): Promise<void> => {
    stream?.getTracks().forEach((t) => t.stop())
    const s = await guard(
      navigator.mediaDevices.getUserMedia({ video: deviceId ? { deviceId: { exact: deviceId }, width: 1920 } : { width: 1920, height: 1080 } })
    )
    if (!s) return
    setStream(s)
    if (video.current) video.current.srcObject = s
    const all = await navigator.mediaDevices.enumerateDevices()
    setCams(all.filter((d) => d.kind === 'videoinput'))
  }

  const snap = async (): Promise<void> => {
    const v = video.current
    if (!v) return
    const c = document.createElement('canvas')
    c.width = v.videoWidth
    c.height = v.videoHeight
    c.getContext('2d')!.drawImage(v, 0, 0)
    setBusy(true)
    const item = await guard(window.one.scan.image(c.toDataURL('image/jpeg', 0.92)))
    setBusy(false)
    if (item) setResult(item)
  }

  const fromFile = async (f: File): Promise<void> => {
    setBusy(true)
    const item = await guard(window.one.scan.file(window.one.filePath(f)))
    setBusy(false)
    if (item) setResult(item)
  }

  return (
    <div className="page">
      <h1>Scan</h1>
      <p className="sub">Hold a receipt, document, business card, whiteboard or handwritten note up to the webcam, or drop a photo/PDF. Ziko reads it and turns it into notes and tasks.</p>
      <div className="grid2">
        <div className="card">
          {stream ? (
            <>
              <video ref={video} className="cam" autoPlay playsInline muted />
              <div className="row" style={{ marginTop: 10 }}>
                <button className="btn primary" disabled={busy} onClick={() => void snap()}>
                  {busy ? 'Reading…' : '📸 Scan'}
                </button>
                {cams.length > 1 && (
                  <select
                    className="in"
                    value={cam}
                    onChange={(e) => {
                      setCam(e.target.value)
                      void start(e.target.value)
                    }}
                  >
                    {cams.map((c) => (
                      <option key={c.deviceId} value={c.deviceId}>
                        {c.label || 'Camera'}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  className="btn"
                  onClick={() => {
                    stream.getTracks().forEach((t) => t.stop())
                    setStream(null)
                  }}
                >
                  Stop camera
                </button>
              </div>
            </>
          ) : camOn ? (
            <button className="btn primary" onClick={() => void start()}>
              Start camera
            </button>
          ) : (
            <div className="empty">
              The webcam is switched off.
              <div style={{ marginTop: 8 }}>
                <button className="btn" onClick={() => navigate('/features')}>
                  Turn it on in Features
                </button>
              </div>
            </div>
          )}
        </div>
        <div
          className="card"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            const f = e.dataTransfer.files[0]
            if (f) void fromFile(f)
          }}
        >
          <h3>Or drop a photo / PDF here</h3>
          <input
            type="file"
            accept="image/*,.pdf"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void fromFile(f)
            }}
          />
          {busy && <p className="muted">Ziko is reading it…</p>}
          {result && (
            <div style={{ marginTop: 12 }}>
              <strong>{result.title}</strong>
              <p className="small" style={{ whiteSpace: 'pre-wrap', maxHeight: 220, overflow: 'auto' }}>
                {result.body}
              </p>
              <button className="btn" onClick={() => setOpen(result)}>
                Open note
              </button>
            </div>
          )}
        </div>
      </div>
      {open && <ItemEditor item={open} onClose={() => setOpen(null)} />}
    </div>
  )
}
