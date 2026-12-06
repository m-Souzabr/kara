import { Loader2, LogOut, SkipForward } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { engine } from '@/audio/engine'
import { CountdownScreen } from '@/components/CountdownScreen'
import { Avatar } from '@/components/ProfileSwitcher'
import { LyricsView } from '@/components/player/LyricsView'
import { Button } from '@/components/ui/button'
import { toggleFullscreen, usePosition, useShortcuts } from '@/hooks'
import { t } from '@/i18n/pt-BR'
import { useGame } from '@/store/game'
import { usePlayer } from '@/store/player'

/**
 * Play mode (issue #14): only the song, the lyrics and the note line. No mixer, key, lyrics-offset
 * or settings controls. Space pauses, Enter skips the countdown, F toggles fullscreen.
 */
export function JamPlay() {
  const navigate = useNavigate()
  const jam = useGame((s) => s.jam)
  const { song, timing, loadState, loadError, playing, lyricsOffsetMs, queue, queueIndex, phase } = usePlayer()
  const position = usePosition(loadState === 'ready')

  const leave = useCallback(() => {
    const st = usePlayer.getState()
    st.exitQueue()
    st.close()
    useGame.getState().setJam(null)
  }, [])
  const exit = useCallback(() => {
    leave()
    navigate('/jam')
  }, [leave, navigate])

  // Leaving the page by any route ends the jam (deferred so React StrictMode's remount does not).
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      setTimeout(() => { if (!alive.current) leave() }, 0)
    }
  }, [leave])


  const pastHalf = engine.duration > 0 && position / engine.duration > 0.5
  const preloadNext = usePlayer((s) => s.preloadNext)
  useEffect(() => { if (pastHalf) preloadNext() }, [pastHalf, queueIndex, preloadNext])

  const handlers = useMemo(() => {
    const st = usePlayer.getState
    return phase === 'countdown'
      ? { onSpace: () => st().toggleCountdownPause(), onEnter: () => st().skipCountdown(), onFullscreen: toggleFullscreen }
      : phase === 'end' ? {} : { onSpace: () => void st().togglePlay(), onFullscreen: toggleFullscreen }
  }, [phase])
  useShortcuts(handlers)

  if (!jam || queue.length === 0) return <Navigate to="/jam" replace />
  const singersOf = (songId: string) => jam.players.filter((p) => jam.picks.find((k) => k.song_id === songId)?.player_ids.includes(p.id))
  const next = queue[queueIndex + 1]

  return (
    <div className="fixed inset-0 z-40 flex flex-col gap-3 bg-background p-4">
      {phase === 'countdown' && <CountdownScreen />}
      {phase === 'end' && <JamSummary onDone={exit} />}
      {loadState === 'error' && <p className="m-auto text-danger">{loadError}</p>}
      {loadState !== 'error' && (loadState !== 'ready' || !song) && <Loader2 className="m-auto size-10 animate-spin text-brand" />}
      {loadState === 'ready' && song && (
        <>
          <header className="group flex items-center gap-4">
            <div className="min-w-0">
              <h1 className="truncate text-2xl font-bold">{song.title}</h1>
              <p className="truncate text-muted-foreground">{song.artist}</p>
            </div>
            <ul className="flex items-center gap-2">
              {singersOf(song.id).map((p) => (
                <li key={p.id} className="flex items-center gap-2 rounded-full border py-1 pl-1 pr-3" style={{ borderColor: p.color }}>
                  <Avatar name={p.name} color={p.color} /><span className="font-medium">{p.name}</span>
                </li>
              ))}
            </ul>
            <Button variant="secondary" className="ml-auto" title={t.jam.skip} aria-label={t.jam.skip} disabled={phase !== 'playing'} onClick={() => void usePlayer.getState().skipSong()}><SkipForward />{t.jam.skipShort}</Button>
            <Button size="icon-sm" variant="ghost" className="opacity-30 hover:opacity-100" aria-label={t.jam.exit} title={t.jam.exit} onClick={() => { if (window.confirm(t.jam.confirmExit)) exit() }}><LogOut /></Button>
          </header>
          <div className="relative min-h-0 flex-1 overflow-hidden rounded-lg border bg-surface" data-playing={playing}>
            {song.lyrics?.length ? (
              <LyricsView lines={song.lyrics} position={position} offsetMs={lyricsOffsetMs} words={timing?.words} notes={timing?.notes ?? undefined} align={timing?.align} />
            ) : (
              <p className="grid h-full place-items-center text-muted-foreground">{t.player.noLyrics}</p>
            )}
          </div>
          <footer className="flex items-center gap-4 text-sm text-muted-foreground">
            <div className="h-1 flex-1 overflow-hidden rounded bg-muted"><div className="h-full bg-brand" style={{ width: `${engine.duration ? (position / engine.duration) * 100 : 0}%` }} /></div>
            {next && (
              <span className="flex min-w-0 items-center gap-2 truncate">
                {t.queue.countdownNext}: <strong className="truncate text-foreground">{next.song.title}</strong>
                {singersOf(next.song.id).map((p) => <Avatar key={p.id} name={p.name} color={p.color} className="size-5" />)}
              </span>
            )}
          </footer>
        </>
      )}
    </div>
  )
}

function JamSummary({ onDone }: { onDone: () => void }) {
  return (
    <div role="dialog" aria-label={t.jam.finished} className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 bg-background p-8 text-center">
      <p className="text-5xl font-bold text-brand">{t.jam.finished}</p>
      <Button size="lg" className="h-12 px-6 text-base" onClick={onDone}>{t.jam.back}</Button>
    </div>
  )
}
