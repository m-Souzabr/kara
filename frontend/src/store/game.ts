import { create } from 'zustand'
import { saveJamResult, type Jam } from '@/api/jams'
import type { LyricLine, TimedNote } from '@/api/songs'
import { FRAME_S, scoreSong, type ScoreResult, type SungFrame } from '@/game/scoring'
import { t } from '@/i18n/pt-BR'

const KEY = 'kara.game'
export const TOLERANCES = [0.5, 1, 2] as const
export const DEFAULT_LATENCY_MS = 150

interface Persisted {
  tolerance: number
  latencyMs: number
}

function load(): Persisted {
  const fallback = { tolerance: 1, latencyMs: DEFAULT_LATENCY_MS }
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Persisted>
    return {
      tolerance: TOLERANCES.includes(raw.tolerance as never) ? (raw.tolerance as number) : fallback.tolerance,
      latencyMs: Number.isFinite(raw.latencyMs) ? Math.max(0, Math.min(1000, raw.latencyMs as number)) : fallback.latencyMs,
    }
  } catch {
    return fallback
  }
}

export interface GameResult {
  score: ScoreResult
  songId: string
  title: string
  /** Who sang (names). */
  singers: string[]
  saveError: boolean
}

interface GameState extends Persisted {
  /** The running jam session; scoring is on only while it is set. */
  jam: Jam | null
  /** Latest sung note in MIDI (null when silent). */
  liveMidi: number | null
  result: GameResult | null
  setJam: (jam: Jam | null) => void
  setTolerance: (semitones: number) => void
  setLatency: (ms: number) => void
  setLive: (midi: number | null) => void
  finish: (args: FinishArgs) => boolean
  dismiss: () => void
}

export interface FinishArgs {
  songId: string
  title: string
  notes: TimedNote[] | null
  lines: LyricLine[]
  lyricsOffsetMs: number
  shift: number
}

/** Mic frames of the current run, keyed by 50 ms slot so a replayed/seeked stretch overwrites the old one. */
const slots = new Map<number, number | null>()
const slotOf = (t: number) => Math.round(t / FRAME_S)
let pendingSave: Promise<unknown> = Promise.resolve()

/** Resolves when every result of the jam has been sent to the backend. */
export const flushSaves = () => pendingSave

export function resetFrames() {
  slots.clear()
}

export function recordFrame(songTime: number, midi: number | null) {
  if (songTime >= 0) slots.set(slotOf(songTime), midi)
}

/** Voiced frames between two song times (cheap: reads slots directly; for drawing every animation frame). */
export function recentFrames(from: number, to: number): SungFrame[] {
  const out: SungFrame[] = []
  for (let slot = slotOf(from); slot <= slotOf(to); slot++) {
    const midi = slots.get(slot)
    if (midi != null) out.push({ t: slot * FRAME_S, midi })
  }
  return out
}

/** Voiced frames, sorted by time. */
export function sungFrames(): SungFrame[] {
  const out: SungFrame[] = []
  for (const [slot, midi] of slots) if (midi !== null) out.push({ t: slot * FRAME_S, midi })
  return out.sort((a, b) => a.t - b.t)
}

function persist(state: Persisted) {
  localStorage.setItem(KEY, JSON.stringify({ tolerance: state.tolerance, latencyMs: state.latencyMs }))
}

export const useGame = create<GameState>((set, get) => ({
  ...load(),
  jam: null,
  liveMidi: null,
  result: null,

  setJam(jam) {
    resetFrames()
    set({ jam, result: null, liveMidi: null })
  },
  setTolerance(tolerance) {
    set({ tolerance })
    persist(get())
  },
  setLatency(ms) {
    set({ latencyMs: Math.max(0, Math.min(1000, Math.round(ms) || 0)) })
    persist(get())
  },
  setLive(midi) {
    if (get().liveMidi !== midi) set({ liveMidi: midi })
  },

  /**
   * Score the finished song for the players who picked it. Returns true when a result is being
   * shown (the caller then waits for `dismiss`); it is computed synchronously and saved in the background.
   */
  finish(args) {
    const { jam, tolerance } = get()
    const singerIds = jam?.picks.find((p) => p.song_id === args.songId)?.player_ids
    if (!jam || !singerIds?.length || !args.notes?.length) return false
    const score = scoreSong({
      notes: args.notes, frames: sungFrames(), shift: args.shift, tolerance, lines: args.lines, lyricsOffsetMs: args.lyricsOffsetMs,
    })
    if (!score.hasData) return false
    const singers = jam.players.filter((p) => singerIds.includes(p.id)).map((p) => p.name)
    set({ result: { score, songId: args.songId, title: args.title, singers, saveError: false } })
    pendingSave = saveJamResult(jam.id, {
      song_id: args.songId, score: score.score, pitch_score: score.pitch, follow_score: score.follow, pitch_shift: args.shift,
      details: { reason: score.reason, problems: score.problems, tolerance, scoredNotes: score.scoredNotes },
    }).catch(() => {
      if (get().result?.songId === args.songId) set({ result: { ...get().result!, saveError: true } })
    })
    return true
  },

  dismiss() {
    set({ result: null })
  },
}))

export const reasonText = (kind: string) => t.game.reasons[kind] ?? kind
