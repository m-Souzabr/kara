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
  words?: string[]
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
  diction?: Diction | null
  advice?: Advice | null
}

export interface Diction {
  clarity: number
  total: number
  unclear: { phrase: number; word: string; p: number; at: number }[]
}

export interface Advice {
  text: string
  model: string
  at: string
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

export interface SkillLevel {
  value: number | null
  previous: number | null
  count: number
}

export interface TimelinePoint {
  id: number
  at: string
  song_id: string
  song_title: string
  score: number
  pitch: number | null
  timing: number | null
  stability: number | null
}

export interface Progress {
  timeline: TimelinePoint[]
  skills: Record<'pitch' | 'timing' | 'stability' | 'attack' | 'ear' | 'breath', SkillLevel>
  week: {
    takes: number
    takes_before: number
    exercises: number
    exercises_before: number
    minutes: number
    minutes_before: number
    score: number | null
    score_before: number | null
    active_days: number
    streak: number
    focus: { kind: string; points: number; before: number | null } | null
  }
  songs: { song_id: string; song_title: string; takes: number; first: number; best: number; best_take: number; last: number; gain: number; last_at: string }[]
  plateau: boolean
  exercises: Record<string, { level: number; score: number; passed: boolean; at: string }>
}

export interface PhraseHistory {
  index: number
  text: string
  scores: { take_id: number; at: string; score: number }[]
  first_take: number
  best_take: number
  best: number
}

export const getProgress = (profileId: number) => api<Progress>(`/coach/progress?profile_id=${profileId}`)
export const getPhraseHistory = (songId: string, profileId: number) =>
  api<Record<string, PhraseHistory>>(`/coach/songs/${encodeURIComponent(songId)}/phrases?profile_id=${profileId}`)

export const requestAdvice = (takeId: number, refresh = false) =>
  api<Advice>(`/coach/takes/${takeId}/advice${refresh ? '?refresh=true' : ''}`, { method: 'POST' })

export type PlanStep =
  | { kind: 'drill'; drill: string; minutes: number; reason: string | null; done: boolean }
  | { kind: 'phrase'; song_id: string; song_title: string; index: number; text: string; last: number; mode: 'slow' | 'fade' | 'echo' | 'challenge'; minutes: number; reason: 'due' | 'challenge'; done: boolean }

export interface DailyPlan {
  minutes: number
  steps: PlanStep[]
  done: number
  due_total: number
  next_due: string | null
  plateau: boolean
}

export const getPlan = (profileId: number, minutes: number) => api<DailyPlan>(`/coach/plan?profile_id=${profileId}&minutes=${minutes}`)
