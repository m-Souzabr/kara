/** Runs the Coach calibration in the browser (issue #15). The math lives in latency.ts. */
import { getAudioContext } from '@/audio/engine'
import { detectOnsets, heardTone, latencyFrom } from './latency'
import { startRecorder } from './recorder'

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const TONE_HZ = 880
export const CLICKS = 8
const CLICK_EVERY_S = 0.6

function slice(rec: { samples: Float32Array; sampleRate: number; startCtxTime: number }, from: number, to: number) {
  const a = Math.max(0, Math.round((from - rec.startCtxTime) * rec.sampleRate))
  const b = Math.max(a, Math.round((to - rec.startCtxTime) * rec.sampleRate))
  return rec.samples.subarray(a, Math.min(b, rec.samples.length))
}

/** Plays a tone while the singer stays silent: true when the microphone hears it (speakers, not headphones). */
export async function speakersHeard(): Promise<boolean> {
  const recorder = await startRecorder()
  const ctx = getAudioContext()
  await wait(700)
  const at = ctx.currentTime + 0.1
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.frequency.value = TONE_HZ
  gain.gain.value = 0.25
  osc.connect(gain).connect(ctx.destination)
  osc.start(at)
  osc.stop(at + 0.8)
  await wait(1200)
  const rec = recorder.stop()
  osc.disconnect()
  return heardTone(slice(rec, at + 0.25, at + 0.75), slice(rec, at - 0.55, at - 0.05), rec.sampleRate, TONE_HZ)
}

/** Clicks the singer claps along to; resolves with the round-trip latency in ms, or null. */
export async function measureLatency(onClick?: (n: number) => void): Promise<number | null> {
  const recorder = await startRecorder()
  const ctx = getAudioContext()
  const first = ctx.currentTime + 1.2
  const clicks = Array.from({ length: CLICKS }, (_, i) => first + i * CLICK_EVERY_S)
  for (const at of clicks) {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.frequency.value = 1500
    gain.gain.setValueAtTime(0.4, at)
    gain.gain.exponentialRampToValueAtTime(0.001, at + 0.05)
    osc.connect(gain).connect(ctx.destination)
    osc.start(at)
    osc.stop(at + 0.06)
  }
  const ticks = clicks.map((at, i) => setTimeout(() => onClick?.(i + 1), (at - ctx.currentTime) * 1000))
  await wait((clicks[clicks.length - 1] - ctx.currentTime + 1) * 1000)
  ticks.forEach(clearTimeout)
  const rec = recorder.stop()
  const onsets = detectOnsets(rec.samples, rec.sampleRate).map((o) => o + rec.startCtxTime)
  const latency = latencyFrom(clicks, onsets)
  return latency === null ? null : Math.round(latency * 1000)
}
