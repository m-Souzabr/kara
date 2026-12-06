/** Note helpers. Brazilian names; convention C4 = Dó4 = MIDI 60. */
export const NOTE_NAMES_PT = ['Dó', 'Dó#', 'Ré', 'Ré#', 'Mi', 'Fá', 'Fá#', 'Sol', 'Sol#', 'Lá', 'Lá#', 'Si'] as const

export function hzToMidi(hz: number): number {
  return 69 + 12 * Math.log2(hz / 440)
}

export function midiToHz(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12)
}

/** e.g. 60 -> "Dó4", 45 -> "Lá2". Rounds to the nearest semitone. */
export function midiToNoteName(midi: number): string {
  const n = Math.round(midi)
  const octave = Math.floor(n / 12) - 1
  return `${NOTE_NAMES_PT[((n % 12) + 12) % 12]}${octave}`
}

const stripAccents = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const BY_BASE = new Map(NOTE_NAMES_PT.map((name, i) => [stripAccents(name), i]))

/** Inverse of midiToNoteName; accepts "do4", "Fá#3", "Lá-1". Returns null if not a note. */
export function noteNameToMidi(text: string): number | null {
  const m = /^\s*([A-Za-zÀ-ÿ]+#?)\s*(-?\d+)\s*$/.exec(text)
  if (!m) return null
  const semitone = BY_BASE.get(stripAccents(m[1]))
  if (semitone === undefined) return null
  return (Number(m[2]) + 1) * 12 + semitone
}

export const formatRange = (low: number, high: number) => `${midiToNoteName(low)} – ${midiToNoteName(high)}`

/** "Fá# menor" shifted by +2 semitones -> "Sol# menor". Returns the input if it cannot be parsed. */
export function transposeKeyName(key: string, semitones: number): string {
  const m = /^(\S+)\s+(maior|menor)$/.exec(key.trim())
  const idx = m ? NOTE_NAMES_PT.indexOf(m[1] as (typeof NOTE_NAMES_PT)[number]) : -1
  if (!m || idx < 0) return key
  return `${NOTE_NAMES_PT[(((idx + semitones) % 12) + 12) % 12]} ${m[2]}`
}

export const formatShift = (n: number) => (n > 0 ? `+${n}` : String(n))
