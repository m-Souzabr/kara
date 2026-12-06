/** Approximate Portuguese syllable splitting (enough for karaoke highlighting; not a hyphenation dictionary). */

const BASE: Record<string, string> = { á: 'a', à: 'a', â: 'a', ã: 'a', é: 'e', ê: 'e', í: 'i', ó: 'o', ô: 'o', õ: 'o', ú: 'u', ü: 'u' }
const base = (c: string) => BASE[c] ?? c
const VOWELS = new Set('aeiouy')
const STRONG = new Set('aeo')
/** Consonant pairs that stay together at the start of a syllable. */
const CLUSTERS = new Set(['ch', 'lh', 'nh', 'bl', 'br', 'cl', 'cr', 'dr', 'fl', 'fr', 'gl', 'gr', 'pl', 'pr', 'tr', 'vr'])

/** Split one word into syllables; the pieces always concatenate back to `word` (punctuation stays attached). */
export function splitSyllables(word: string): string[] {
  const chars = Array.from(word)
  const low = chars.map((c) => c.toLowerCase())
  const letter = low.map((c) => /\p{L}/u.test(c))
  const vowel = low.map((c, i) => letter[i] && VOWELS.has(base(c)))
  // "qu"/"gu" + vowel: the u is part of the consonant sound (quando, guerra).
  for (let i = 1; i < chars.length - 1; i++) {
    if (low[i] !== 'u' || !vowel[i + 1]) continue
    if (low[i - 1] === 'q' || (low[i - 1] === 'g' && ['e', 'é', 'ê', 'i', 'í'].includes(low[i + 1]))) vowel[i] = false
  }
  const cuts: number[] = [] // indices where a new syllable starts
  const nuclei: [number, number][] = [] // [start, end) vowel groups, hiatus already separated
  let i = 0
  while (i < chars.length) {
    if (!vowel[i]) {
      i++
      continue
    }
    const start = i
    while (i + 1 < chars.length && vowel[i + 1] && !isHiatus(low[i], low[i + 1])) i++
    nuclei.push([start, i + 1])
    i++
  }
  for (let k = 1; k < nuclei.length; k++) {
    const prevEnd = nuclei[k - 1][1]
    const nextStart = nuclei[k][0]
    const gap = nextStart - prevEnd
    if (gap === 0) cuts.push(nextStart)
    else if (gap === 1) cuts.push(prevEnd)
    else {
      const pair = `${base(low[nextStart - 2])}${base(low[nextStart - 1])}`
      cuts.push(CLUSTERS.has(pair) ? nextStart - 2 : nextStart - 1)
    }
  }
  const out: string[] = []
  let from = 0
  for (const cut of cuts) {
    out.push(chars.slice(from, cut).join(''))
    from = cut
  }
  out.push(chars.slice(from).join(''))
  return out.filter((s) => s !== '')
}

/** Two adjacent vowels that belong to different syllables (coelho, saúde) but not nasal diphthongs (ão, õe). */
function isHiatus(a: string, b: string): boolean {
  if (a === 'ã' || a === 'õ') return false
  if (b === 'í' || b === 'ú') return true
  return STRONG.has(base(a)) && STRONG.has(base(b))
}
