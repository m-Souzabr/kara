import { PitchDetector } from 'pitchy'
import { getAudioContext } from '@/audio/engine'
import { acceptReading, type Reading } from './calibration'
import { hzToMidi } from './notes'

export interface MicFrame {
  /** Accepted sung pitch in MIDI, or null when the frame was too quiet/unclear. */
  midi: number | null
  /** Input level 0..1 (RMS) for the meter. */
  level: number
}

const FRAME_MS = 50
const FFT_SIZE = 2048

export function micErrorMessage(e: unknown): string {
  const name = (e as { name?: string })?.name
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return 'Permissão do microfone negada. Clique no cadeado ao lado do endereço do site, permita o microfone e tente de novo.'
  if (name === 'NotFoundError') return 'Nenhum microfone encontrado. Conecte um microfone e tente de novo.'
  return 'Não foi possível acessar o microfone.'
}

/**
 * Open the microphone and report one frame every ~50 ms. Echo cancellation, noise
 * suppression and auto gain are off: they distort pitch detection (plan 10.1).
 * Returns a stop function.
 */
export async function startMic(onFrame: (frame: MicFrame, reading: Reading | null) => void): Promise<() => void> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  })
  const ctx = getAudioContext()
  if (ctx.state === 'suspended') await ctx.resume()
  const source = ctx.createMediaStreamSource(stream)
  const analyser = ctx.createAnalyser()
  analyser.fftSize = FFT_SIZE
  source.connect(analyser) // not connected to the destination: no feedback
  const detector = PitchDetector.forFloat32Array(analyser.fftSize)
  const buffer = new Float32Array(analyser.fftSize)
  const started = performance.now()

  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(buffer)
    let sum = 0
    for (const v of buffer) sum += v * v
    const rms = Math.sqrt(sum / buffer.length)
    const [hz, clarity] = detector.findPitch(buffer, ctx.sampleRate)
    const ok = acceptReading(hz, clarity, rms)
    const midi = ok ? hzToMidi(hz) : null
    onFrame({ midi, level: Math.min(1, rms * 8) }, midi === null ? null : { t: performance.now() - started, midi })
  }, FRAME_MS)

  return () => {
    clearInterval(timer)
    source.disconnect()
    stream.getTracks().forEach((t) => t.stop())
  }
}
