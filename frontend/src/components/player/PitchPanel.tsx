import { Minus, Plus } from 'lucide-react'
import { MatchBadge } from '@/components/MatchBadge'
import { Button } from '@/components/ui/button'
import { engine } from '@/audio/engine'
import { t } from '@/i18n/pt-BR'
import { formatRange, formatShift, transposeKeyName } from '@/pitch/notes'
import { usePlayer } from '@/store/player'

export function PitchPanel() {
  const { song, pitchShift, setPitchShift } = usePlayer()
  if (!song) return null
  const supported = engine.pitchSupported
  const suggested = song.match?.verdict === 'shift' || song.match?.verdict === 'out_of_range' ? song.match.suggested_shift ?? 0 : null
  const hasRange = song.pitch_low_midi != null && song.pitch_high_midi != null
  return (
    <section aria-label={t.player.tone} className="space-y-3 rounded-lg border bg-surface p-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-medium">{t.player.tone}</h2>
        <MatchBadge match={song.match} />
        {hasRange && <span className="text-sm text-muted-foreground">{t.match.rangeLabel}: {formatRange(song.pitch_low_midi!, song.pitch_high_midi!)}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="icon-sm" variant="secondary" disabled={!supported || pitchShift <= -12} aria-label={t.player.toneDown} onClick={() => setPitchShift(pitchShift - 1)}><Minus /></Button>
        <span className="w-12 text-center text-lg font-bold tabular-nums" aria-live="polite">{formatShift(pitchShift)}</span>
        <Button size="icon-sm" variant="secondary" disabled={!supported || pitchShift >= 12} aria-label={t.player.toneUp} onClick={() => setPitchShift(pitchShift + 1)}><Plus /></Button>
        <Button size="sm" variant="ghost" disabled={!supported || pitchShift === 0} onClick={() => setPitchShift(0)}>{t.player.toneReset}</Button>
        {suggested !== null && suggested !== pitchShift && (
          <Button size="sm" disabled={!supported} onClick={() => setPitchShift(suggested)}>{t.player.applySuggested(suggested)}</Button>
        )}
      </div>
      {song.detected_key && (
        <p className="text-sm text-muted-foreground">
          {t.player.originalKey}: {song.detected_key} ({t.match.approximate})
          {pitchShift !== 0 && <> · {t.player.resultingKey}: {transposeKeyName(song.detected_key, pitchShift)}</>}
        </p>
      )}
      {song.match?.verdict === 'ok' && <p className="text-sm text-success">{t.match.okHelp}</p>}
      {song.match?.verdict === 'out_of_range' && <p className="text-sm text-danger">{t.match.outHelp(song.match.suggested_shift ?? 0, song.match.overflow ?? 0)}</p>}
      {!supported && <p className="text-sm text-warning">{t.player.noWorklet}</p>}
      <p className="text-xs text-muted-foreground">{t.match.hint}</p>
    </section>
  )
}
