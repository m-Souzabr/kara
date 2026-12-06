/**
 * Web Audio engine (plan section 9).
 *
 * One AudioContext for the whole app. Per song: 4 stem buffers -> per-stem gain
 * -> master gain -> [optional pitch node] -> destination. All sources start in
 * the same call with the same `when`, so stems never drift. Pause/resume use
 * context.suspend()/resume(), which freezes currentTime for every source.
 */
import { SoundTouchNode } from '@soundtouchjs/audio-worklet'
import processorUrl from '@soundtouchjs/audio-worklet/processor?url'
import type { StemName } from '@/api/songs'
import { stemUrl } from '@/api/songs'

export const STEMS: StemName[] = ['vocals', 'drums', 'bass', 'other']
export type StemBuffers = Record<StemName, AudioBuffer>

export interface LoadedSong {
  id: string
  buffers: StemBuffers
  duration: number
}

let sharedContext: AudioContext | null = null

export function getAudioContext(): AudioContext {
  sharedContext ??= new AudioContext({ latencyHint: 'playback' })
  return sharedContext
}

/** Short smoothing so volume changes never click. */
/** Extra delay of the SoundTouch worklet (its sequence/overlap buffering), approximately. */
const PITCH_SHIFT_LATENCY_S = 0.1
const GAIN_SMOOTHING_S = 0.02

export async function loadSongBuffers(id: string, onProgress?: (done: number, total: number) => void): Promise<LoadedSong> {
  const ctx = getAudioContext()
  let done = 0
  const entries = await Promise.all(
    STEMS.map(async (stem) => {
      const res = await fetch(stemUrl(id, stem))
      if (!res.ok) throw new Error('Não foi possível baixar as faixas desta música.')
      const buffer = await ctx.decodeAudioData(await res.arrayBuffer())
      onProgress?.(++done, STEMS.length)
      return [stem, buffer] as const
    }),
  )
  const buffers = Object.fromEntries(entries) as StemBuffers
  const duration = Math.min(...STEMS.map((s) => buffers[s].duration))
  return { id, buffers, duration }
}

export class AudioEngine {
  private song: LoadedSong | null = null
  private gains = {} as Record<StemName, GainNode>
  private master: GainNode | null = null
  private pitchNode: AudioNode | null = null
  private sources: AudioBufferSourceNode[] = []
  private generation = 0
  private startCtxTime = 0
  private startOffset = 0
  private volumes: Record<StemName, number> = { vocals: 0, drums: 1, bass: 1, other: 1 }
  private muted: Record<StemName, boolean> = { vocals: false, drums: false, bass: false, other: false }
  private semitones = 0
  private speed = 1
  private stReady: Promise<SoundTouchNode> | null = null
  playing = false
  onEnded: (() => void) | null = null

  get duration(): number {
    return this.song?.duration ?? 0
  }

  get loadedId(): string | null {
    return this.song?.id ?? null
  }

  /** Install a song (stopping whatever was playing). Playback starts paused at 0. */
  load(song: LoadedSong): void {
    this.unload()
    const ctx = getAudioContext()
    this.song = song
    this.master = ctx.createGain()
    for (const stem of STEMS) {
      const g = ctx.createGain()
      g.gain.value = this.effectiveVolume(stem)
      g.connect(this.master)
      this.gains[stem] = g
    }
    this.speed = 1 // practice speed never carries over to another song
    this.routeOutput()
    this.startOffset = 0
  }

  unload(): void {
    this.stopSources()
    this.master?.disconnect()
    for (const g of Object.values(this.gains)) g.disconnect()
    this.master = null
    this.gains = {} as Record<StemName, GainNode>
    this.song = null
    this.playing = false
    this.startOffset = 0
  }

  /**
   * Position the listener is hearing right now, in seconds: the scheduling clock minus the output
   * latency (device buffer, Bluetooth) and, when transposing, the pitch shifter's buffering.
   * Everything shown in sync with the music (lyrics, syllables, note line) uses this; `position()` stays the scheduling clock for seeking.
   */
  heardPosition(): number {
    const pos = this.position()
    if (!this.playing) return pos
    return Math.max(0, pos - this.outputLatency())
  }

  /** Seconds between scheduling a sample and hearing it. */
  outputLatency(): number {
    const ctx = getAudioContext() as AudioContext & { outputLatency?: number }
    const device = (ctx.outputLatency || 0) + (ctx.baseLatency || 0)
    return device + (this.pitchNode ? PITCH_SHIFT_LATENCY_S * this.speed : 0)
  }

  /**
   * Scheduling-clock song position at a given AudioContext time (linear, not clamped). Used by the
   * Coach recorder to place each recorded sample on the song timeline.
   */
  positionAt(ctxTime: number): number {
    if (this.sources.length === 0) return this.startOffset
    return this.startOffset + (ctxTime - this.startCtxTime) * this.speed
  }

  /** The loaded stem buffers (the Coach plays the original vocal for A/B comparisons). */
  get buffers(): StemBuffers | null {
    return this.song?.buffers ?? null
  }

  /** Current position in seconds. */
  position(): number {
    if (!this.song) return 0
    if (this.sources.length === 0) return this.startOffset
    const pos = this.startOffset + (getAudioContext().currentTime - this.startCtxTime) * this.speed
    return Math.min(Math.max(pos, this.startOffset), this.song.duration)
  }

