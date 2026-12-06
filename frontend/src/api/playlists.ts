import { api } from './client'
import type { Song } from './songs'

export interface PlaylistSummary {
  id: number
  name: string
  song_count: number
  total_duration_sec: number
}

export interface PlaylistItem {
  id: number
  position: number
  song: Song
}

export interface PlaylistDetail extends PlaylistSummary {
  items: PlaylistItem[]
}

const json = (body: unknown) => JSON.stringify(body)

export const listPlaylists = () => api<PlaylistSummary[]>('/playlists')
export const createPlaylist = (name: string) => api<PlaylistSummary>('/playlists', { method: 'POST', body: json({ name }) })
export const getPlaylist = (id: number) => api<PlaylistDetail>(`/playlists/${id}`)
export const renamePlaylist = (id: number, name: string) => api<PlaylistSummary>(`/playlists/${id}`, { method: 'PATCH', body: json({ name }) })
export const deletePlaylist = (id: number) => api<void>(`/playlists/${id}`, { method: 'DELETE' })
export const addPlaylistItem = (id: number, songId: string) => api<PlaylistDetail>(`/playlists/${id}/items`, { method: 'POST', body: json({ song_id: songId }) })
export const reorderPlaylist = (id: number, itemIds: number[]) => api<PlaylistDetail>(`/playlists/${id}/items`, { method: 'PUT', body: json({ item_ids: itemIds }) })
export const removePlaylistItem = (id: number, itemId: number) => api<PlaylistDetail>(`/playlists/${id}/items/${itemId}`, { method: 'DELETE' })
