import { Mic, Square } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { getVoiceProfile, saveVoiceProfile, type VoiceProfile } from '@/api/voice'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { highMidiFrom, lowMidiFrom, rangeLooksTooNarrow, stableNotes, type Reading } from '@/pitch/calibration'
import { micErrorMessage, startMic } from '@/pitch/mic'
import { formatRange, midiToNoteName } from '@/pitch/notes'
import { t } from '@/i18n/pt-BR'
import { useActiveProfile, useProfiles } from '@/store/profile'

const CAPTURE_MS = 10_000
const NOTE_OPTIONS = Array.from({ length: 61 }, (_, i) => 36 + i) // Dó2..Dó7

type Step = 'idle' | 'low' | 'high' | 'result'

export function MyVoice() {
  const [saved, setSaved] = useState<VoiceProfile | null>(null)
  const [step, setStep] = useState<Step>('idle')
  const [low, setLow] = useState<number | null>(null)
  const [high, setHigh] = useState<number | null>(null)

  const profile = useActiveProfile()
  const reloadProfiles = useProfiles((s) => s.reload)
  useEffect(() => {
    setStep('idle')
    setSaved(null)
    getVoiceProfile().then(setSaved).catch(() => undefined)
  }, [profile?.id])

  const begin = () => { setLow(null); setHigh(null); setStep('low') }

  return (
    <section className="mx-auto max-w-xl space-y-5">
      <h1 className="text-2xl font-bold">{t.myVoice.title}{profile && <span className="ml-2 text-base font-normal text-muted-foreground">· {profile.name}</span>}</h1>
      {step === 'idle' && (
        <div className="space-y-4">
          <p className="text-muted-foreground">{t.myVoice.intro}</p>
          {saved?.low_midi != null && saved.high_midi != null ? (
            <p className="rounded-lg border bg-surface p-4">{t.myVoice.saved}: <strong className="text-brand">{formatRange(saved.low_midi, saved.high_midi)}</strong></p>
          ) : (
            <p className="text-sm text-muted-foreground">{t.myVoice.none}</p>
          )}
          <Button onClick={begin}><Mic />{saved?.low_midi != null ? t.myVoice.redo : t.myVoice.start}</Button>
        </div>
      )}
      {step === 'low' && (
        <CaptureStep key="low" title={t.myVoice.step1Title} text={t.myVoice.step1} onDone={(notes) => { setLow(lowMidiFrom(notes)); setStep('high') }} />
      )}
      {step === 'high' && (
        <CaptureStep key="high" title={t.myVoice.step2Title} text={t.myVoice.step2} onDone={(notes) => { setHigh(highMidiFrom(notes)); setStep('result') }} />
      )}
      {step === 'result' && (
        <Result low={low} high={high} onRedo={begin} onSaved={(p) => { setSaved(p); setStep('idle'); void reloadProfiles() }} />
      )}
    </section>
  )
}

function CaptureStep({ title, text, onDone }: { title: string; text: string; onDone: (notes: number[]) => void }) {
  const [capturing, setCapturing] = useState(false)
  const [note, setNote] = useState<number | null>(null)
  const [level, setLevel] = useState(0)
  const [elapsed, setElapsed] = useState(0)
  const [message, setMessage] = useState<string | null>(null)
  const readings = useRef<Reading[]>([])
  const stopMic = useRef<(() => void) | null>(null)
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined)

  const finish = useCallback(() => {
    stopMic.current?.()
    stopMic.current = null
    clearInterval(timer.current)
    setCapturing(false)
    setNote(null)
    const notes = stableNotes(readings.current)
    if (notes.length === 0) setMessage(t.myVoice.noNotes)
    else onDone(notes)
  }, [onDone])

  useEffect(() => () => { stopMic.current?.(); clearInterval(timer.current) }, [])

  async function begin() {
    setMessage(null)
    readings.current = []
    try {
      stopMic.current = await startMic((frame, reading) => {
        setLevel(frame.level)
        setNote(frame.midi)
        if (reading) readings.current.push(reading)
      })
    } catch (e) {
      setMessage(micErrorMessage(e))
      return
    }
    setCapturing(true)
    setElapsed(0)
    const started = Date.now()
    timer.current = setInterval(() => {
      const ms = Date.now() - started
      setElapsed(ms)
      if (ms >= CAPTURE_MS) finish()
    }, 100)
  }

  return (
    <div className="space-y-4 rounded-lg border bg-surface p-5">
      <h2 className="text-lg font-medium">{title}</h2>
      <p className="text-muted-foreground">{text}</p>
      <div className="text-center">
        <p className="text-sm text-muted-foreground">{t.myVoice.now}</p>
        <p className="h-14 text-5xl font-bold text-brand" aria-live="polite">{note !== null ? midiToNoteName(note) : '—'}</p>
      </div>
      <Progress value={level * 100} aria-label="Nível do microfone" />
      {capturing && <Progress value={(elapsed / CAPTURE_MS) * 100} />}
      {message && <p role="alert" className="text-sm text-danger">{message}</p>}
      {capturing ? (
        <Button onClick={finish}><Square />{t.myVoice.stop}</Button>
      ) : (
        <Button onClick={() => void begin()}><Mic />{t.myVoice.begin}</Button>
      )}
    </div>
  )
}

function NoteSelect({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  return (
    <label className="block text-sm">
      {label}
      <select className="mt-1 h-8 w-full rounded-lg border bg-surface px-2 text-sm" value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {NOTE_OPTIONS.map((n) => <option key={n} value={n}>{midiToNoteName(n)}</option>)}
      </select>
    </label>
  )
}

function Result({ low, high, onRedo, onSaved }: { low: number | null; high: number | null; onRedo: () => void; onSaved: (p: VoiceProfile) => void }) {
  const [lo, setLo] = useState(low ?? 45)
  const [hi, setHi] = useState(high ?? 69)
  const [manual, setManual] = useState(false)
  const invalid = lo >= hi

  async function save() {
    try {
      onSaved(await saveVoiceProfile(lo, hi))
      toast.success(t.myVoice.savedOk)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <div className="space-y-4 rounded-lg border bg-surface p-5">
      <h2 className="text-lg font-medium">{t.myVoice.resultTitle}</h2>
      <p>{t.myVoice.result}: <strong className="text-2xl text-brand">{invalid ? '—' : formatRange(lo, hi)}</strong></p>
      {!invalid && rangeLooksTooNarrow(lo, hi) && <p role="alert" className="text-sm text-warning">{t.myVoice.narrow}</p>}
      {invalid && <p role="alert" className="text-sm text-danger">{t.myVoice.invalid}</p>}
      {manual && (
        <div className="grid grid-cols-2 gap-3">
          <NoteSelect label={t.myVoice.lowest} value={lo} onChange={setLo} />
          <NoteSelect label={t.myVoice.highest} value={hi} onChange={setHi} />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button disabled={invalid} onClick={() => void save()}>{t.myVoice.save}</Button>
        <Button variant="secondary" onClick={onRedo}>{t.myVoice.redo}</Button>
        <Button variant="ghost" onClick={() => setManual(!manual)}>{t.myVoice.manual}</Button>
      </div>
    </div>
  )
}
