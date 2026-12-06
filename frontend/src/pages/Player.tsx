import { ArrowLeft, Loader2 } from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { LyricsView } from '@/components/player/LyricsView'
import { LyricsActions } from '@/components/player/LyricsActions'
import { LyricsOffset } from '@/components/player/LyricsOffset'
import { Button } from '@/components/ui/button'
import { MixPanel } from '@/components/player/MixPanel'
import { Transport } from '@/components/player/Transport'
import { CountdownScreen } from '@/components/CountdownScreen'
import { EndScreen } from '@/components/EndScreen'
import { PitchPanel } from '@/components/player/PitchPanel'
import { QueuePanel } from '@/components/player/QueuePanel'
import { Progress } from '@/components/ui/progress'
import { engine } from '@/audio/engine'
import { toggleFullscreen, useFullscreen, usePosition, useShortcuts } from '@/hooks'
import { t } from '@/i18n/pt-BR'
import { hasAlignment } from '@/lyrics/sync'
import { usePlayer } from '@/store/player'
import { useProfiles } from '@/store/profile'

/** Fullscreen: the next songs of the playlist stay visible under the controls. */
function NextUp() {
  const { queue, queueIndex } = usePlayer()
  const next = queue.slice(queueIndex + 1, queueIndex + 4)
  if (!next.length) return null
  return (
    <p className="truncate text-center text-sm text-muted-foreground">
      <span className="mr-2 uppercase">{t.queue.countdownNext}:</span>
      {next.map((q) => q.song.title).join('  ·  ')}
    </p>
  )
}

export function Player() {
  const { id } = useParams()
  const { song, timing, highlight, setHighlight, loadState, loadError, progress, playing, lyricsOffsetMs, open, togglePlay, seekBy, findLyricsAgain, queue, queueIndex, phase, toggleCountdownPause, skipCountdown, preloadNext, exitQueue } = usePlayer()
  const navigate = useNavigate()

  // Route -> player. In queue mode the store drives playback; a different song id means standalone play.
  useEffect(() => {
    if (!id) return
    const st = usePlayer.getState()
    if (st.queue[st.queueIndex]?.song.id === id) return
    if (st.queue.length) st.exitQueue()
    void open(id)
  }, [id, open, exitQueue])

  // Player -> route: keep the URL on the song being played when the queue advances. Only in queue
  // mode, and read from the store (not this render): on mount the render still holds the previous
  // song, which used to send the URL back to it and reopen the old song.
  useEffect(() => {
    const st = usePlayer.getState()
    const current = st.queue[st.queueIndex]?.song.id
    if (st.song && id && current === st.song.id && st.song.id !== id) navigate(`/tocar/${st.song.id}`, { replace: true })
  }, [song, id, navigate])

  // Leaving the player pauses the song (no controls elsewhere); coming back resumes from there.
  useEffect(() => () => {
    if (!usePlayer.getState().playing) return
    void engine.pause()
    usePlayer.setState({ playing: false })
  }, [])

  // Switching profile changes the compatibility verdict (voice range) of the open song.
  const activeProfile = useProfiles((s) => s.activeId)
  const refreshSong = usePlayer((s) => s.refreshSong)
  useEffect(() => { void refreshSong().catch(() => undefined) }, [activeProfile, refreshSong])

  const full = useFullscreen()
  const position = usePosition(loadState === 'ready')
  const duration = engine.duration

  // Preload the next song once past ~50 % so the countdown ends without waiting.
  const pastHalf = duration > 0 && position / duration > 0.5
  useEffect(() => {
    if (queue.length && pastHalf) preloadNext()
  }, [queue.length, queueIndex, pastHalf, preloadNext])

  const handlers = useMemo(
    () =>
      phase === 'countdown'
        ? { onSpace: toggleCountdownPause, onEnter: skipCountdown, onFullscreen: toggleFullscreen }
        : phase === 'end'
          ? {}
          : { onSpace: () => void togglePlay(), onLeft: () => seekBy(-5), onRight: () => seekBy(5), onFullscreen: toggleFullscreen },
    [phase, togglePlay, seekBy, toggleCountdownPause, skipCountdown],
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
    <>
    {phase === 'countdown' && <CountdownScreen />}
    {phase === 'end' && <EndScreen />}
    <section className={full ? 'fixed inset-0 z-40 flex flex-col gap-3 bg-background p-4' : 'flex h-[calc(100vh-6rem)] min-h-[40rem] flex-col gap-4'}>
      <div className="flex items-start gap-3">
        <Link to="/" aria-label={t.player.back} className="mt-1 text-muted-foreground hover:text-foreground"><ArrowLeft /></Link>
        <div>
          <h1 className="text-2xl font-bold">{song.title}</h1>
          <p className="text-muted-foreground">{song.artist}</p>
        </div>
      </div>
      <div className="relative min-h-[30vh] flex-1 overflow-hidden rounded-lg border bg-surface" data-playing={playing}>
        {song.lyrics?.length ? (
          <LyricsView lines={song.lyrics} position={position} offsetMs={lyricsOffsetMs} words={timing?.words} notes={timing?.notes ?? undefined} align={timing?.align} highlight={highlight} />
        ) : (
          <div className="grid h-full place-items-center gap-3 p-6 text-center text-muted-foreground">
            <p>{t.player.noLyrics}</p>
            <Button variant="secondary" onClick={() => void findLyricsAgain().catch(() => undefined)}>{t.player.searchLyricsAgain}</Button>
            <LyricsActions song={song} />
          </div>
        )}
      </div>
      {!full && song.lyrics_warning && <p className="text-center text-sm text-warning">{song.lyrics_warning}</p>}
      {!full && !!song.lyrics?.length && (
        <div className="flex flex-wrap items-center justify-center gap-6">
          <LyricsOffset />
          <LyricsActions song={song} withTranscribe={false} />
          <div className="flex items-center gap-1" role="group" aria-label={t.karaoke.highlight}>
            {(['syllable', 'line'] as const).map((mode) => (
              <Button key={mode} size="sm" variant={highlight === mode ? 'default' : 'secondary'} aria-pressed={highlight === mode} onClick={() => setHighlight(mode)}>
                {t.karaoke[mode]}
              </Button>
            ))}
          </div>
        </div>
      )}
      {!full && !!song.lyrics?.length && highlight === 'syllable' && timing && !hasAlignment(timing.align) && (
        <p className="text-center text-xs text-muted-foreground">{timing.sync_pending ? t.karaoke.syncing : t.karaoke.estimated}</p>
      )}
      <Transport position={position} duration={duration} />
      {full ? (
        <NextUp />
      ) : (
        <>
          <MixPanel />
          <PitchPanel />
          <QueuePanel />
          <p className="text-center text-xs text-muted-foreground">{t.player.shortcuts}</p>
        </>
      )}
    </section>
    </>
  )
}
