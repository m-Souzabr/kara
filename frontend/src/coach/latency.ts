/**
 * Coach calibration math (issue #15), pure and tested.
 *
 * Round-trip latency: clicks are played at known AudioContext times; the singer claps (or says "tá")
 * on each click as heard in the headphones. A sound for scheduled time T reaches the recording at
 * T + output latency + input latency, so the median clap delay is the round trip to subtract.
 *
 * Headphone check: a tone is played while the singer stays silent; if the microphone hears it, the
 * sound is coming from speakers and would pollute the analysis.
 */

export interface Calibration {
  latencyMs: number
  headphones: boolean
  at: string
}

const KEY = 'kara.coach.calibration'

export function loadCalibration(): Calibration | null {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Calibration | null
    return raw && Number.isFinite(raw.latencyMs) ? raw : null
  } catch {
    return null
  }
}

export function saveCalibration(c: Calibration): void {
  localStorage.setItem(KEY, JSON.stringify(c))
}

/** Times (s, relative to samples[0]) where the level jumps up after at least `quietS` of quiet. */
export function detectOnsets(samples: Float32Array, rate: number, quietS = 0.15): number[] {
  const hop = Math.max(1, Math.round(rate * 0.005))
  const env: number[] = []
  for (let i = 0; i + hop <= samples.length; i += hop) {
    let peak = 0
    for (let j = i; j < i + hop; j++) peak = Math.max(peak, Math.abs(samples[j]))
    env.push(peak)
  }
  const sorted = [...env].sort((a, b) => a - b)
  const floor = sorted[Math.floor(sorted.length * 0.5)] ?? 0
  const top = sorted[Math.floor(sorted.length * 0.995)] ?? 0
  if (top < 0.02 || top < floor * 4) return []
  const threshold = floor + (top - floor) * 0.3
  const quietFrames = Math.round(quietS / (hop / rate))
  const out: number[] = []
  let quiet = quietFrames
  for (let k = 0; k < env.length; k++) {
    if (env[k] >= threshold && quiet >= quietFrames) {
      out.push((k * hop) / rate)
      quiet = 0
    } else if (env[k] < threshold * 0.5) {
      quiet++
    } else {
      quiet = 0
    }
  }
  return out
}

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/**
 * Round-trip latency (s) from click times and detected onsets (same clock), or null when the
 * claps were too few or too scattered to trust.
 */
export function latencyFrom(clicks: number[], onsets: number[]): number | null {
  const delays: number[] = []
  for (const c of clicks) {
    const hit = onsets.find((o) => o >= c - 0.15 && o <= c + 0.6)
    if (hit !== undefined) delays.push(hit - c)
  }
  if (delays.length < Math.max(4, Math.ceil(clicks.length * 0.6))) return null
  const m = median(delays)
  const spread = median(delays.map((d) => Math.abs(d - m)))
  return spread <= 0.06 ? m : null
}

/** Energy of one frequency (Goertzel), normalised by length. */
export function toneEnergy(samples: Float32Array, rate: number, hz: number): number {
  const w = (2 * Math.PI * hz) / rate
  const coeff = 2 * Math.cos(w)
  let s1 = 0
  let s2 = 0
  for (const x of samples) {
    const s0 = x + coeff * s1 - s2
    s2 = s1
    s1 = s0
  }
  return Math.max(0, s1 * s1 + s2 * s2 - coeff * s1 * s2) / Math.max(1, samples.length) ** 2
}

/** Whether the microphone heard the test tone clearly above the silence around it. */
export function heardTone(during: Float32Array, silence: Float32Array, rate: number, hz: number): boolean {
  const tone = toneEnergy(during, rate, hz)
  const base = toneEnergy(silence, rate, hz)
  return tone > 1e-7 && tone > base * 20
}
