import { api } from './client'

export interface AppSettings {
  countdown_seconds: number
  default_vocals_volume: number
  max_duration_minutes: number
}

export const getSettings = () => api<AppSettings>('/settings')
export const saveSettings = (body: Partial<AppSettings>) => api<AppSettings>('/settings', { method: 'PUT', body: JSON.stringify(body) })
