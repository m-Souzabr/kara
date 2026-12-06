/**
 * Coach recorder (issue #15): raw microphone PCM with the AudioContext time of its first sample,
 * so every sample can be placed on the song timeline. Also reports a live level and sung note.
 */
import { PitchDetector } from 'pitchy'
import { getAudioContext } from '@/audio/engine'
import { acceptReading } from '@/pitch/calibration'
import { hzToMidi } from '@/pitch/notes'

const BATCH = 4096
const WORKLET = `
class KaraRecorder extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(${BATCH}); this.n = 0; this.t = 0 }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0]
    if (!ch) return true
    if (this.n === 0) this.t = currentTime
    this.buf.set(ch, this.n)
    this.n += ch.length
    if (this.n >= ${BATCH}) { this.port.postMessage({ t: this.t, d: this.buf.slice(0, this.n) }); this.n = 0 }
    return true
  }
}
registerProcessor('kara-recorder', KaraRecorder)
`

let moduleReady: Promise<void> | null = null

function ensureModule(ctx: AudioContext): Promise<void> {
  moduleReady ??= ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' })))
  return moduleReady
}

export interface Recording {
  samples: Float32Array
  sampleRate: number
  /** AudioContext time of samples[0]. */
  startCtxTime: number
}

export interface LiveFrame {
  level: number
  midi: number | null
  /** AudioContext time the frame describes (centre of the analysis window). */
  t: number
}

export interface Recorder {
  /** Everything recorded since `fromCtxTime` (AudioContext time); older audio is dropped. Keeps recording. */
  cut: (fromCtxTime: number) => Recording
  stop: () => Recording
}

function join(chunks: { t: number; d: Float32Array }[], rate: number, from: number): Recording {
  const kept = chunks.filter((c) => c.t + c.d.length / rate > from)
  if (!kept.length) return { samples: new Float32Array(0), sampleRate: rate, startCtxTime: from }
  const skip = Math.max(0, Math.round((from - kept[0].t) * rate))
  const total = kept.reduce((n, c) => n + c.d.length, 0) - skip
  const samples = new Float32Array(Math.max(0, total))
  let at = 0
  kept.forEach((c, i) => {
    const part = i === 0 ? c.d.subarray(Math.min(skip, c.d.length)) : c.d
    samples.set(part, at)
    at += part.length
  })
  return { samples, sampleRate: rate, startCtxTime: kept[0].t + skip / rate }
}

export async function startRecorder(onFrame?: (frame: LiveFrame) => void, intervalMs = 50): Promise<Recorder> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
  })
  const ctx = getAudioContext()
  if (ctx.state === 'suspended') await ctx.resume()
  await ensureModule(ctx)
  const source = ctx.createMediaStreamSource(stream)
  const node = new AudioWorkletNode(ctx, 'kara-recorder', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' })
  const sink = ctx.createGain()
  sink.gain.value = 0 // keeps the worklet pulled by the graph without playing the mic back
  source.connect(node).connect(sink).connect(ctx.destination)

  let chunks: { t: number; d: Float32Array }[] = []
  node.port.onmessage = (e: MessageEvent<{ t: number; d: Float32Array }>) => {
    chunks.push({ t: e.data.t, d: e.data.d })
  }

  const analyser = ctx.createAnalyser()
  analyser.fftSize = 2048
  source.connect(analyser)
  const detector = PitchDetector.forFloat32Array(analyser.fftSize)
  const buffer = new Float32Array(analyser.fftSize)
  const timer = onFrame
    ? setInterval(() => {
        analyser.getFloatTimeDomainData(buffer)
        let sum = 0
        for (const v of buffer) sum += v * v
        const rms = Math.sqrt(sum / buffer.length)
        const [hz, clarity] = detector.findPitch(buffer, ctx.sampleRate)
        const t = ctx.currentTime - analyser.fftSize / 2 / ctx.sampleRate
        onFrame({ level: Math.min(1, rms * 8), midi: acceptReading(hz, clarity, rms) ? hzToMidi(hz) : null, t })
      }, intervalMs)
    : undefined

  return {
    cut(from) {
      const rec = join(chunks, ctx.sampleRate, from)
      chunks = chunks.filter((c) => c.t + c.d.length / ctx.sampleRate > ctx.currentTime - 1)
      return rec
    },
    stop() {
      clearInterval(timer)
      node.port.onmessage = null
      source.disconnect()
      node.disconnect()
      sink.disconnect()
      stream.getTracks().forEach((track) => track.stop())
      return join(chunks, ctx.sampleRate, chunks[0]?.t ?? ctx.currentTime)
    },
  }
}

/** Resample (with the browser's anti-aliasing) to `rate` Hz mono. */
export async function resample(samples: Float32Array, fromRate: number, rate = 16000): Promise<Float32Array> {
  if (samples.length === 0) return samples
  const length = Math.ceil((samples.length * rate) / fromRate)
  const offline = new OfflineAudioContext(1, length, rate)
  const buffer = offline.createBuffer(1, samples.length, fromRate)
  buffer.copyToChannel(new Float32Array(samples), 0)
  const src = offline.createBufferSource()
  src.buffer = buffer
  src.connect(offline.destination)
  src.start()
  return (await offline.startRendering()).getChannelData(0)
}

/** 16-bit PCM mono WAV. */
export function encodeWav(samples: Float32Array, rate: number): Blob {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2))
  const text = (at: number, s: string) => [...s].forEach((ch, i) => view.setUint8(at + i, ch.charCodeAt(0)))
  text(0, 'RIFF')
  view.setUint32(4, 36 + samples.length * 2, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  text(36, 'data')
  view.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]))
    view.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true)
  }
  return new Blob([view], { type: 'audio/wav' })
}
