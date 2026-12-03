import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import type { ZikoState } from '@shared/types'
import { lookFor, motionAt, superellipse, type Expr, type Hat, type Mood, type Motion } from './model'

const EYE = '#49E6FF'
const ANTENNA = '#FF5C8A'

interface Props {
  state?: ZikoState
  size?: number
  mood?: Mood | null
  /** Override the automatic look (used by the gallery). */
  expr?: Expr
  motion?: Motion
  hat?: Hat
  /** 0..1 live voice level; makes the antenna/mouth react while listening or speaking */
  level?: number
  title?: string
}

const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

function star(cx: number, cy: number, r: number): string {
  const p: string[] = []
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 ? r * 0.45 : r
    const a = (Math.PI / 5) * i - Math.PI / 2
    p.push(`${(cx + rr * Math.cos(a)).toFixed(1)},${(cy + rr * Math.sin(a)).toFixed(1)}`)
  }
  return `M${p.join('L')}Z`
}

function heart(cx: number, cy: number, s: number): string {
  return `M${cx},${cy + s * 0.9} C${cx - s * 1.6},${cy - s * 0.1} ${cx - s * 0.7},${cy - s * 1.3} ${cx},${cy - s * 0.35} C${cx + s * 0.7},${cy - s * 1.3} ${cx + s * 1.6},${cy - s * 0.1} ${cx},${cy + s * 0.9}Z`
}

function spiral(cx: number, cy: number, r: number, phase: number): string {
  let d = ''
  for (let i = 0; i <= 40; i++) {
    const a = (i / 40) * Math.PI * 4 + phase
    const rr = (i / 40) * r
    d += `${i ? 'L' : 'M'}${(cx + rr * Math.cos(a)).toFixed(1)},${(cy + rr * Math.sin(a)).toFixed(1)}`
  }
  return d
}

