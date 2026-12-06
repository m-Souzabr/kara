import { api } from './client'
import { profileQuery } from './profiles'

export type SongStatus = 'processing' | 'ready' | 'error'

export interface Song {
  id: string
  youtube_id: string
  title: string
  artist: string
  duration_sec: number
  thumbnail_url: string | null
  language: string | null
  status: SongStatus
  step: string | null
  error_message: string | null
  lyrics_source: string
  lyrics_warning: string | null
  lyrics_offset_ms: number
  pitch_low_midi: number | null
  pitch_high_midi: number | null
  pitch_median_midi: number | null
  detected_key: string | null
  mix: Record<StemName, number>
  pitch_shift_semitones: number
  match: Match | null
}

export type StemName = 'vocals' | 'drums' | 'bass' | 'other'

export interface Match {
  verdict: 'ok' | 'shift' | 'out_of_range' | 'unknown'
  suggested_shift?: number
  overflow?: number
  user_range?: [number, number]
  song_range?: [number, number]
  reason?: 'no_voice_profile' | 'no_song_pitch'
}

export interface Preview {
  youtube_id: string
  url: string
  raw_title: string
  uploader: string
  duration: number
  thumbnail: string | null
  artist: string
  title: string
  existing_song_id: string | null
  max_duration_minutes: number
  exceeds_limit: boolean
}

export const listSongs = () => api<Song[]>(`/songs${profileQuery()}`)
export const previewSong = (url: string) => api<Preview>('/songs/preview', { method: 'POST', body: JSON.stringify({ url }) })
export const createSong = (body: { url: string; title: string; artist: string; language: string | null }) =>
  api<Song>('/songs', { method: 'POST', body: JSON.stringify(body) })
export const patchSong = (id: string, body: Partial<Pick<Song, 'title' | 'artist' | 'language' | 'pitch_shift_semitones' | 'lyrics_offset_ms'>> & { mix_json?: Partial<Record<StemName, number>> }) =>
  api<Song>(`/songs/${id}`, { method: 'PATCH', body: JSON.stringify(body) })
export const deleteSong = (id: string) => api<void>(`/songs/${id}`, { method: 'DELETE' })
export const retrySong = (id: string) => api<Song>(`/songs/${id}/retry`, { method: 'POST' })
export const stemUrl = (id: string, stem: StemName) => `/api/songs/${id}/stems/${stem}`

export interface LyricLine {
  t: number
  text: string
}

export interface SongDetail extends Song {
  lyrics: LyricLine[] | null
  has_plain_lyrics: boolean
}

export const getSong = (id: string) => api<SongDetail>(`/songs/${id}${profileQuery()}`)
export const searchLyricsAgain = (id: string) => api<SongDetail>(`/songs/${id}/lyrics/search`, { method: 'POST' })
export const pasteLyrics = (id: string, text: string) =>
  api<SongDetail>(`/songs/${id}/lyrics`, { method: 'POST', body: JSON.stringify({ text }) })
export const transcribeLyrics = (id: string) => api<SongDetail>(`/songs/${id}/lyrics/transcribe`, { method: 'POST' })
export const reanalyzeSong = (id: string) => api<SongDetail>(`/songs/${id}/reanalyze${profileQuery()}`, { method: 'POST' })

/** A stable sung note of the original vocals (seconds, MIDI of the original key). */
export interface TimedNote {
  t: number
  d: number
  midi: number
}

/** A word heard by Whisper (seconds). */
export interface TimedWord {
  w: string
  s: number
  e: number
}

/** One lyrics word timed letter by letter by the local aligner (`c` follows the word's characters). */
export interface AlignedWord {
  s: number | null
  e: number | null
  c: ([number, number] | null)[]
}

export interface AlignedLine {
  s: number
  e: number
  conf: number
  words: AlignedWord[]
}

export interface Timing {
  /** Letter-level timing per lyrics line (same indexes as `lyrics`; null for blank lines), or null until synced. */
  align: (AlignedLine | null)[] | null
  /** The local sync is queued/running. */
  sync_pending: boolean
  /** null: the song was analysed before contours existed ("Reanalisar tom" generates it). */
  notes: TimedNote[] | null
  words: TimedWord[]
}

export const getTiming = (id: string) => api<Timing>(`/songs/${id}/timing`)
export const syncWords = (id: string) => api<Timing>(`/songs/${id}/words`, { method: 'POST' })
export const requestSync = (id: string) => api<Timing>(`/songs/${id}/sync`, { method: 'POST' })
