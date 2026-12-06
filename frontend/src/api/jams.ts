import { api } from './client'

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

export interface NewJam {
  playlist_id: number | null
  players: { name: string; color?: string; profile_id?: number }[]
  picks: { song_id: string; player_indexes: number[] }[]
}

export const createJam = (body: NewJam) => api<Jam>('/jams', { method: 'POST', body: JSON.stringify(body) })
export const getJam = (id: number) => api<Jam>(`/jams/${id}`)
