import { api } from './client'
import type { NewScore } from './scores'

export interface JamPlayer {
  id: number
  name: string
  color: string
  profile_id: number | null
}

export interface Jam {
  id: number
  playlist_id: number | null
  players: JamPlayer[]
  picks: { song_id: string; player_ids: number[] }[]
}

export interface Standing extends JamPlayer {
  score: number
  songs: number
}

export interface JamState extends Jam {
  standings: Standing[]
  results: { song_id: string; player_id: number; score: number }[]
}

export interface NewJam {
  playlist_id: number | null
  players: { name: string; color?: string; profile_id?: number }[]
  picks: { song_id: string; player_indexes: number[] }[]
}

export const createJam = (body: NewJam) => api<Jam>('/jams', { method: 'POST', body: JSON.stringify(body) })
export const getJam = (id: number) => api<JamState>(`/jams/${id}`)
export const saveJamResult = (id: number, body: Omit<NewScore, 'profile_id'>) =>
  api<{ saved: number }>(`/jams/${id}/results`, { method: 'POST', body: JSON.stringify(body) })
