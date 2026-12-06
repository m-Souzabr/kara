import { create } from 'zustand'
import { getSettings } from '@/api/settings'
import { getSong, getTiming, patchSong, searchLyricsAgain, syncWords, type SongDetail, type StemName, type Timing } from '@/api/songs'
import { engine, loadSongBuffers, type LoadedSong } from '@/audio/engine'
import { resetFrames, useGame } from './game'
import { hasNext, hasPrevious, type QueueItem } from './queue'

export type Mix = Record<StemName, number>
export type PresetName = 'karaoke' | 'original' | 'guide' | 'noDrums'
export type Phase = 'playing' | 'countdown' | 'end'

export const PRESETS: Record<PresetName, (current: Mix) => Mix> = {
  karaoke: () => ({ vocals: 0, drums: 1, bass: 1, other: 1 }),
  original: () => ({ vocals: 1, drums: 1, bass: 1, other: 1 }),
  guide: () => ({ vocals: 1, drums: 0.3, bass: 0.3, other: 0.3 }),
  noDrums: (m) => ({ ...m, drums: 0 }),
}

type LoadState = 'idle' | 'loading' | 'ready' | 'error'
interface OpenOptions {
  autoplay?: boolean
  /** Reload/restart even if this song is already loaded (playlist repeats). */
  force?: boolean
}

interface PlayerState {
  song: SongDetail | null
  /** Note contour and Whisper word times of the open song (null while loading). */
  timing: Timing | null
  loadState: LoadState
  loadError: string | null
  progress: number
  playing: boolean
  mix: Mix
  lyricsOffsetMs: number
  /** Lyrics highlight: per syllable (karaoke fill) or the whole current line. */
  highlight: 'syllable' | 'line'
  setHighlight: (mode: 'syllable' | 'line') => void
  pitchShift: number
  muted: Record<StemName, boolean>

  // Playlist queue
  playlistId: number | null
  queue: QueueItem[]
  queueIndex: number
  phase: Phase
  countdownLeft: number
  countdownPaused: boolean
  countdownSeconds: number

  open: (id: string, opts?: OpenOptions) => Promise<void>
  togglePlay: () => Promise<void>
  seek: (seconds: number) => void
  seekBy: (delta: number) => void
  setVolume: (stem: StemName, value: number) => void
  toggleMute: (stem: StemName) => void
  applyPreset: (name: PresetName) => void
  setLyricsOffset: (ms: number) => void
  setPitchShift: (semitones: number) => void
  refreshSong: () => Promise<void>
  findLyricsAgain: () => Promise<void>
  loadTiming: () => Promise<void>
  syncWordTimes: () => Promise<void>
  applySong: (song: SongDetail) => void
  close: () => void

  startQueue: (playlistId: number, items: QueueItem[], startIndex: number) => Promise<void>
  advance: () => Promise<void>
  previous: () => Promise<void>
  tickCountdown: () => void
  toggleCountdownPause: () => void
  skipCountdown: () => void
  repeatQueue: () => Promise<void>
  exitQueue: () => void
  removeSong: (songId: string) => void
  preloadNext: () => void
  handleEnded: () => void
}

