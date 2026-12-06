/**
 * A/B listening for the Coach (issue #15): the original vocal and/or the singer's take over the
 * same stretch. Uses its own AudioContext so it never resumes the (paused) song.
 */
let ctx: AudioContext | null = null
let sources: AudioBufferSourceNode[] = []
const takeCache = new Map<string, Promise<AudioBuffer>>()

function context(): AudioContext {
  ctx ??= new AudioContext()
  return ctx
}

export function loadTakeAudio(url: string): Promise<AudioBuffer> {
  let p = takeCache.get(url)
  if (!p) {
    p = fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error('Áudio da gravação não encontrado.')
        return r.arrayBuffer()
      })
      .then((b) => context().decodeAudioData(b))
    p.catch(() => takeCache.delete(url))
    takeCache.set(url, p)
  }
  return p
}

export function stopPreview(): void {
  for (const s of sources) {
    s.onended = null
    try {
      s.stop()
    } catch {
      /* already stopped */
    }
    s.disconnect()
  }
  sources = []
}

export interface Part {
  buffer: AudioBuffer
  /** Seconds into the buffer. */
  offset: number
  gain?: number
}

/** Plays the parts together for `duration` seconds; `onEnd` when done (not when stopped). */
export async function playParts(parts: Part[], duration: number, onEnd?: () => void): Promise<void> {
  stopPreview()
  const c = context()
  if (c.state === 'suspended') await c.resume()
  const when = c.currentTime + 0.05
  sources = parts
    .filter((p) => p.offset < p.buffer.duration)
    .map((p) => {
      const src = c.createBufferSource()
      src.buffer = p.buffer
      const g = c.createGain()
      g.gain.value = p.gain ?? 1
      src.connect(g).connect(c.destination)
      src.start(when, Math.max(0, p.offset), duration)
      return src
    })
  if (sources[0]) sources[0].onended = () => onEnd?.()
}
