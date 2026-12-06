import { create } from 'zustand'
import { createProfile, deleteProfile, listProfiles, patchProfile, storedProfileId, storeProfileId, type Profile } from '@/api/profiles'

interface ProfileState {
  profiles: Profile[]
  activeId: number | null
  loaded: boolean
  error: string | null
  init: () => Promise<void>
  reload: () => Promise<void>
  select: (id: number) => void
  create: (name: string, color?: string) => Promise<Profile>
  update: (id: number, body: { name?: string; color?: string }) => Promise<void>
  remove: (id: number) => Promise<void>
}

/** The remembered profile if it still exists, otherwise the first one. */
export function pickActive(profiles: Profile[], stored: number | null): number | null {
  if (!profiles.length) return null
  return profiles.some((p) => p.id === stored) ? stored : profiles[0].id
}

export const useProfiles = create<ProfileState>((set, get) => ({
  profiles: [],
  activeId: null,
  loaded: false,
  error: null,

  async init() {
    try {
      const profiles = await listProfiles()
      const activeId = pickActive(profiles, storedProfileId())
      if (activeId !== null) storeProfileId(activeId)
      set({ profiles, activeId, loaded: true, error: null })
    } catch (e) {
      set({ loaded: true, error: (e as Error).message })
    }
  },

  async reload() {
    const profiles = await listProfiles()
    const activeId = pickActive(profiles, get().activeId)
    if (activeId !== null) storeProfileId(activeId)
    set({ profiles, activeId })
  },

  select(id) {
    if (!get().profiles.some((p) => p.id === id)) return
    storeProfileId(id)
    set({ activeId: id })
  },

  async create(name, color) {
    const profile = await createProfile(name, color)
    set({ profiles: [...get().profiles, profile] })
    return profile
  },

  async update(id, body) {
    const profile = await patchProfile(id, body)
    set({ profiles: get().profiles.map((p) => (p.id === id ? profile : p)) })
  },

  async remove(id) {
    await deleteProfile(id)
    await get().reload()
  },
}))

export const useActiveProfile = (): Profile | null => useProfiles((s) => s.profiles.find((p) => p.id === s.activeId) ?? null)
