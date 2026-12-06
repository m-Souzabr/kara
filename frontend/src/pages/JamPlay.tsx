import { Loader2, LogOut } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { getJam, type JamState } from '@/api/jams'
import { engine } from '@/audio/engine'
import { CountdownScreen } from '@/components/CountdownScreen'
import { GameResult } from '@/components/GameResult'
import { Avatar } from '@/components/ProfileSwitcher'
import { LyricsView } from '@/components/player/LyricsView'
import { PitchLine } from '@/components/player/PitchLine'
import { Button } from '@/components/ui/button'
import { useGameMic } from '@/game/useGameMic'
import { toggleFullscreen, usePosition, useShortcuts } from '@/hooks'
import { t } from '@/i18n/pt-BR'
import { flushSaves, useGame } from '@/store/game'
import { usePlayer } from '@/store/player'

/**
 * Play mode (issue #14): only the song, the lyrics and the note line. No mixer, key, lyrics-offset
 * or settings controls. Space pauses, Enter skips the countdown, F toggles fullscreen.
 */
export function JamPlay() {
  const navigate = useNavigate()
  const jam = useGame((s) => s.jam)
  const result = useGame((s) => s.result)
  const { song, timing, loadState, loadError, playing, lyricsOffsetMs, pitchShift, queue, queueIndex, phase } = usePlayer()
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

  useGameMic(!!jam, exit)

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
      {phase === 'end' && !result && <JamSummary jamId={jam.id} onDone={exit} />}
      <GameResult />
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
            <Button size="icon-sm" variant="ghost" className="ml-auto opacity-30 hover:opacity-100" aria-label={t.jam.exit} title={t.jam.exit} onClick={() => { if (window.confirm(t.jam.confirmExit)) exit() }}><LogOut /></Button>
          </header>
          <div className="relative min-h-0 flex-1 overflow-hidden rounded-lg border bg-surface" data-playing={playing}>
            {song.lyrics?.length ? (
              <LyricsView lines={song.lyrics} position={position} offsetMs={lyricsOffsetMs} words={timing?.words} notes={timing?.notes ?? undefined} />
            ) : (
              <p className="grid h-full place-items-center text-muted-foreground">{t.player.noLyrics}</p>
            )}
          </div>
          {timing?.notes?.length ? (
            <div className="h-32 shrink-0 overflow-hidden rounded-lg border bg-surface"><PitchLine notes={timing.notes} shift={pitchShift} /></div>
          ) : null}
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

function JamSummary({ jamId, onDone }: { jamId: number; onDone: () => void }) {
  const [state, setState] = useState<JamState | null>(null)
  useEffect(() => {
    void flushSaves().then(() => getJam(jamId)).then(setState).catch(() => undefined)
  }, [jamId])
  return (
    <div role="dialog" aria-label={t.jam.finished} className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 bg-background p-8 text-center">
      <p className="text-5xl font-bold text-brand">{t.jam.finished}</p>
      {state?.standings.length === 0 && <p className="text-muted-foreground">{t.jam.noScores}</p>}
      <ol className="w-full max-w-md space-y-2">
        {state?.standings.map((s, i) => (
          <li key={s.id} className="flex items-center gap-3 rounded-lg border bg-surface p-3">
            <span className="w-6 text-lg font-bold text-muted-foreground">{i + 1}</span>
            <Avatar name={s.name} color={s.color} />
            <span className="flex-1 truncate text-left font-medium">{s.name}</span>
            <span className="text-sm text-muted-foreground">{t.game.ranking.songs(s.songs)}</span>
            <span className="w-12 text-right text-2xl font-bold tabular-nums text-brand">{s.score}</span>
          </li>
        ))}
      </ol>
      <Button size="lg" className="h-12 px-6 text-base" onClick={onDone}>{t.jam.back}</Button>
    </div>
  )
}