  async play(): Promise<void> {
    if (!this.song) return
    const ctx = getAudioContext()
    if (this.sources.length === 0) {
      const from = this.startOffset >= this.song.duration - 0.05 ? 0 : this.startOffset
      this.startSources(from)
    }
    await ctx.resume()
    this.playing = true
  }

  async pause(): Promise<void> {
    if (!this.song || !this.playing) return
    this.playing = false
    await getAudioContext().suspend()
  }

  async toggle(): Promise<void> {
    if (this.playing) await this.pause()
    else await this.play()
  }

  /** AudioBufferSourceNodes cannot seek: recreate all four at the new offset. */
  seek(seconds: number): void {
    if (!this.song) return
    const t = Math.min(Math.max(seconds, 0), this.song.duration)
    this.stopSources()
    this.startOffset = t
    this.startSources(t)
  }

  setVolume(stem: StemName, value: number): void {
    this.volumes[stem] = value
    this.applyGain(stem)
  }

  setMuted(stem: StemName, muted: boolean): void {
    this.muted[stem] = muted
    this.applyGain(stem)
  }

  /** AudioWorklet is required for the pitch shifter; without it the rest of the player still works. */
  get pitchSupported(): boolean {
    return typeof AudioWorkletNode !== 'undefined'
  }

  get pitchSemitones(): number {
    return this.semitones
  }

  /**
   * Transpose without changing tempo. Applied once, after the four stems are summed.
   * With 0 the shifter is bypassed entirely (no quality loss). Works during playback.
   */
  async setPitchSemitones(semitones: number): Promise<void> {
    this.semitones = semitones
    await this.applyShifter()
  }

  get playbackSpeed(): number {
    return this.speed
  }

  /**
   * Slow down or speed up without changing the key (Coach practice: 0.7, 0.85, 1). The sources play
   * faster/slower and SoundTouch corrects the pitch. Works during playback.
   */
  async setSpeed(speed: number): Promise<void> {
    const next = Math.min(1.5, Math.max(0.5, speed))
    if (next === this.speed) return
    if (next !== 1 && !this.pitchSupported) return
    const ctx = getAudioContext()
    if (this.sources.length) {
      // Re-anchor the clock at the current position, then change the rate.
      this.startOffset = this.position()
      this.startCtxTime = ctx.currentTime
    }
    this.speed = next
    for (const src of this.sources) src.playbackRate.value = next
    await this.applyShifter()
  }

  /** The shifter is in the chain only when transposing or changing speed (no quality loss otherwise). */
  private async applyShifter(): Promise<void> {
    const semitones = this.semitones
    const speed = this.speed
    if ((semitones === 0 && speed === 1) || !this.pitchSupported) {
      this.setPitchNode(null)
      return
    }
    const node = await this.ensureSoundTouch()
    if (this.semitones !== semitones || this.speed !== speed) return // superseded while the worklet was loading
    node.pitchSemitones.value = semitones
    node.playbackRate.value = speed
    this.setPitchNode(node)
  }

  private ensureSoundTouch(): Promise<SoundTouchNode> {
    this.stReady ??= (async () => {
      const ctx = getAudioContext()
      await SoundTouchNode.register(ctx, processorUrl)
      const node = new SoundTouchNode({ context: ctx })
      node.connect(ctx.destination)
      return node
    })()
    return this.stReady
  }

  /** Insert (or remove with null) a node between master and destination, e.g. the pitch shifter. */
  setPitchNode(node: AudioNode | null): void {
    this.pitchNode = node
    this.routeOutput()
  }

  private effectiveVolume(stem: StemName): number {
    return this.muted[stem] ? 0 : this.volumes[stem]
  }

  private applyGain(stem: StemName): void {
    const g = this.gains[stem]
    if (!g) return
    const ctx = getAudioContext()
    g.gain.setTargetAtTime(this.effectiveVolume(stem), ctx.currentTime, GAIN_SMOOTHING_S)
  }

  private routeOutput(): void {
    if (!this.master) return
    const ctx = getAudioContext()
    this.master.disconnect()
    if (this.pitchNode) {
      this.master.connect(this.pitchNode)
    } else {
      this.master.connect(ctx.destination)
    }
  }

  private startSources(offset: number): void {
    if (!this.song) return
    const ctx = getAudioContext()
    const generation = ++this.generation
    const when = ctx.currentTime + 0.05
    this.sources = STEMS.map((stem) => {
      const src = ctx.createBufferSource()
      src.buffer = this.song!.buffers[stem]
      src.playbackRate.value = this.speed
      src.connect(this.gains[stem])
      src.start(when, offset)
      return src
    })
    this.startCtxTime = when
    this.startOffset = offset
    // With 4 sources in lockstep, the first one ending means the song ended.
    this.sources[0].onended = () => {
      if (generation !== this.generation) return // superseded by a seek/stop
      this.playing = false
      this.sources = []
      this.startOffset = this.song?.duration ?? 0
      this.onEnded?.()
    }
  }

  private stopSources(): void {
    this.generation++
    for (const src of this.sources) {
      src.onended = null
      try {
        src.stop()
      } catch {
        /* already stopped */
      }
      src.disconnect()
    }
    this.sources = []
  }
}

export const engine = new AudioEngine()