function Eyes({ expr, t, blink, px, py }: { expr: Expr; t: number; blink: number; px: number; py: number }): ReactElement {
  const L = 78 + px
  const R = 122 + px
  const Y = 112 + py
  const s = { stroke: EYE, strokeWidth: 5, strokeLinecap: 'round' as const, fill: 'none' }
  const pill = (x: number, h = 22): ReactElement => (
    <rect x={x - 7} y={Y - h / 2 + (h * blink) / 2} width={14} height={Math.max(3, h * (1 - blink))} rx={7} fill={EYE} />
  )
  switch (expr) {
    case 'idle':
      return <>{pill(L)}{pill(R)}</>
    case 'happy':
      return (
        <>
          <path d={`M${L - 10},${Y + 4} Q${L},${Y - 10} ${L + 10},${Y + 4}`} {...s} />
          <path d={`M${R - 10},${Y + 4} Q${R},${Y - 10} ${R + 10},${Y + 4}`} {...s} />
        </>
      )
    case 'love': {
      const k = 9 + Math.sin(t * 6) * 1.2
      return (
        <>
          <path d={heart(L, Y, k)} fill={ANTENNA} />
          <path d={heart(R, Y, k)} fill={ANTENNA} />
        </>
      )
    }
    case 'wow':
      return (
        <>
          <circle cx={L} cy={Y} r={11} {...s} />
          <circle cx={R} cy={Y} r={11} {...s} />
          <circle cx={L} cy={Y} r={4} fill={EYE} />
          <circle cx={R} cy={Y} r={4} fill={EYE} />
        </>
      )
    case 'sleepy':
      return (
        <>
          <path d={`M${L - 10},${Y + 2} Q${L},${Y + 8} ${L + 10},${Y + 2}`} {...s} />
          <path d={`M${R - 10},${Y + 2} Q${R},${Y + 8} ${R + 10},${Y + 2}`} {...s} />
        </>
      )
    case 'think':
      return (
        <>
          <rect x={L - 7} y={Y - 14} width={14} height={14} rx={7} fill={EYE} />
          <rect x={R - 5} y={Y - 16} width={10} height={10} rx={5} fill={EYE} />
          <path d={`M${R - 12},${Y + 8} L${R + 6},${Y + 4}`} {...s} strokeWidth={3} />
        </>
      )
    case 'error':
      return (
        <>
          <path d={`M${L - 8},${Y - 8} L${L + 8},${Y + 8} M${L + 8},${Y - 8} L${L - 8},${Y + 8}`} {...s} stroke="#FF6B6B" />
          <path d={`M${R - 8},${Y - 8} L${R + 8},${Y + 8} M${R + 8},${Y - 8} L${R - 8},${Y + 8}`} {...s} stroke="#FF6B6B" />
        </>
      )
    case 'dizzy':
      return (
        <>
          <path d={spiral(L, Y, 11, t * 5)} {...s} strokeWidth={3} />
          <path d={spiral(R, Y, 11, t * 5)} {...s} strokeWidth={3} />
        </>
      )
    case 'angry':
      return (
        <>
          <path d={`M${L - 10},${Y - 6} L${L + 10},${Y + 2} L${L + 8},${Y + 9} L${L - 8},${Y + 9}Z`} fill={EYE} />
          <path d={`M${R + 10},${Y - 6} L${R - 10},${Y + 2} L${R - 8},${Y + 9} L${R + 8},${Y + 9}Z`} fill={EYE} />
        </>
      )
    case 'wink':
      return (
        <>
          {pill(L)}
          <path d={`M${R - 10},${Y + 2} Q${R},${Y - 8} ${R + 10},${Y + 2}`} {...s} />
        </>
      )
    case 'star':
      return (
        <>
          <path d={star(L, Y, 12 + Math.sin(t * 5))} fill="#FFD166" />
          <path d={star(R, Y, 12 + Math.sin(t * 5))} fill="#FFD166" />
        </>
      )
    case 'loading':
      return (
        <>
          {[0, 1, 2].map((i) => (
            <circle key={i} cx={86 + i * 14 + px} cy={Y - Math.max(0, Math.sin(t * 6 - i * 0.8)) * 6} r={5} fill={EYE} />
          ))}
        </>
      )
    case 'success':
      return <path d={`M${84 + px},${Y} L${96 + px},${Y + 11} L${118 + px},${Y - 11}`} {...s} strokeWidth={7} stroke="#7CFFB2" />
    case 'cry':
      return (
        <>
          <path d={`M${L - 10},${Y} Q${L},${Y - 7} ${L + 10},${Y}`} {...s} />
          <path d={`M${R - 10},${Y} Q${R},${Y - 7} ${R + 10},${Y}`} {...s} />
          <path d={`M${L + 4},${Y + 6 + ((t * 18) % 12)} q3,5 0,7 q-3,-2 0,-7Z`} fill={EYE} opacity={0.85} />
        </>
      )
    case 'meh':
      return (
        <>
          <path d={`M${L - 10},${Y} L${L + 10},${Y}`} {...s} />
          <path d={`M${R - 10},${Y} L${R + 10},${Y}`} {...s} />
        </>
      )
    case 'focus':
      return (
        <>
          <rect x={L - 10} y={Y - 4} width={20} height={8} rx={4} fill={EYE} />
          <rect x={R - 10} y={Y - 4} width={20} height={8} rx={4} fill={EYE} />
        </>
      )
  }
}

