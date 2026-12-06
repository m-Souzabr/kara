import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { formatDuration } from '@/lib/format'
import { t } from '@/i18n/pt-BR'
import { reasonText, useGame } from '@/store/game'
import { usePlayer } from '@/store/player'

/** End-of-song result (issue #13): final score, pitch/follow split, main reason and the lines to practise. */
export function GameResult() {
  const { result, dismiss } = useGame()

  function close() {
    dismiss()
    // The countdown to the next song was waiting for the result to be read.
    const st = usePlayer.getState()
    if (st.phase === 'countdown') usePlayer.setState({ countdownPaused: false })
  }

  if (!result) return null
  const { score } = result
  const reason = score.reason
  const where = reason?.where ? ` ${t.game.where[reason.where]}` : ''
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t.game.resultTitle}: {result.title}</DialogTitle>
          <DialogDescription>{result.singers.join(' · ')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 text-center">
          <div>
            <p className="text-sm uppercase tracking-wide text-muted-foreground">{t.game.finalScore}</p>
            <p className="text-7xl font-bold tabular-nums text-brand" data-testid="final-score">{score.score}</p>
          </div>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-lg border p-2"><p className="text-muted-foreground">{t.game.pitch}</p><p className="text-2xl font-bold tabular-nums">{score.pitch}</p></div>
            <div className="rounded-lg border p-2"><p className="text-muted-foreground">{t.game.follow}</p><p className="text-2xl font-bold tabular-nums">{score.follow}</p></div>
          </div>
          {reason && (
            <div className="rounded-lg border bg-surface-raised p-3 text-left">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">{t.game.mainReason}</p>
              <p className="text-lg font-medium">{reasonText(reason.kind)}{reason.kind !== 'perfect' && where}</p>
              {reason.kind !== 'perfect' && <p className="text-sm text-muted-foreground">−{reason.loss} pts</p>}
              {score.problems.length > 0 && (
                <div className="mt-2">
                  <p className="text-sm text-muted-foreground">{t.game.problems}</p>
                  <ul className="mt-1 space-y-1 text-sm">
                    {score.problems.map((p) => (
                      <li key={`${p.t}-${p.text}`} className="flex gap-2">
                        <span className="w-12 shrink-0 tabular-nums text-muted-foreground">{formatDuration(p.t)}</span>
                        <span className="min-w-0 flex-1 truncate">{p.text || '♪'}</span>
                        <span className="shrink-0 text-muted-foreground">−{p.loss}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
          {result.saveError && <p role="alert" className="text-sm text-danger">{t.game.saveFailed}</p>}
        </div>
        <DialogFooter>
          <Button onClick={close}>{t.game.close}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
