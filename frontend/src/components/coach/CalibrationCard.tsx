import { Headphones, Loader2 } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { CLICKS, measureLatency, speakersHeard } from '@/coach/calibrate'
import { loadCalibration, saveCalibration, type Calibration } from '@/coach/latency'
import { t } from '@/i18n/pt-BR'
import { micErrorMessage } from '@/pitch/mic'

type Step = 'idle' | 'tone' | 'claps'

/** Headphone check + round-trip latency (issue #15). Stored per computer. */
export function CalibrationCard({ onChange }: { onChange?: (c: Calibration) => void }) {
  const [saved, setSaved] = useState(loadCalibration)
  const [step, setStep] = useState<Step>('idle')
  const [click, setClick] = useState(0)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  async function run() {
    setMessage(null)
    try {
      setStep('tone')
      if (await speakersHeard()) {
        setMessage({ kind: 'error', text: t.coach.calibration.speakers })
        return
      }
      setStep('claps')
      setClick(0)
      const ms = await measureLatency(setClick)
      if (ms === null) {
        setMessage({ kind: 'error', text: t.coach.calibration.failed })
        return
      }
      const c = { latencyMs: ms, headphones: true, at: new Date().toISOString() }
      saveCalibration(c)
      setSaved(c)
      onChange?.(c)
      setMessage({ kind: 'ok', text: t.coach.calibration.saved(ms) })
    } catch (e) {
      setMessage({ kind: 'error', text: micErrorMessage(e) })
    } finally {
      setStep('idle')
    }
  }

  return (
    <div className="space-y-3 rounded-lg border bg-surface p-4">
      <h2 className="flex items-center gap-2 font-medium"><Headphones className="size-4 text-brand" />{t.coach.calibration.title}</h2>
      <p className="text-sm text-muted-foreground">
        {saved ? t.coach.calibration.done(saved.latencyMs, new Date(saved.at).toLocaleDateString('pt-BR')) : t.coach.calibration.none}
      </p>
      {step === 'tone' && <p className="text-sm">{t.coach.calibration.toneStep}</p>}
      {step === 'claps' && (
        <div className="space-y-2">
          <p className="text-sm">{t.coach.calibration.clapStep}</p>
          <div className="flex gap-2" aria-live="polite" aria-label={t.coach.calibration.clicks(click, CLICKS)}>
            {Array.from({ length: CLICKS }, (_, i) => (
              <span key={i} className={`size-4 rounded-full ${i < click ? 'bg-brand' : 'bg-muted'}`} />
            ))}
          </div>
        </div>
      )}
      {message && <p role={message.kind === 'error' ? 'alert' : 'status'} className={`text-sm ${message.kind === 'error' ? 'text-danger' : 'text-success'}`}>{message.text}</p>}
      <Button variant="secondary" disabled={step !== 'idle'} onClick={() => void run()}>
        {step !== 'idle' && <Loader2 className="animate-spin" />}
        {saved ? t.coach.calibration.redo : t.coach.calibration.start}
      </Button>
    </div>
  )
}