function HatSvg({ hat }: { hat: Hat }): ReactElement | null {
  switch (hat) {
    case 'party':
      return (
        <g>
          <path d="M78,62 L100,8 L122,62Z" fill="#9B5DE5" />
          <path d="M84,48 L116,48 M89,34 L111,34" stroke="#FFD166" strokeWidth={5} />
          <circle cx={100} cy={8} r={7} fill="#FFD166" />
        </g>
      )
    case 'grad':
      return (
        <g>
          <rect x={74} y={44} width={52} height={18} rx={4} fill="#1f2430" />
          <path d="M56,44 L100,28 L144,44 L100,58Z" fill="#2b3242" />
          <path d="M132,42 L138,64" stroke="#FFD166" strokeWidth={3} />
          <circle cx={138} cy={66} r={4} fill="#FFD166" />
        </g>
      )
    case 'phones':
      return (
        <g>
          <path d="M34,108 Q34,40 100,40 Q166,40 166,108" fill="none" stroke="#2b3242" strokeWidth={9} />
          <rect x={22} y={96} width={20} height={34} rx={9} fill="#2b3242" />
          <rect x={158} y={96} width={20} height={34} rx={9} fill="#2b3242" />
          <rect x={26} y={102} width={6} height={22} rx={3} fill={EYE} opacity={0.7} />
          <rect x={168} y={102} width={6} height={22} rx={3} fill={EYE} opacity={0.7} />
        </g>
      )
    case 'crown':
      return (
        <g>
          <path d="M70,64 L74,30 L88,48 L100,24 L112,48 L126,30 L130,64Z" fill="#FFD166" />
          <circle cx={100} cy={46} r={4} fill={ANTENNA} />
        </g>
      )
    case 'beanie':
      return (
        <g>
          <path d="M50,72 Q52,26 100,24 Q148,26 150,72Z" fill="#3A86FF" />
          <rect x={48} y={62} width={104} height={14} rx={7} fill="#2f6fd6" />
          <circle cx={100} cy={20} r={9} fill="#e9eefc" />
        </g>
      )
    case 'chef':
      return (
        <g>
          <rect x={70} y={44} width={60} height={20} rx={4} fill="#fff" stroke="#d9d9d9" />
          <circle cx={80} cy={34} r={15} fill="#fff" />
          <circle cx={100} cy={26} r={18} fill="#fff" />
          <circle cx={120} cy={34} r={15} fill="#fff" />
        </g>
      )
    default:
      return null
  }
}

