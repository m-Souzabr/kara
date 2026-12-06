import { api } from './client'

export interface ScoreDetails {
  reason: Reason | null
  tolerance: number
  problems: Problem[]
  [key: string]: unknown
}

export type ReasonKind = 'silence' | 'late' | 'flat_high' | 'flat_low' | 'sharp_high' | 'sharp_low' | 'perfect'

export interface Problem {
  t: number
  text: string
  loss: number
}

export interface Reason {
  kind: ReasonKind
  /** Points (of 100) lost because of this reason. */
  loss: number
  /** Where it mostly happened. */
  where: 'start' | 'middle' | 'end' | null
}

export interface ScoreRecord {
  id: number
  profile_id: number
  song_id: string
  score: number
  pitch_score: number
  follow_score: number
  pitch_shift: number
  details: ScoreDetails
  created_at: string
}

export interface RankingRow {
  profile_id: number
  name: string
  color: string
  score: number
  songs: number
}

export type NewScore = Pick<ScoreRecord, 'profile_id' | 'song_id' | 'score' | 'pitch_score' | 'follow_score' | 'pitch_shift' | 'details'>

export const saveScore = (body: NewScore) => api<ScoreRecord>('/scores', { method: 'POST', body: JSON.stringify(body) })
export const listScores = (params: { profileId?: number; songId?: string; limit?: number }) => {
  const q = new URLSearchParams()
  if (params.profileId !== undefined) q.set('profile_id', String(params.profileId))
  if (params.songId) q.set('song_id', params.songId)
  if (params.limit) q.set('limit', String(params.limit))
  return api<ScoreRecord[]>(`/scores?${q}`)
}
export const bestScores = (profileId: number) => api<Record<string, number>>(`/scores/best?profile_id=${profileId}`)
export const getRanking = (songId?: string) => api<RankingRow[]>(`/scores/ranking${songId ? `?song_id=${songId}` : ''}`)