const NOT_MUTED: Record<StemName, boolean> = { vocals: false, drums: false, bass: false, other: false }
let saveTimer: ReturnType<typeof setTimeout> | undefined
let offsetTimer: ReturnType<typeof setTimeout> | undefined
let pitchTimer: ReturnType<typeof setTimeout> | undefined
/** Only the current and the next song are kept in memory. */
let preload: { id: string; promise: Promise<LoadedSong> } | null = null
/** Incremented by every load so an older, slower open() can't clobber a newer one. */
let openSeq = 0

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
  timing: null,
  loadState: 'idle',
  loadError: null,
  progress: 0,
  playing: false,
  mix: { vocals: 0, drums: 1, bass: 1, other: 1 },
  lyricsOffsetMs: 0,
  highlight: localStorage.getItem('kara.highlight') === 'line' ? 'line' : 'syllable',
  setHighlight(mode) {
    localStorage.setItem('kara.highlight', mode)
    set({ highlight: mode })
  },
  pitchShift: 0,
  muted: NOT_MUTED,
  playlistId: null,
  queue: [],
  queueIndex: 0,
  phase: 'playing',
  countdownLeft: 0,
  countdownPaused: false,
  countdownSeconds: 10,

  async open(id, opts) {
    const state = get()
    if (state.song?.id === id && state.loadState === 'ready') {
      if (opts?.force) engine.seek(0)
      if (opts?.autoplay || opts?.force) {
        await engine.play()
        set({ playing: engine.playing })
      }
      return
    }
    const seq = ++openSeq
    engine.unload()
    resetFrames()
    useGame.getState().dismiss()
    set({ song: null, timing: null, loadState: 'loading', loadError: null, progress: 0, playing: false, muted: NOT_MUTED })
    try {
      const song = await getSong(id)
      if (seq !== openSeq) return
      if (song.status !== 'ready') throw new Error('Esta música ainda não está pronta.')
      const preloaded = preload?.id === id ? preload.promise : null
      preload = null
      const loaded = await (preloaded ?? loadSongBuffers(id, (done, total) => set({ progress: done / total })))
      if (seq !== openSeq) return
      engine.load(loaded)
      engine.onEnded = () => get().handleEnded()
      pushMixToEngine(song.mix, NOT_MUTED)
      set({ song, mix: song.mix, lyricsOffsetMs: song.lyrics_offset_ms, pitchShift: song.pitch_shift_semitones, loadState: 'ready' })
      void engine.setPitchSemitones(song.pitch_shift_semitones).catch(() => undefined)
      void get().loadTiming()
      if (opts?.autoplay) {
        await engine.play()
        set({ playing: engine.playing })
      }
    } catch (e) {
      if (seq === openSeq) set({ loadState: 'error', loadError: (e as Error).message })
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

  setLyricsOffset(ms) {
    const { song } = get()
    set({ lyricsOffsetMs: ms })
    if (!song) return
    clearTimeout(offsetTimer)
    offsetTimer = setTimeout(() => void patchSong(song.id, { lyrics_offset_ms: ms }).catch(() => undefined), 500)
  },

  setPitchShift(semitones) {
    const { song } = get()
    const next = Math.max(-12, Math.min(12, Math.round(semitones)))
    set({ pitchShift: next })
    void engine.setPitchSemitones(next).catch(() => undefined)
    if (!song) return
    clearTimeout(pitchTimer)
    pitchTimer = setTimeout(() => void patchSong(song.id, { pitch_shift_semitones: next }).catch(() => undefined), 500)
  },

  async refreshSong() {
    const id = get().song?.id
    if (id) set({ song: await getSong(id) })
  },

  applySong(song) {
    set({ song })
  },

  async findLyricsAgain() {
    const id = get().song?.id
    if (id) set({ song: await searchLyricsAgain(id) })
  },

  async loadTiming() {
    const id = get().song?.id
    if (!id) return
    try {
      const timing = await getTiming(id)
      if (get().song?.id === id) set({ timing })
    } catch {
      if (get().song?.id === id) set({ timing: { notes: null, words: [] } })
    }
  },

  async syncWordTimes() {
    const id = get().song?.id
    if (!id) return
    const timing = await syncWords(id)
    if (get().song?.id === id) set({ timing })
  },

  close() {
    engine.unload()
    preload = null
    set({ song: null, timing: null, loadState: 'idle', playing: false, progress: 0 })
  },

  // -- playlist queue ------------------------------------------------------
  async startQueue(playlistId, items, startIndex) {
    preload = null
    // The queue must exist before the route changes, or the player page would start the song standalone.
    set({ playlistId, queue: items, queueIndex: startIndex, phase: 'playing', countdownPaused: false })
    try {
      set({ countdownSeconds: (await getSettings()).countdown_seconds })
    } catch {
      /* keep the previous value */
    }
    await get().open(items[startIndex].song.id, { autoplay: true, force: true })
  },

  async advance() {
    const { queue, queueIndex } = get()
    if (!hasNext(queue, queueIndex)) {
      set({ phase: 'end' })
      return
    }
    const next = queueIndex + 1
    set({ queueIndex: next, phase: 'playing', countdownPaused: false })
    await get().open(queue[next].song.id, { autoplay: true, force: true })
  },

  async previous() {
    const { queue, queueIndex } = get()
    if (!hasPrevious(queueIndex)) return
    const prev = queueIndex - 1
    set({ queueIndex: prev, phase: 'playing' })
    await get().open(queue[prev].song.id, { autoplay: true, force: true })
  },

  tickCountdown() {
    const { countdownLeft, countdownPaused } = get()
    if (countdownPaused) return
    if (countdownLeft <= 1) {
      set({ countdownLeft: 0 })
      void get().advance()
    } else {
      set({ countdownLeft: countdownLeft - 1 })
    }
  },

  toggleCountdownPause() {
    set({ countdownPaused: !get().countdownPaused })
  },

  skipCountdown() {
    void get().advance()
  },

  async repeatQueue() {
    const { queue } = get()
    if (!queue.length) return
    set({ queueIndex: 0, phase: 'playing' })
    await get().open(queue[0].song.id, { autoplay: true, force: true })
  },

  exitQueue() {
    set({ playlistId: null, queue: [], queueIndex: 0, phase: 'playing', countdownPaused: false })
  },

  /** A song was deleted: stop if it is playing, otherwise drop it from the queue. */
  removeSong(songId) {
    const { song, queue, queueIndex } = get()
    if (song?.id === songId) {
      get().exitQueue()
      get().close()
      return
    }
    if (!queue.some((q) => q.song.id === songId)) return
    const current = queue[queueIndex]
    const next = queue.filter((q) => q.song.id !== songId)
    set({ queue: next, queueIndex: Math.max(0, current ? next.findIndex((q) => q.itemId === current.itemId) : 0) })
    if (preload?.id === songId) preload = null
  },

  preloadNext() {
    const { queue, queueIndex } = get()
    if (!hasNext(queue, queueIndex)) return
    const nextId = queue[queueIndex + 1].song.id
    if (nextId === get().song?.id || preload?.id === nextId) return
    const promise = loadSongBuffers(nextId)
    promise.catch(() => {
      if (preload?.id === nextId) preload = null
    })
    preload = { id: nextId, promise }
  },

  handleEnded() {
    const { queue, queueIndex, countdownSeconds, song, timing, lyricsOffsetMs, pitchShift } = get()
    set({ playing: false })
    // Game mode: show the result first; the countdown waits until it is dismissed.
    const showingResult = song
      ? useGame.getState().finish({
          songId: song.id, title: song.title, notes: timing?.notes ?? null, lines: song.lyrics ?? [], lyricsOffsetMs, shift: pitchShift,
        })
      : false
    if (!queue.length) return
    if (hasNext(queue, queueIndex)) {
      set({ phase: 'countdown', countdownLeft: countdownSeconds, countdownPaused: showingResult })
    } else {
      set({ phase: 'end' })
    }
  },
}))
