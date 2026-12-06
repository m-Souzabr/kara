import { api } from './client'

export interface Skills {
  pitch: number | null
  timing: number | null
  stability: number | null
}

export interface TakeSummary {
  id: number
  profile_id: number
  song_id: string
  song_title: string | null
  song_artist: string | null
  start: number
  end: number
  pitch_shift: number
  latency_ms: number
  calibrated: boolean
  speed: number
  status: 'analyzing' | 'ready' | 'error'
  error: string | null
  score: number | null
  skills: Skills | null
  created_at: string
}

export interface Problem {
  kind: string
  points: number
  notes: number
  phrases: number[]
  at: number | null
  ms?: number | null
  cents?: number | null
  from_midi?: number
  to_midi?: number
}

export interface PhraseResult {
  index: number
  s: number
  e: number
  text: string
  score: number | null
  cause: string | null
  cents: number | null
  ms: number | null
}

export interface NoteResult {
  t: number
  d: number
  midi: number
  voiced: number
  score: number
  missed?: boolean
  cents?: number | null
  dt?: number
  flags?: string[]
  phrase: number | null
}

export interface Metrics {
  score: number | null
  skills: Skills
  sung: number
  notes_total: number
  notes_missed: number
  octave: number
  timing_bias_ms: number | null
  range: { above: number; below: number } | null
  problems: Problem[]
  phrases: PhraseResult[]
}

/** [song time, MIDI or null when silent] */
export type CurvePoint = [number, number | null]

export interface TakeDetail extends TakeSummary {
  metrics: Metrics | Record<string, never>
  curves: { user: CurvePoint[]; ref: CurvePoint[] } | null
  notes: NoteResult[]
  frame_s: number | null
}

export interface NewTake {
  profile_id: number
  song_id: string
  start: number
  end: number
  pitch_shift: number
  latency_ms: number
  calibrated: boolean
  speed: number
}

export function uploadTake(meta: NewTake, wav: Blob) {
  const q = new URLSearchParams(Object.entries(meta).map(([k, v]) => [k, String(v)]))
  return api<TakeSummary>(`/coach/takes?${q}`, { method: 'POST', body: wav, headers: { 'Content-Type': 'audio/wav' } })
}

export const listTakes = (profileId: number, songId?: string) =>
  api<TakeSummary[]>(`/coach/takes?profile_id=${profileId}${songId ? `&song_id=${encodeURIComponent(songId)}` : ''}`)
export const getTake = (id: number) => api<TakeDetail>(`/coach/takes/${id}`)
export const deleteTake = (id: number) => api<void>(`/coach/takes/${id}`, { method: 'DELETE' })
export const takeAudioUrl = (id: number) => `/api/coach/takes/${id}/audio`

export interface ExerciseRun {
  id: number
  profile_id: number
  song_id: string | null
  kind: string
  level: number
  score: number
  passed: boolean
  details: Record<string, unknown>
  created_at: string
}

export const saveExercise = (body: Omit<ExerciseRun, 'id' | 'created_at'>) =>
  api<ExerciseRun>('/coach/exercises', { method: 'POST', body: JSON.stringify(body) })
export const listExercises = (profileId: number) => api<ExerciseRun[]>(`/coach/exercises?profile_id=${profileId}`)
