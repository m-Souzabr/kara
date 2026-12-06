import { ArrowLeft, Loader2, Mic, Repeat, Square, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { deleteTake, getPhraseHistory, getTake, listTakes, uploadTake, type PhraseHistory, type TakeDetail, type TakeSummary } from '@/api/coach'
import { engine, getAudioContext } from '@/audio/engine'
import type { Suggestion } from '@/coach/drills'
import { loadCalibration } from '@/coach/latency'
import { guideForPass, isListeningPass, type GuideMode } from '@/coach/practice'
import { encodeWav, resample, startRecorder, type LiveFrame, type Recorder, type Recording } from '@/coach/recorder'
import { scoreColor } from '@/coach/score'
import { Diagnosis } from '@/components/coach/Diagnosis'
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

type Mode = 'setup' | 'running' | 'uploading' | 'analyzing'
const PREROLL_S = 2
const TAKE_RATE = 16000
const GUIDE_DEFAULT = 0.3
const MAX_PASSES = 12
const SPEEDS = [0.7, 0.85, 1]

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

interface Pass {
  n: number
  listening: boolean
  /** Song position = a + (ctxTime - T0) * speed while this pass plays. */
  a: number
  T0: number
  startCtx: number
}

interface RepEntry {
  n: number
  takeId: number | null
  score: number | null
  status: 'uploading' | 'analyzing' | 'ready' | 'error'
}

/** Rehearse a song or a stretch of it (once, or looping for practice), recording the voice; then the diagnosis (issue #15). */
export function CoachSong() {
  const { songId = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const profileId = useProfiles((s) => s.activeId)
  const { song, timing, loadState, loadError, open, playing, progress } = usePlayer()
  const [mode, setMode] = useState<Mode>('setup')
  const [guide, setGuide] = useState(GUIDE_DEFAULT)
  const [guideMode, setGuideMode] = useState<GuideMode>('fixed')
  const [speed, setSpeed] = useState(1)
  const [fromLine, setFromLine] = useState<number | null>(null)
  const [toLine, setToLine] = useState<number | null>(null)
  const [live, setLive] = useState<LiveFrame>({ level: 0, midi: null, t: 0 })
  const [history, setHistory] = useState<TakeSummary[]>([])
  const [take, setTake] = useState<TakeDetail | null>(null)
  const [pass, setPass] = useState<Pass | null>(null)
  const [looping, setLooping] = useState(false)
  const [reps, setReps] = useState<RepEntry[]>([])
  const [challenge, setChallenge] = useState(false)
  const [phraseHistory, setPhraseHistory] = useState<Record<string, PhraseHistory> | null>(null)
  const recorder = useRef<Recorder | null>(null)
  const passRef = useRef<Pass | null>(null)
  const ending = useRef(false)
  const position = usePosition(loadState === 'ready' && (playing || mode === 'running'))

  // Load the song into the engine (standalone, not a playlist queue).
  useEffect(() => {
    const st = usePlayer.getState()
    if (st.queue.length) st.exitQueue()
    void open(songId)
    return () => {
      recorder.current?.stop()
      recorder.current = null
      void engine.pause()
      void engine.setSpeed(1)
      usePlayer.setState({ playing: false })
      engine.setVolume('vocals', usePlayer.getState().mix.vocals)
    }
  }, [songId, open])

  useEffect(() => {
    if (loadState === 'ready' && mode === 'setup') engine.setVolume('vocals', guide)
  }, [guide, loadState, mode])
  useEffect(() => {
    if (loadState === 'ready') void engine.setSpeed(speed)
  }, [speed, loadState])

  const refreshHistory = useCallback(async () => {
    if (profileId === null) return
    try {
      const list = await listTakes(profileId, songId)
      setHistory(list)
      setReps((rs) => rs.map((r) => {
        const h = list.find((x) => x.id === r.takeId)
        return h && h.status !== 'analyzing' ? { ...r, status: h.status, score: h.score } : r
      }))
    } catch {
      /* keep the previous list */
    }
  }, [profileId, songId])
  useEffect(() => { void refreshHistory() }, [refreshHistory])

  // Practice repetitions are analysed in the background: poll until all have a score.
  const pending = reps.some((r) => r.status === 'analyzing')
  useEffect(() => {
    if (!pending) return
    const timer = setInterval(() => void refreshHistory(), 2000)
    return () => clearInterval(timer)
  }, [pending, refreshHistory])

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
          setMode((m) => (m === 'running' ? m : 'analyzing'))
          timer = setTimeout(() => void poll(), 1500)
          return
        }
        setMode((m) => (m === 'running' ? m : 'setup'))
        if (detail.song_id !== songId) {
          // A link with the wrong song: open the take on its own song.
          navigate(`/coach/${detail.song_id}?take=${detail.id}`, { replace: true })
          return
        }
        setTake(detail)
        if (profileId !== null) getPhraseHistory(songId, profileId).then(setPhraseHistory).catch(() => setPhraseHistory(null))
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
  }, [takeParam, refreshHistory, profileId, songId, navigate])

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

  /** Sends one sung pass; resolves with the new take id. */
  const uploadPass = useCallback(async (rec: Recording, p: Pass): Promise<number | null> => {
    if (profileId === null || !song) return null
    const calibration = loadCalibration()
    const latencyMs = calibration?.latencyMs ?? Math.round((engine.outputLatency() + 0.03) * 1000)
    const sp = engine.playbackSpeed
    // Song time of a recorded sample: the song clock at (sample time - round trip to the microphone).
    let t0 = p.a + (rec.startCtxTime - latencyMs / 1000 - p.T0) * sp
    let samples = rec.samples
    const skip = Math.max(0, Math.round(((section.s - 0.5 - t0) / sp) * rec.sampleRate))
    if (skip > 0) {
      samples = samples.subarray(Math.min(skip, samples.length))
      t0 += (skip / rec.sampleRate) * sp
    }
    if (samples.length / rec.sampleRate < 2) return null
    const pcm = await resample(samples, rec.sampleRate, TAKE_RATE)
    const created = await uploadTake(
      {
        profile_id: profileId, song_id: song.id, start: t0, end: t0 + (pcm.length / TAKE_RATE) * sp,
        pitch_shift: usePlayer.getState().pitchShift, latency_ms: latencyMs, calibrated: calibration !== null, speed: sp,
      },
      encodeWav(pcm, TAKE_RATE),
    )
    return created.id
  }, [profileId, song, section])

  const beginPass = useCallback(async (n: number) => {
    const listening = isListeningPass(guideMode, n)
    engine.setVolume('vocals', guideForPass(guideMode, guide, n))
    engine.seek(Math.max(0, section.s - PREROLL_S))
    if (!engine.playing) await engine.play()
    const ctx = getAudioContext()
    const p = { n, listening, a: engine.positionAt(ctx.currentTime), T0: ctx.currentTime, startCtx: ctx.currentTime }
    passRef.current = p
    setPass(p)
    usePlayer.setState({ playing: true })
  }, [guideMode, guide, section])

  async function start(loop: boolean) {
    if (profileId === null || !song) return
    setTake(null)
    if (params.get('take')) setParams({}, { replace: true })
    try {
      recorder.current = await startRecorder(setLive)
    } catch (e) {
      toast.error(micErrorMessage(e))
      return
    }
    setLooping(loop)
    setReps([])
    ending.current = false
    setMode('running')
    await beginPass(0)
  }

  /** Ends the current pass (sending it when it was sung) and either loops or stops. */
  const endPass = useCallback(async (stop: boolean) => {
    if (ending.current) return
    ending.current = true
    const p = passRef.current
    const rec = recorder.current
    const last = stop || !looping || (p?.n ?? 0) + 1 >= MAX_PASSES
    if (last) {
      recorder.current = null
      passRef.current = null
      await engine.pause()
      usePlayer.setState({ playing: false })
      setLive({ level: 0, midi: null, t: 0 })
      setPass(null)
    }
    let recording: Recording | null = null
    if (rec && p && !p.listening) recording = last ? rec.stop() : rec.cut(p.startCtx)
    else if (last) rec?.stop()
    if (!last && p) void beginPass(p.n + 1)
    ending.current = false
    if (!recording || !p) {
      if (last) setMode('setup')
      return
    }
    if (!looping) setMode('uploading')
    setReps((rs) => [...rs, { n: p.n, takeId: null, score: null, status: 'uploading' }])
    try {
      const id = await uploadPass(recording, p)
      if (id === null) {
        setReps((rs) => rs.filter((r) => r.n !== p.n))
        if (!looping) {
          toast.error(t.coach.tooShort)
          setMode('setup')
        }
        return
      }
      setReps((rs) => rs.map((r) => (r.n === p.n ? { ...r, takeId: id, status: 'analyzing' } : r)))
      if (!looping) {
        setMode('analyzing')
        setParams({ take: String(id) })
      } else if (last) {
        setMode('setup')
      }
    } catch (e) {
      toast.error((e as Error).message)
      setReps((rs) => rs.map((r) => (r.n === p.n ? { ...r, status: 'error' } : r)))
      if (!looping || last) setMode('setup')
    }
  }, [looping, beginPass, uploadPass, setParams])

  // Each pass ends by itself at the end of the stretch (or of the song).
  useEffect(() => {
    if (mode !== 'running' || !pass) return
    if (position >= section.e + 0.3 || (!engine.playing && position >= engine.duration - 0.1)) void endPass(false)
  }, [mode, pass, position, section, endPass])

  function practice(s: Suggestion) {
    if (s.phrases?.length) {
      setFromLine(Math.min(...s.phrases))
      setToLine(Math.max(...s.phrases))
    }
    setGuideMode(s.mode === 'echo' ? 'echo' : s.mode === 'fade' ? 'fade' : 'fixed')
    setSpeed(s.mode === 'slow' ? 0.85 : 1)
    // Challenge: no guide voice at all; otherwise make sure the guide is audible again.
    setChallenge(s.mode === 'challenge')
    setGuide((g) => (s.mode === 'challenge' ? 0 : g || GUIDE_DEFAULT))
    setParams({}, { replace: true })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  // Coming from the daily plan: ?phrases=3,4&mode=slow|fade|echo|challenge presets the practice.
  const preset = params.get('phrases')
  useEffect(() => {
    if (!preset || !lines.length) return
    const phrases = preset.split(',').map(Number).filter((n) => Number.isInteger(n) && lines[n])
    const mode = params.get('mode')
    if (phrases.length) practice({ kind: 'practice', problem: null, phrases, mode: mode === 'fade' || mode === 'echo' || mode === 'challenge' ? mode : 'slow' })
    // Runs once per preset; practice() clears the query.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset, lines.length])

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
  const select = 'mt-1 block h-8 max-w-64 rounded-lg border bg-surface px-2 text-sm'
  const segmented = (active: boolean) => cn('rounded-lg border px-2.5 py-1 text-sm', active ? 'border-brand bg-brand text-brand-foreground' : 'hover:bg-accent')
  const sungReps = reps.filter((r) => r.status !== 'error')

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
            <select className={select} disabled={busy} value={fromLine ?? ''} onChange={(e) => {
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
              <select className={select} disabled={busy} value={toLine ?? fromLine} onChange={(e) => setToLine(Number(e.target.value))}>
                {sung.filter((l) => l.i >= fromLine).map((l) => <option key={l.i} value={l.i}>{fmt(l.t)} · {l.text}</option>)}
              </select>
            </label>
          )}
          <label className="min-w-48 flex-1 text-sm">
            {t.coach.guide}: {Math.round(guide * 100)}%
            <Slider className="mt-3" value={[guide * 100]} min={0} max={100} step={5} disabled={busy} onValueChange={(v) => setGuide((Array.isArray(v) ? v[0] : v) / 100)} aria-label={t.coach.guide} />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <div className="flex items-center gap-2 text-sm" role="group" aria-label={t.coach.practice.speed}>
            <span className="text-muted-foreground">{t.coach.practice.speed}</span>
            {SPEEDS.map((v) => (
              <button key={v} type="button" disabled={busy || (v !== 1 && !engine.pitchSupported)} className={segmented(speed === v)} aria-pressed={speed === v} onClick={() => setSpeed(v)}>{Math.round(v * 100)}%</button>
            ))}
          </div>
          <div className="flex items-center gap-2 text-sm" role="group" aria-label={t.coach.practice.guideMode}>
            <span className="text-muted-foreground">{t.coach.practice.guideMode}</span>
            {(['fixed', 'fade', 'echo'] as const).map((g) => (
              <button key={g} type="button" disabled={busy} title={t.coach.practice.modeHint[g]} className={segmented(guideMode === g)} aria-pressed={guideMode === g} onClick={() => setGuideMode(g)}>{t.coach.practice.modes[g]}</button>
            ))}
          </div>
        </div>
        <p className="text-xs text-muted-foreground">{t.coach.practice.modeHint[guideMode]}</p>
        {challenge && guide === 0 && <p className="text-sm font-medium text-brand">{t.coach.practice.challengeOn}</p>}
        <p className="text-xs text-warning">{t.coach.headphones}</p>
        <div className="flex flex-wrap items-center gap-3">
          {mode === 'running' ? (
            <Button size="lg" variant="destructive" onClick={() => void endPass(true)}><Square />{t.coach.stop}</Button>
          ) : (
            <>
              <Button size="lg" disabled={busy} onClick={() => void start(false)}><Mic />{t.coach.record} ({fmt(section.s)}–{fmt(section.e)})</Button>
              <Button size="lg" variant="secondary" disabled={busy} onClick={() => void start(true)}><Repeat />{t.coach.practice.loop}</Button>
            </>
          )}
          {mode === 'running' && pass && (
            <div className="flex min-w-48 flex-1 items-center gap-4">
              {looping && (
                <p className={cn('rounded-full px-3 py-1 text-sm font-medium', pass.listening ? 'bg-muted' : 'bg-brand text-brand-foreground')}>
                  {t.coach.practice.pass(pass.n + 1)} · {pass.listening ? t.coach.practice.listen : t.coach.practice.sing}
                </p>
              )}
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
        {looping && sungReps.length > 0 && (
          <div className="space-y-1">
            <p className="text-sm text-muted-foreground">{t.coach.practice.reps}</p>
            <ol className="flex flex-wrap gap-2">
              {sungReps.map((r, i) => (
                <li key={r.n}>
                  <button type="button" disabled={r.status !== 'ready' || mode === 'running'} onClick={() => r.takeId && setParams({ take: String(r.takeId) })} className="flex items-center gap-1 rounded-lg border px-2 py-1 text-sm disabled:cursor-default">
                    <span className="text-muted-foreground">{i + 1}.</span>
                    {r.status === 'ready' ? <strong className={cn('tabular-nums', scoreColor(r.score))}>{r.score ?? '—'}</strong> : <Loader2 className="size-3 animate-spin" />}
                  </button>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>

      {(mode === 'running' || !take) && song.lyrics?.length ? (
        <div className={cn('relative h-72 overflow-hidden rounded-lg border bg-surface', mode !== 'running' && 'opacity-80')}>
          <LyricsView lines={song.lyrics} position={mode === 'running' ? position : section.s} offsetMs={song.lyrics_offset_ms} words={timing?.words} notes={timing?.notes ?? undefined} align={timing?.align} />
        </div>
      ) : null}

      {take?.status === 'ready' && mode === 'setup' && (
        <Diagnosis
          key={take.id}
          take={take}
          previousScore={previousScore}
          history={phraseHistory}
          onRetry={(phrase) => practice({ kind: 'practice', problem: null, phrases: [phrase.index], mode: 'slow' })}
          onPractice={practice}
          onDrill={(s) => navigate(`/coach/treino?kind=${s.kind}&take=${take.id}`)}
        />
      )}

      <section className="space-y-2">
        <h2 className="text-lg font-medium">{t.coach.history}</h2>
        {history.length === 0 && <p className="text-sm text-muted-foreground">{t.coach.noTakes}</p>}
        <ul className="divide-y rounded-lg border bg-surface">
          {history.map((h) => (
            <li key={h.id} className={cn('flex items-center gap-3 px-3 py-2 text-sm', h.id === takeParam && 'bg-accent')}>
              <span className={cn('w-10 text-right text-lg font-bold tabular-nums', scoreColor(h.score))}>{h.status === 'analyzing' ? <Loader2 className="ml-auto size-4 animate-spin" /> : h.score ?? '—'}</span>
              <span className="text-muted-foreground">{new Date(h.created_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</span>
              <span className="text-muted-foreground">{fmt(h.start)}–{fmt(h.end)}{h.speed !== 1 ? ` · ${Math.round(h.speed * 100)}%` : ''}</span>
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
