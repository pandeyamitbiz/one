/**
 * Tiny offline speech fingerprint: MFCC features plus open-ended DTW.
 * Used to tell "Hey Ziko" in Amit's voice apart from "Hey Riko / Piko / Viko".
 * Pure TypeScript, no model downloads, tested.
 */

const SR = 16000
const FRAME = 400 // 25 ms
const HOP = 160 // 10 ms
const NFFT = 512
const NMEL = 26
export const NCOEF = 12 // c1..c12 (c0 = loudness, dropped)

export type Mfcc = number[][]

function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      ;[re[i], re[j]] = [re[j], re[i]]
      ;[im[i], im[j]] = [im[j], im[i]]
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len
    const wr = Math.cos(ang)
    const wi = Math.sin(ang)
    for (let i = 0; i < n; i += len) {
      let cr = 1
      let ci = 0
      for (let k = 0; k < len / 2; k++) {
        const a = i + k
        const b = a + len / 2
        const tr = re[b] * cr - im[b] * ci
        const ti = re[b] * ci + im[b] * cr
        re[b] = re[a] - tr
        im[b] = im[a] - ti
        re[a] += tr
        im[a] += ti
        const nr = cr * wr - ci * wi
        ci = cr * wi + ci * wr
        cr = nr
      }
    }
  }
}

const mel = (hz: number): number => 2595 * Math.log10(1 + hz / 700)
const unmel = (m: number): number => 700 * (10 ** (m / 2595) - 1)

let bank: Float64Array[] | null = null
function melBank(): Float64Array[] {
  if (bank) return bank
  const pts = Array.from({ length: NMEL + 2 }, (_, i) => unmel(mel(80) + ((mel(7600) - mel(80)) * i) / (NMEL + 1)))
  const bins = pts.map((f) => Math.floor(((NFFT + 1) * f) / SR))
  bank = []
  for (let m = 1; m <= NMEL; m++) {
    const f = new Float64Array(NFFT / 2 + 1)
    for (let k = bins[m - 1]; k < bins[m]; k++) f[k] = (k - bins[m - 1]) / Math.max(1, bins[m] - bins[m - 1])
    for (let k = bins[m]; k < bins[m + 1]; k++) f[k] = (bins[m + 1] - k) / Math.max(1, bins[m + 1] - bins[m])
    bank.push(f)
  }
  return bank
}

/** Cut silence from both ends (keeps a little padding). */
export function trimSilence(audio: Float32Array): Float32Array {
  const n = Math.floor(audio.length / HOP)
  if (n < 4) return audio
  const e: number[] = []
  for (let i = 0; i < n; i++) {
    let s = 0
    for (let j = i * HOP; j < (i + 1) * HOP; j++) s += audio[j] * audio[j]
    e.push(Math.sqrt(s / HOP))
  }
  const peak = Math.max(...e)
  if (peak < 0.003) return audio
  const thr = peak * 0.12
  let a = e.findIndex((v) => v > thr)
  let b = e.length - 1
  while (b > a && e[b] <= thr) b--
  a = Math.max(0, a - 3)
  b = Math.min(n - 1, b + 3)
  return audio.slice(a * HOP, (b + 1) * HOP)
}

/** Mean/variance-normalised MFCC frames of the speech in `audio` (16 kHz mono). */
export function mfcc(audio: Float32Array): Mfcc {
  const x = trimSilence(audio)
  const filters = melBank()
  const out: Mfcc = []
  const re = new Float64Array(NFFT)
  const im = new Float64Array(NFFT)
  for (let start = 0; start + FRAME <= x.length; start += HOP) {
    re.fill(0)
    im.fill(0)
    let prev = 0
    for (let i = 0; i < FRAME; i++) {
      const s = x[start + i] - 0.97 * prev // pre-emphasis
      prev = x[start + i]
      re[i] = s * (0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (FRAME - 1)))
    }
    fft(re, im)
    const logm = filters.map((f) => {
      let s = 0
      for (let k = 0; k <= NFFT / 2; k++) s += f[k] * (re[k] * re[k] + im[k] * im[k])
      return Math.log(s + 1e-8)
    })
    const c: number[] = []
    for (let k = 1; k <= NCOEF; k++) {
      let s = 0
      for (let m = 0; m < NMEL; m++) s += logm[m] * Math.cos((Math.PI * k * (m + 0.5)) / NMEL)
      c.push(s)
    }
    out.push(c)
  }
  if (!out.length) return out
  // Normalising removes mic and room colouring. Only the first ~0.8 s counts for the statistics, so words
  // that follow the wake phrase ("Hey Ziko what's the weather") do not change how the phrase itself looks.
  const head = out.slice(0, 80)
  for (let k = 0; k < NCOEF; k++) {
    const mean = head.reduce((a, f) => a + f[k], 0) / head.length
    const sd = Math.sqrt(head.reduce((a, f) => a + (f[k] - mean) ** 2, 0) / head.length) || 1
    for (const f of out) f[k] = Math.round(((f[k] - mean) / sd) * 100) / 100
  }
  return out
}

/**
 * DTW distance of a whole template against the START of a query. The query may run on into extra words
 * ("Hey Ziko what's the weather"), so the end of the alignment is free. Lower is more alike.
 */
export function dtwPrefix(template: Mfcc, query: Mfcc): number {
  const n = template.length
  const m = query.length
  if (n < 5 || m < 5) return Infinity
  const d = (a: number[], b: number[]): number => {
    let s = 0
    for (let k = 0; k < a.length; k++) s += (a[k] - b[k]) ** 2
    return Math.sqrt(s)
  }
  let prev = new Float64Array(m).fill(Infinity)
  prev[0] = d(template[0], query[0])
  for (let j = 1; j < m; j++) prev[j] = prev[j - 1] + d(template[0], query[j])
  for (let i = 1; i < n; i++) {
    const cur = new Float64Array(m).fill(Infinity)
    cur[0] = prev[0] + d(template[i], query[0])
    for (let j = 1; j < m; j++) {
      cur[j] = d(template[i], query[j]) + Math.min(prev[j], prev[j - 1], cur[j - 1])
    }
    prev = cur
  }
  // the query part used must not be absurdly longer than the template
  let best = Infinity
  for (let j = 0; j < Math.min(m, Math.ceil(n * 1.8)); j++) best = Math.min(best, prev[j])
  return best / n
}
