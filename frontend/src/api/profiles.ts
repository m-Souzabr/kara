import { api } from './client'

export interface Profile {
  id: number
  name: string
  color: string
  low_midi: number | null
  high_midi: number | null
}

const KEY = 'kara.profileId'

/** The active profile id is remembered across sessions (no login: it is only a choice). */
export function storedProfileId(): number | null {
  const raw = localStorage.getItem(KEY)
  const n = raw === null ? NaN : Number(raw)
  return Number.isInteger(n) ? n : null
}

export function storeProfileId(id: number) {
  localStorage.setItem(KEY, String(id))
}

/** `?profile_id=N` for endpoints scoped to the active profile ('' when none is chosen yet). */
export const profileQuery = (prefix = '?') => {
  const id = storedProfileId()
  return id === null ? '' : `${prefix}profile_id=${id}`
}

export const listProfiles = () => api<Profile[]>('/profiles')
export const createProfile = (name: string, color?: string) =>
  api<Profile>('/profiles', { method: 'POST', body: JSON.stringify({ name, color }) })
export const patchProfile = (id: number, body: { name?: string; color?: string }) =>
  api<Profile>(`/profiles/${id}`, { method: 'PATCH', body: JSON.stringify(body) })
export const deleteProfile = (id: number) => api<void>(`/profiles/${id}`, { method: 'DELETE' })
