import { api } from './client'

export interface VoiceProfile {
  low_midi: number | null
  high_midi: number | null
}

export const getVoiceProfile = () => api<VoiceProfile>('/voice-profile')
export const saveVoiceProfile = (low_midi: number, high_midi: number) =>
  api<VoiceProfile>('/voice-profile', { method: 'PUT', body: JSON.stringify({ low_midi, high_midi }) })
