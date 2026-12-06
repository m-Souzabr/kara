import { ArrowLeft, Loader2, Mic, Square, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { deleteTake, getTake, listTakes, uploadTake, type PhraseResult, type TakeDetail, type TakeSummary } from '@/api/coach'
import { engine, getAudioContext } from '@/audio/engine'
import { loadCalibration } from '@/coach/latency'
import { encodeWav, resample, startRecorder, type LiveFrame, type Recorder } from '@/coach/recorder'
import { Diagnosis } from '@/components/coach/Diagnosis'
import { scoreColor } from '@/coach/score'
import { LyricsView } from '@/components/player/LyricsView'
import { Button, buttonVariants } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { Slider } from '@/components/ui/slider'
import { usePosition } from '@/hooks'
import { t } from '@/i18n/pt-BR'
import { cn } from '@/lib/utils'
import { syncLines } from '@/lyrics/sync'
import { micErrorMessage } from '@/pitch/mic'
import { midiToNoteName } from '@/pitch/notes'
import { usePlayer } from '@/store/player'
import { useProfiles } from '@/store/profile'

type Mode = 'setup' | 'recording' | 'uploading' | 'analyzing'
const PREROLL_S = 2
const TAKE_RATE = 16000
const GUIDE_DEFAULT = 0.3

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/** Rehearse a song or a stretch of it, recording the voice; then the diagnosis (issue #15). */
export function CoachSong() {
  const { songId = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const profileId = useProfiles((s) => s.activeId)
  const { song, timing, loadState, loadError, open, playing, progress } = usePlayer()
  const [mode, setMode] = useState<Mode>('setup')
  const [guide, setGuide] = useState(GUIDE_DEFAULT)
  const [fromLine, setFromLine] = useState<number | null>(null)
  const [toLine, setToLine] = useState<number | null>(null)
  const [live, setLive] = useState<LiveFrame>({ level: 0, midi: null })
  const [history, setHistory] = useState<TakeSummary[]>([])
  const [take, setTake] = useState<TakeDetail | null>(null)
  const recorder = useRef<Recorder | null>(null)
  const clock = useRef<{ k: number; end: number } | null>(null)
  const position = usePosition(loadState === 'ready' && (playing || mode === 'recording'))

  // Load the song into the engine (standalone, not a playlist queue).
  useEffect(() => {
    const st = usePlayer.getState()
    if (st.queue.length) st.exitQueue()
    void open(songId)
    return () => {
      recorder.current?.stop()
      recorder.current = null
      void engine.pause()
      usePlayer.setState({ playing: false })
      const mix = usePlayer.getState().mix
      engine.setVolume('vocals', mix.vocals)
    }
  }, [songId, open])

  useEffect(() => {
    if (loadState === 'ready') engine.setVolume('vocals', guide)
  }, [guide, loadState])

  const refreshHistory = useCallback(async () => {
    if (profileId === null) return
    try {
      setHistory(await listTakes(profileId, songId))
    } catch {
      /* keep the previous list */
    }
  }, [profileId, songId])
  useEffect(() => { void refreshHistory() }, [refreshHistory])

  // ?take=ID shows that take's diagnosis.
  const takeParam = Number(params.get('take')) || null
  useEffect(() => {
    if (!takeParam) {
      setTake(null)
      return
    }
    let stop = false
    let timer: ReturnType<typeof setTimeout>
    const poll = async () => {
      try {
        const detail = await getTake(takeParam)
        if (stop) return
        if (detail.status === 'analyzing') {
          setMode('analyzing')
          timer = setTimeout(() => void poll(), 1500)
          return
        }
        setMode('setup')
        setTake(detail)
        if (detail.status === 'error') toast.error(t.coach.analysisFailed)
        void refreshHistory()
      } catch (e) {
        if (!stop) {
          setMode('setup')
          toast.error((e as Error).message)
        }
      }
    }
    void poll()
    return () => {
      stop = true
      clearTimeout(timer)
    }
  }, [takeParam, refreshHistory])

  const lines = useMemo(() => (song?.lyrics ? syncLines(song.lyrics, timing?.align, song.lyrics_offset_ms) : []), [song, timing])
  const sung = useMemo(() => lines.map((l, i) => ({ ...l, i })).filter((l) => l.text.trim() !== ''), [lines])

  /** Song-time range of the chosen stretch. */
  const section = useMemo(() => {
    const duration = engine.duration || song?.duration_sec || 0
    if (fromLine === null || !sung.length) return { s: 0, e: duration }
    const first = lines[fromLine]
    const lastIdx = toLine ?? fromLine
    const nextSung = sung.find((l) => l.i > lastIdx)
    const alignedEnd = timing?.align?.[lastIdx]?.e
    const e = alignedEnd != null ? alignedEnd + 0.8 : nextSung ? nextSung.t : duration
    return { s: Math.max(0, first.t - 0.5), e: Math.min(duration, Math.max(e, first.t + 2)) }
  }, [fromLine, toLine, lines, sung, timing, song])

  async function record() {
    if (profileId === null || !song) return
    setTake(null)
    if (params.get('take')) setParams({}, { replace: true })
    try {
      recorder.current = await startRecorder(setLive)
    } catch (e) {
      toast.error(micErrorMessage(e))
      return
    }
    engine.seek(Math.max(0, section.s - PREROLL_S))
    await engine.play()
    const ctx = getAudioContext()
    clock.current = { k: engine.positionAt(ctx.currentTime) - ctx.currentTime, end: section.e }
    usePlayer.setState({ playing: true })
    setMode('recording')
  }

  const finish = useCallback(async () => {
    const rec = recorder.current?.stop()
    recorder.current = null
    await engine.pause()
    usePlayer.setState({ playing: false })
    setLive({ level: 0, midi: null })
    const map = clock.current
    clock.current = null
    if (!rec || !map || profileId === null || !song) return setMode('setup')
    const calibration = loadCalibration()
    const latencyMs = calibration?.latencyMs ?? Math.round((engine.outputLatency() + 0.03) * 1000)
    // Song time of each recorded sample: the scheduling clock minus the round trip to the microphone.
    let t0 = rec.startCtxTime + map.k - latencyMs / 1000
    let samples = rec.samples
    const skip = Math.max(0, Math.round((section.s - 0.5 - t0) * rec.sampleRate))
    if (skip > 0) {
      samples = samples.subarray(Math.min(skip, samples.length))
      t0 += skip / rec.sampleRate
    }
    if (samples.length / rec.sampleRate < 2) {
      toast.error(t.coach.tooShort)
      return setMode('setup')
    }
    setMode('uploading')
    try {
      const pcm = await resample(samples, rec.sampleRate, TAKE_RATE)
      const created = await uploadTake(
        {
          profile_id: profileId, song_id: song.id, start: t0, end: t0 + pcm.length / TAKE_RATE,
          pitch_shift: usePlayer.getState().pitchShift, latency_ms: latencyMs, calibrated: calibration !== null,
        },
        encodeWav(pcm, TAKE_RATE),
      )
      setMode('analyzing')
      setParams({ take: String(created.id) })
    } catch (e) {
      toast.error((e as Error).message)
      setMode('setup')
    }
  }, [profileId, song, section, setParams])

  // Stop by itself at the end of the stretch (or of the song).
  useEffect(() => {
    if (mode !== 'recording') return
    const map = clock.current
    if (map && (position >= map.end + 0.3 || (!engine.playing && position >= engine.duration - 0.1))) void finish()
  }, [mode, position, finish])

  function retry(phrase: PhraseResult) {
    setFromLine(phrase.index)
    setToLine(phrase.index)
    setParams({}, { replace: true })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function remove(id: number) {
    if (!window.confirm(t.coach.confirmDelete)) return
    try {
      await deleteTake(id)
      if (takeParam === id) setParams({}, { replace: true })
      void refreshHistory()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const previousScore = useMemo(() => {
    if (!take) return null
    const same = history.filter((h) => h.id < take.id && h.status === 'ready' && Math.abs(h.start - take.start) < 3 && Math.abs(h.end - take.end) < 3)
    return same[0]?.score ?? null
  }, [take, history])

  if (loadState === 'error') return <p className="text-danger">{loadError}</p>
  if (loadState !== 'ready' || !song || song.id !== songId)
    return (
      <div className="mx-auto mt-10 max-w-xs space-y-3 text-center">
        <Loader2 className="mx-auto size-8 animate-spin text-brand" />
        <Progress value={progress * 100} aria-label={t.common.loading} />
      </div>
    )

  const busy = mode !== 'setup'
  const sectionLabel = (h: TakeSummary) => `${fmt(h.start)}–${fmt(h.end)}`

  return (
    <section className="space-y-5">
      <div className="flex items-center gap-3">
        <Link to="/coach" aria-label={t.coach.back} title={t.coach.back} className={buttonVariants({ variant: 'ghost', size: 'icon-sm' })}><ArrowLeft /></Link>
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-bold">{song.title}</h1>
          <p className="truncate text-muted-foreground">{song.artist}</p>
        </div>
      </div>

      <div className="space-y-4 rounded-lg border bg-surface p-4">
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm">
            {t.coach.section}: {t.coach.from}
            <select className="mt-1 block h-8 max-w-64 rounded-lg border bg-surface px-2 text-sm" disabled={busy} value={fromLine ?? ''} onChange={(e) => {
              const v = e.target.value === '' ? null : Number(e.target.value)
              setFromLine(v)
              setToLine(v === null ? null : Math.max(v, toLine ?? v))
            }}>
              <option value="">{t.coach.wholeSong}</option>
              {sung.map((l) => <option key={l.i} value={l.i}>{fmt(l.t)} · {l.text}</option>)}
            </select>
          </label>
          {fromLine !== null && (
            <label className="text-sm">
              {t.coach.to}
              <select className="mt-1 block h-8 max-w-64 rounded-lg border bg-surface px-2 text-sm" disabled={busy} value={toLine ?? fromLine} onChange={(e) => setToLine(Number(e.target.value))}>
                {sung.filter((l) => l.i >= fromLine).map((l) => <option key={l.i} value={l.i}>{fmt(l.t)} · {l.text}</option>)}
              </select>
            </label>
          )}
          <label className="min-w-48 flex-1 text-sm">
            {t.coach.guide}: {Math.round(guide * 100)}%
            <Slider className="mt-3" value={[guide * 100]} min={0} max={100} step={5} onValueChange={(v) => setGuide((Array.isArray(v) ? v[0] : v) / 100)} aria-label={t.coach.guide} />
          </label>
        </div>
        <p className="text-xs text-warning">{t.coach.headphones}</p>
        <div className="flex flex-wrap items-center gap-4">
          {mode === 'recording' ? (
            <Button size="lg" variant="destructive" onClick={() => void finish()}><Square />{t.coach.stop}</Button>
          ) : (
            <Button size="lg" disabled={busy} onClick={() => void record()}><Mic />{t.coach.record} ({fmt(section.s)}–{fmt(section.e)})</Button>
          )}
          {mode === 'recording' && (
            <div className="flex min-w-48 flex-1 items-center gap-4">
              <div className="text-center">
                <p className="text-xs text-muted-foreground">{t.coach.nowSinging}</p>
                <p className="h-9 text-3xl font-bold text-brand" aria-live="off">{live.midi !== null ? midiToNoteName(live.midi) : '—'}</p>
              </div>
              <Progress className="flex-1" value={live.level * 100} aria-label="Nível do microfone" />
            </div>
          )}
          {(mode === 'uploading' || mode === 'analyzing') && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />{mode === 'uploading' ? t.coach.uploading : t.coach.analyzing}</p>
          )}
        </div>
      </div>

      {(mode === 'recording' || !take) && song.lyrics?.length ? (
        <div className={cn('relative h-72 overflow-hidden rounded-lg border bg-surface', mode !== 'recording' && 'opacity-80')}>
          <LyricsView lines={song.lyrics} position={mode === 'recording' ? position : section.s} offsetMs={song.lyrics_offset_ms} words={timing?.words} notes={timing?.notes ?? undefined} align={timing?.align} />
        </div>
      ) : null}

      {take?.status === 'ready' && mode === 'setup' && <Diagnosis key={take.id} take={take} previousScore={previousScore} onRetry={retry} />}

      <section className="space-y-2">
        <h2 className="text-lg font-medium">{t.coach.history}</h2>
        {history.length === 0 && <p className="text-sm text-muted-foreground">{t.coach.noTakes}</p>}
        <ul className="divide-y rounded-lg border bg-surface">
          {history.map((h) => (
            <li key={h.id} className={cn('flex items-center gap-3 px-3 py-2 text-sm', h.id === takeParam && 'bg-accent')}>
              <span className={cn('w-10 text-right text-lg font-bold tabular-nums', scoreColor(h.score))}>{h.status === 'analyzing' ? <Loader2 className="ml-auto size-4 animate-spin" /> : h.score ?? '—'}</span>
              <span className="text-muted-foreground">{new Date(h.created_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</span>
              <span className="text-muted-foreground">{sectionLabel(h)}</span>
              <span className="ml-auto flex gap-1">
                <Button size="sm" variant="ghost" disabled={h.status !== 'ready' || busy} onClick={() => setParams({ take: String(h.id) })}>{t.coach.viewTake}</Button>
                <Button size="icon-sm" variant="ghost" aria-label={t.coach.deleteTake} title={t.coach.deleteTake} disabled={busy} onClick={() => void remove(h.id)}><Trash2 /></Button>
              </span>
            </li>
          ))}
        </ul>
      </section>
    </section>
  )
}
