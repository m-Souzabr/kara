/** Reference tones for the Coach exercises (issue #15): a soft, steady voice-like tone, no vibrato. */
import { getAudioContext } from '@/audio/engine'
import { midiToHz } from '@/pitch/notes'
import type { Tone } from './drills'

let active: OscillatorNode[] = []

/** Schedules the tones starting at AudioContext time `at`; returns when they end (ctx time). */
export function playTones(tones: Tone[], at: number, volume = 0.22): number {
  const ctx = getAudioContext()
  let end = at
  for (const tone of tones) {
    const start = at + tone.t
    const stop = start + tone.d
    const osc = ctx.createOscillator()
    const filter = ctx.createBiquadFilter()
    const gain = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(midiToHz(tone.midi), start)
    if (tone.to !== undefined) osc.frequency.exponentialRampToValueAtTime(midiToHz(tone.to), stop)
    let lfo: OscillatorNode | null = null
    if (tone.vibrato) {
      // Vibrato: a slow oscillator wobbling the pitch by ±depth cents.
      lfo = ctx.createOscillator()
      const depth = ctx.createGain()
      lfo.frequency.value = tone.vibrato.rate
      depth.gain.value = tone.vibrato.depth
      lfo.connect(depth).connect(osc.detune)
      lfo.start(start + 0.3)
      lfo.stop(stop)
    }
    filter.type = 'lowpass'
    filter.frequency.value = 2200
    gain.gain.setValueAtTime(0, start)
    gain.gain.linearRampToValueAtTime(volume, start + 0.03)
    gain.gain.setValueAtTime(volume, Math.max(start + 0.03, stop - 0.06))
    gain.gain.linearRampToValueAtTime(0, stop)
    osc.connect(filter).connect(gain).connect(ctx.destination)
    osc.start(start)
    osc.stop(stop + 0.02)
    osc.onended = () => {
      osc.disconnect()
      lfo?.disconnect()
      active = active.filter((o) => o !== osc)
    }
    active.push(osc)
    end = Math.max(end, stop)
  }
  return end
}

export function stopTones(): void {
  for (const o of active) {
    try {
      o.stop()
    } catch {
      /* not started */
    }
  }
  active = []
}