/** Ziko, One's robot mascot. Animations are chosen automatically from `state` and `mood`. */
export function Ziko({ state = 'idle', size = 160, mood = null, expr, motion, hat, level = 0, title }: Props): ReactElement {
  const [t, setT] = useState(0)
  const [blink, setBlink] = useState(0)
  const [eye, setEye] = useState({ x: 0, y: 0 })
  const svgRef = useRef<SVGSVGElement>(null)
  const start = useRef(performance.now())
  const motionStart = useRef(performance.now())
  const reduced = useMemo(prefersReducedMotion, [])

  const look = lookFor(state, mood, new Date().getHours())
  const e = expr ?? look.expr
  const m = motion ?? look.motion
  const h = hat ?? look.hat ?? 'none'

  useEffect(() => {
    motionStart.current = performance.now()
  }, [m, state])

  // animation clock
  useEffect(() => {
    if (reduced) return
    let raf = 0
    const loop = (): void => {
      setT((performance.now() - start.current) / 1000)
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [reduced])

  // random blinks every 2-4 s
  useEffect(() => {
    let alive = true
    let timer: ReturnType<typeof setTimeout>
    const schedule = (): void => {
      timer = setTimeout(() => {
        if (!alive) return
        setBlink(1)
        setTimeout(() => alive && setBlink(0), 130)
        schedule()
      }, 2000 + Math.random() * 2000)
    }
    schedule()
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [])

  // eyes follow the mouse
  useEffect(() => {
    const onMove = (ev: MouseEvent): void => {
      const r = svgRef.current?.getBoundingClientRect()
      if (!r) return
      const dx = ev.clientX - (r.left + r.width / 2)
      const dy = ev.clientY - (r.top + r.height / 2)
      const d = Math.hypot(dx, dy) || 1
      const k = Math.min(1, d / 400)
      setEye({ x: (dx / d) * 5 * k, y: (dy / d) * 3.5 * k })
    }
    window.addEventListener('mousemove', onMove)
    return () => window.removeEventListener('mousemove', onMove)
  }, [])

  const mt = reduced ? 0 : (performance.now() - motionStart.current) / 1000
  const mo = reduced ? { jy: 0, rot: 0, sx: 1, sy: 1, tx: 0 } : motionAt(m, mt)
  const glow = reduced ? 0.8 : 0.55 + 0.45 * Math.sin(t * Math.PI * 2 * look.glowHz) * 0.5 + 0.25 + level * 0.6
  const shadowScale = Math.max(0.45, 1 - mo.jy / 60)
  const ids = useMemo(() => Math.random().toString(36).slice(2, 8), [])

  return (
    <svg
      ref={svgRef}
      viewBox="0 0 200 230"
      width={size}
      height={(size * 230) / 200}
      role="img"
      aria-label={title ?? `Ziko is ${state}`}
      style={{ overflow: 'visible' }}
    >
      <defs>
        <radialGradient id={`body-${ids}`} cx="35%" cy="30%" r="80%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="70%" stopColor="#ECE8E1" />
          <stop offset="100%" stopColor="#CFC8BE" />
        </radialGradient>
        <filter id={`glow-${ids}`} x="-100%" y="-100%" width="300%" height="300%">
          <feGaussianBlur stdDeviation="4" />
        </filter>
      </defs>
      <ellipse cx={100 + mo.tx} cy={210} rx={54 * shadowScale} ry={8 * shadowScale} fill="#000" opacity={0.25 * shadowScale} />
      <g transform={`translate(${100 + mo.tx},${200 - mo.jy}) rotate(${mo.rot}) scale(${mo.sx},${mo.sy}) translate(-100,-200)`}>
        {/* antenna */}
        <line x1={100} y1={62} x2={100} y2={36} stroke="#9aa3b2" strokeWidth={5} strokeLinecap="round" />
        <circle cx={100} cy={30} r={12} fill={ANTENNA} opacity={Math.min(1, glow) * 0.7} filter={`url(#glow-${ids})`} />
        <circle cx={100} cy={30} r={7.5} fill={ANTENNA} />
        <circle cx={97.5} cy={27.5} r={2.4} fill="#fff" opacity={0.8} />
        {/* side ears */}
        <rect x={24} y={104} width={14} height={28} rx={6} fill="#C9C2B8" />
        <rect x={162} y={104} width={14} height={28} rx={6} fill="#C9C2B8" />
        {/* body */}
        <path d={superellipse(100, 128, 70, 66, 3.2)} fill={`url(#body-${ids})`} stroke="#b9b1a6" strokeWidth={1.5} />
        <ellipse cx={70} cy={88} rx={18} ry={9} fill="#fff" opacity={0.55} transform="rotate(-25 70 88)" />
        {/* visor */}
        <path d={superellipse(100, 114, 54, 34, 4)} fill="#14161c" />
        <path d={superellipse(100, 114, 54, 34, 4)} fill="none" stroke="#2a2f3a" strokeWidth={2} />
        <g filter={undefined}>
          <Eyes expr={e} t={t} blink={e === 'idle' ? blink : 0} px={eye.x} py={eye.y} />
        </g>
        {look.mouth && state === 'speaking' && (
          <rect
            x={90}
            y={133}
            width={20}
            height={2 + Math.abs(Math.sin(t * 14)) * 6 * (0.4 + level)}
            rx={2}
            fill={EYE}
            opacity={0.9}
          />
        )}
        {/* chest light */}
        <circle cx={100} cy={170} r={5} fill={EYE} opacity={0.35 + 0.3 * Math.sin(t * 2)} />
        <HatSvg hat={h} />
        {e === 'sleepy' && m === 'sleep' && (
          <text x={140} y={60 - ((t * 8) % 20)} fill="#9aa3b2" fontSize={16} fontWeight={700} opacity={0.8}>
            z
          </text>
        )}
      </g>
    </svg>
  )
}
