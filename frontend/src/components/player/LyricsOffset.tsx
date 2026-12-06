import { Minus, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { t } from '@/i18n/pt-BR'
import { hasAlignment } from '@/lyrics/sync'
import { usePlayer } from '@/store/player'

const STEP_MS = 500

export function LyricsOffset() {
  const { lyricsOffsetMs, setLyricsOffset } = usePlayer()
  const aligned = usePlayer((s) => hasAlignment(s.timing?.align))
  if (aligned) return <p className="text-sm text-success">{t.karaoke.aligned}</p>
  const label = `${lyricsOffsetMs > 0 ? '+' : lyricsOffsetMs < 0 ? '−' : ''}${(Math.abs(lyricsOffsetMs) / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 1 })} s`
  return (
    <div className="flex items-center justify-center gap-3 text-sm">
      <span className="text-muted-foreground">{t.player.lyricsOffset}</span>
      <Button size="icon-sm" variant="secondary" aria-label={t.player.lyricsEarlier} onClick={() => setLyricsOffset(lyricsOffsetMs - STEP_MS)}><Minus /></Button>
      <span className="w-16 text-center tabular-nums">{label}</span>
      <Button size="icon-sm" variant="secondary" aria-label={t.player.lyricsLater} onClick={() => setLyricsOffset(lyricsOffsetMs + STEP_MS)}><Plus /></Button>
    </div>
  )
}
