/** Practice loop rules (issue #15, phase 2), pure. */

/**
 * - fixed: the guide voice stays at the chosen volume;
 * - fade: it fades a step every sung pass (100 % -> 60 % -> 30 % -> 0 % of the chosen volume), so
 *   the singer gradually sings alone;
 * - echo: odd passes play the original phrase loud (listen, not recorded), even passes have no
 *   guide (the singer repeats it).
 */
export type GuideMode = 'fixed' | 'fade' | 'echo'

const FADE = [1, 0.6, 0.3, 0]

export function isListeningPass(mode: GuideMode, n: number): boolean {
  return mode === 'echo' && n % 2 === 0
}

export function guideForPass(mode: GuideMode, volume: number, n: number): number {
  if (mode === 'echo') return n % 2 === 0 ? 1 : 0
  if (mode === 'fade') return volume * FADE[Math.min(n, FADE.length - 1)]
  return volume
}
