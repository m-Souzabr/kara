import { FastForward, Maximize, Pause, Play, Rewind, SkipBack, SkipForward } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import { toggleFullscreen } from '@/hooks'
import { t } from '@/i18n/pt-BR'
import { formatDuration } from '@/lib/format'
import { usePlayer } from '@/store/player'
import { hasNext, hasPrevious } from '@/store/queue'

export function Transport({ position, duration }: { position: number; duration: number }) {
  const { playing, togglePlay, seek, seekBy, queue, queueIndex, previous, advance } = usePlayer()
  const inQueue = queue.length > 0
  const [dragging, setDragging] = useState<number | null>(null)
  const shown = dragging ?? position
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3">
        <span className="w-12 text-right text-sm tabular-nums text-muted-foreground">{formatDuration(shown)}</span>
        <Slider
          aria-label="Posição"
          min={0}
          max={Math.max(1, Math.floor(duration * 10))}
          step={1}
          value={[Math.floor(shown * 10)]}
          onValueChange={(v) => setDragging((Array.isArray(v) ? v[0] : v) / 10)}
          onValueCommitted={(v) => {
            seek((Array.isArray(v) ? v[0] : v) / 10)
            setDragging(null)
          }}
        />
        <span className="w-12 text-sm tabular-nums text-muted-foreground">{formatDuration(duration)}</span>
      </div>
      <div className="flex items-center justify-center gap-2">
        {inQueue && (
          <Button size="icon-lg" variant="ghost" aria-label={t.player.previous} disabled={!hasPrevious(queueIndex)} onClick={() => void previous()}><SkipBack /></Button>
        )}
        <Button size="icon-lg" variant="ghost" aria-label={t.player.rewind} onClick={() => seekBy(-5)}><Rewind /></Button>
        <Button size="icon-lg" className="size-12 rounded-full" aria-label={playing ? t.player.pause : t.player.play} onClick={() => void togglePlay()}>
          {playing ? <Pause className="size-5" /> : <Play className="size-5" />}
        </Button>
        <Button size="icon-lg" variant="ghost" aria-label={t.player.forward} onClick={() => seekBy(5)}><FastForward /></Button>
        {inQueue && (
          <Button size="icon-lg" variant="ghost" aria-label={t.player.next} disabled={!hasNext(queue, queueIndex)} onClick={() => void advance()}><SkipForward /></Button>
        )}
        <Button size="icon-lg" variant="ghost" aria-label={t.player.fullscreen} className="ml-4" onClick={toggleFullscreen}><Maximize /></Button>
      </div>
    </div>
  )
}
