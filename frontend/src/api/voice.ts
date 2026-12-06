import { api } from './client'
import { profileQuery } from './profiles'

export interface VoiceProfile {
  low_midi: number | null
  high_midi: number | null
}

/** Voice range of the active profile. */
export const getVoiceProfile = () => api<VoiceProfile>(`/voice-profile${profileQuery()}`)
export const saveVoiceProfile = (low_midi: number, high_midi: number) =>
  api<VoiceProfile>(`/voice-profile${profileQuery()}`, { method: 'PUT', body: JSON.stringify({ low_midi, high_midi }) })
