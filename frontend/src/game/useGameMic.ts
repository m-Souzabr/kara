import { useEffect } from 'react'
import { toast } from 'sonner'
import { engine } from '@/audio/engine'
import { t } from '@/i18n/pt-BR'
import { micErrorMessage, startMic } from '@/pitch/mic'
import { recordFrame, useGame } from '@/store/game'

/** Keeps the microphone open while `active` and records what is sung against song time. */
export function useGameMic(active: boolean, onFail?: () => void) {
  useEffect(() => {
    if (!active) return
    let stop: (() => void) | undefined
    let cancelled = false
    startMic((frame) => {
      const game = useGame.getState()
      game.setLive(frame.midi)
      // The mic hears the singer `latency` after the song position they were reacting to.
      if (engine.playing) recordFrame(engine.position() - game.latencyMs / 1000, frame.midi)
    })
      .then((stopFn) => {
        if (cancelled) stopFn()
        else stop = stopFn
      })
      .catch((e) => {
        toast.error(`${micErrorMessage(e)} ${t.game.micFail}`)
        onFail?.()
      })
    return () => {
      cancelled = true
      stop?.()
      useGame.getState().setLive(null)
    }
  }, [active, onFail])
}
