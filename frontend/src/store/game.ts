import { create } from 'zustand'
import type { Jam } from '@/api/jams'

interface GameState {
  /** The running jam session (Play mode is on only while it is set). */
  jam: Jam | null
  setJam: (jam: Jam | null) => void
}

export const useGame = create<GameState>((set) => ({
  jam: null,
  setJam(jam) {
    set({ jam })
  },
}))
