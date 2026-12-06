import { useEffect, useMemo, useRef } from 'react'
import type { AlignedLine, LyricLine, TimedNote, TimedWord } from '@/api/songs'
import { buildLine, fill, type KaraokeLine } from '@/lyrics/karaoke'
import { syncLines } from '@/lyrics/sync'
import { currentIndex, interlude } from '@/lyrics/timeline'
import { cn } from '@/lib/utils'

function Dots({ lit }: { lit: number }) {
  return (
    <span aria-label="Intervalo instrumental" className="inline-flex gap-3">
      {[1, 2, 3].map((n) => (
        <span key={n} className={cn('size-5 rounded-full transition-colors', n <= lit ? 'bg-brand shadow-[0_0_12px_var(--accent)]' : 'bg-muted-foreground/30')} />
      ))}
    </span>
  )
}

const NO_WORDS: TimedWord[] = []
const NO_NOTES: TimedNote[] = []

/** The current line with a left-to-right fill that advances syllable by syllable. */
function KaraokeText({ line, position }: { line: KaraokeLine; position: number }) {
  return (
    <>
      {line.words.map((word, wi) => (
        <span key={wi}>
          {wi > 0 && ' '}
          <span className="inline-block whitespace-nowrap">
            {word.syllables.map((syl, si) => (
              <span key={si} className="relative inline-block whitespace-pre">
                <span className="text-foreground/70">{syl.text}</span>
                <span aria-hidden className="absolute left-0 top-0 overflow-hidden whitespace-pre text-brand" style={{ width: `${fill(syl, position) * 100}%` }}>{syl.text}</span>
              </span>
            ))}
          </span>
        </span>
      ))}
    </>
  )
}

export function LyricsView({ lines: rawLines, position, offsetMs: rawOffset, words = NO_WORDS, notes = NO_NOTES, align = null, highlight = 'syllable' }: { lines: LyricLine[]; position: number; offsetMs: number; words?: TimedWord[]; notes?: TimedNote[]; align?: (AlignedLine | null)[] | null; highlight?: 'syllable' | 'line' }) {
  // All times below are on the audio clock: the offset is already applied by syncLines.
  const lines = useMemo(() => syncLines(rawLines, align, rawOffset), [rawLines, align, rawOffset])
  const offsetMs = 0
  const box = useRef<HTMLDivElement>(null)
  const rows = useRef<(HTMLElement | null)[]>([])
  const idx = currentIndex(lines, position, offsetMs)
  const gap = interlude(lines, idx, position, offsetMs)
  const anchor = Math.max(idx, 0)
  const karaoke = useMemo(() => (highlight === 'syllable' && idx >= 0 ? buildLine(lines, idx, words, offsetMs, notes, align?.[idx] ?? null) : null), [highlight, lines, idx, words, offsetMs, notes, align])
  const showGapRow = gap.active && lines[idx]?.text.trim() !== ''

  // Smoothly keep the current row centred.
  useEffect(() => {
    const container = box.current
    const el = rows.current[anchor]
    if (!container || !el) return
    container.scrollTo({ top: el.offsetTop - container.clientHeight / 2 + el.clientHeight / 2, behavior: 'smooth' })
  }, [anchor, gap.active])

  return (
    <div ref={box} className="absolute inset-0 overflow-hidden text-center [mask-image:linear-gradient(transparent,black_20%,black_80%,transparent)]">
      <div style={{ paddingBlock: '40vh' }} className="space-y-6">
        {idx < 0 && gap.active && <div className="py-4"><Dots lit={gap.dots} /></div>}
        {lines.map((line, i) => {
          const dist = i - idx
          const blank = line.text.trim() === ''
          return (
            <div key={i}>
              <p
                ref={(el) => { rows.current[i] = el }}
                aria-current={dist === 0 ? 'true' : undefined}
                className={cn(
                  'mx-auto max-w-[90%] font-bold leading-tight transition-all duration-300',
                  dist === 0 ? 'scale-100 text-foreground [text-shadow:0_0_24px_var(--accent)]' : 'scale-90 text-muted-foreground',
                  dist === 1 && 'opacity-70',
                  dist === 2 && 'opacity-45',
                  dist > 2 && 'opacity-25',
                  dist === -1 && 'opacity-40',
                  dist < -1 && 'opacity-15',
                )}
                style={{ fontSize: 'var(--lyric-size)' }}
              >
                {dist === 0 && karaoke ? <KaraokeText line={karaoke} position={position} /> : blank ? '♪' : line.text}
              </p>
              {dist === 0 && showGapRow && (
                <div className="mt-6 text-4xl text-brand">{gap.dots > 0 ? <Dots lit={gap.dots} /> : '♪'}</div>
              )}
              {dist === 0 && blank && gap.dots > 0 && <div className="mt-6"><Dots lit={gap.dots} /></div>}
            </div>
          )
        })}
      </div>
    </div>
  )
}
