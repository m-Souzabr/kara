import { create } from 'zustand'
import { getSong, patchSong, type SongDetail, type StemName } from '@/api/songs'
import { engine, loadSongBuffers } from '@/audio/engine'

export type Mix = Record<StemName, number>
export type PresetName = 'karaoke' | 'original' | 'guide' | 'noDrums'

export const PRESETS: Record<PresetName, (current: Mix) => Mix> = {
  karaoke: () => ({ vocals: 0, drums: 1, bass: 1, other: 1 }),
  original: () => ({ vocals: 1, drums: 1, bass: 1, other: 1 }),
  guide: () => ({ vocals: 1, drums: 0.3, bass: 0.3, other: 0.3 }),
  noDrums: (m) => ({ ...m, drums: 0 }),
}

type LoadState = 'idle' | 'loading' | 'ready' | 'error'

interface PlayerState {
  song: SongDetail | null
  loadState: LoadState
  loadError: string | null
  progress: number
  playing: boolean
  mix: Mix
  muted: Record<StemName, boolean>
  open: (id: string, opts?: { autoplay?: boolean }) => Promise<void>
  togglePlay: () => Promise<void>
  seek: (seconds: number) => void
  seekBy: (delta: number) => void
  setVolume: (stem: StemName, value: number) => void
  toggleMute: (stem: StemName) => void
  applyPreset: (name: PresetName) => void
  close: () => void
}

const NOT_MUTED: Record<StemName, boolean> = { vocals: false, drums: false, bass: false, other: false }
let saveTimer: ReturnType<typeof setTimeout> | undefined

/** Mix changes are saved per song, debounced (~500 ms). */
function scheduleSave(songId: string, mix: Mix) {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => void patchSong(songId, { mix_json: mix }).catch(() => undefined), 500)
}

function pushMixToEngine(mix: Mix, muted: Record<StemName, boolean>) {
  for (const stem of Object.keys(mix) as StemName[]) {
    engine.setVolume(stem, mix[stem])
    engine.setMuted(stem, muted[stem])
  }
}

export const usePlayer = create<PlayerState>((set, get) => ({
  song: null,
  loadState: 'idle',
  loadError: null,
  progress: 0,
  playing: false,
  mix: { vocals: 0, drums: 1, bass: 1, other: 1 },
  muted: NOT_MUTED,

  async open(id, opts) {
    if (get().song?.id === id && get().loadState === 'ready') {
      if (opts?.autoplay) await get().togglePlay()
      return
    }
    engine.unload()
    set({ song: null, loadState: 'loading', loadError: null, progress: 0, playing: false, muted: NOT_MUTED })
    try {
      const song = await getSong(id)
      if (song.status !== 'ready') throw new Error('Esta música ainda não está pronta.')
      const loaded = await loadSongBuffers(id, (done, total) => set({ progress: done / total }))
      engine.load(loaded)
      engine.onEnded = () => set({ playing: false })
      pushMixToEngine(song.mix, NOT_MUTED)
      set({ song, mix: song.mix, loadState: 'ready' })
      if (opts?.autoplay) await get().togglePlay()
    } catch (e) {
      set({ loadState: 'error', loadError: (e as Error).message })
    }
  },

  async togglePlay() {
    await engine.toggle()
    set({ playing: engine.playing })
  },

  seek(seconds) {
    engine.seek(seconds)
  },

  seekBy(delta) {
    engine.seek(engine.position() + delta)
  },

  setVolume(stem, value) {
    const { song, mix, muted } = get()
    const next = { ...mix, [stem]: value }
    engine.setVolume(stem, value)
    if (muted[stem]) {
      engine.setMuted(stem, false)
      set({ muted: { ...muted, [stem]: false } })
    }
    set({ mix: next })
    if (song) scheduleSave(song.id, next)
  },

  toggleMute(stem) {
    const muted = { ...get().muted, [stem]: !get().muted[stem] }
    engine.setMuted(stem, muted[stem])
    set({ muted })
  },

  applyPreset(name) {
    const { song, mix } = get()
    const next = PRESETS[name](mix)
    pushMixToEngine(next, NOT_MUTED)
    set({ mix: next, muted: NOT_MUTED })
    if (song) scheduleSave(song.id, next)
  },

  close() {
    engine.unload()
    set({ song: null, loadState: 'idle', playing: false, progress: 0 })
  },
}))
