import { ArrowLeft, Loader2 } from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { Link, useParams } from 'react-router-dom'
import { MixPanel } from '@/components/player/MixPanel'
import { Transport } from '@/components/player/Transport'
import { Progress } from '@/components/ui/progress'
import { engine } from '@/audio/engine'
import { toggleFullscreen, usePosition, useShortcuts } from '@/hooks'
import { t } from '@/i18n/pt-BR'
import { usePlayer } from '@/store/player'

export function Player() {
  const { id } = useParams()
  const { song, loadState, loadError, progress, playing, open, togglePlay, seekBy } = usePlayer()

  useEffect(() => {
    if (id) void open(id)
  }, [id, open])

  const position = usePosition(loadState === 'ready')
  const handlers = useMemo(
    () => ({
      onSpace: () => void togglePlay(),
      onLeft: () => seekBy(-5),
      onRight: () => seekBy(5),
      onFullscreen: toggleFullscreen,
    }),
    [togglePlay, seekBy],
  )
  useShortcuts(handlers)

  if (loadState === 'error') {
    return (
      <section className="space-y-3">
        <Link to="/" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />{t.player.back}</Link>
        <p className="text-danger">{loadError}</p>
      </section>
    )
  }
  if (loadState !== 'ready' || !song) {
    return (
      <section className="mx-auto max-w-md space-y-3 pt-16 text-center">
        <Loader2 className="mx-auto size-8 animate-spin text-brand" />
        <p>{t.player.loading}</p>
        <Progress value={progress * 100} />
      </section>
    )
  }

  return (
    <section className="flex min-h-[calc(100vh-8rem)] flex-col gap-6">
      <div className="flex items-start gap-3">
        <Link to="/" aria-label={t.player.back} className="mt-1 text-muted-foreground hover:text-foreground"><ArrowLeft /></Link>
        <div>
          <h1 className="text-2xl font-bold">{song.title}</h1>
          <p className="text-muted-foreground">{song.artist}</p>
        </div>
      </div>
      <div className="grid flex-1 place-items-center rounded-lg border border-dashed p-6 text-muted-foreground" data-playing={playing}>
        {t.player.noLyrics}
      </div>
      <Transport position={position} duration={engine.duration} />
      <MixPanel />
      <p className="text-center text-xs text-muted-foreground">{t.player.shortcuts}</p>
    </section>
  )
}
