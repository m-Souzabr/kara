import { Loader2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { pasteLyrics, transcribeLyrics, type SongDetail } from '@/api/songs'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { t } from '@/i18n/pt-BR'
import { usePlayer } from '@/store/player'

/** Paste / transcribe actions for songs without (or with wrong) lyrics. */
export function LyricsActions({ song, withTranscribe = true }: { song: SongDetail; withTranscribe?: boolean }) {
  const applySong = usePlayer((s) => s.applySong)
  const hasWords = usePlayer((s) => (s.timing?.words.length ?? 0) > 0)
  const syncWordTimes = usePlayer((s) => s.syncWordTimes)
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)

  async function run(job: () => Promise<SongDetail>, close = false) {
    setBusy(true)
    try {
      applySong(await job())
      toast.success(t.player.lyricsSaved)
      if (close) setOpen(false)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="flex flex-wrap justify-center gap-2">
        <Button variant="secondary" disabled={busy} onClick={() => setOpen(true)}>
          {song.lyrics?.length ? t.player.replaceLyrics : t.player.pasteLyrics}
        </Button>
        {!withTranscribe && !!song.lyrics?.length && !hasWords && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                await syncWordTimes()
                toast.success(t.karaoke.syncedWords)
              } catch (e) {
                toast.error((e as Error).message)
              } finally {
                setBusy(false)
              }
            }}
          >
            {busy && <Loader2 className="animate-spin" />}
            {t.karaoke.syncWords}
          </Button>
        )}
        {withTranscribe && (
          <Button variant="secondary" disabled={busy} onClick={() => void run(() => transcribeLyrics(song.id))}>
            {busy && <Loader2 className="animate-spin" />}
            {t.player.transcribe}
          </Button>
        )}
      </div>
      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t.player.pasteTitle}</DialogTitle>
            <DialogDescription>{t.player.pasteHint}</DialogDescription>
          </DialogHeader>
          <Textarea rows={12} value={text} onChange={(e) => setText(e.target.value)} aria-label={t.player.pasteTitle} />
          {busy && <p className="text-sm text-muted-foreground">{t.player.working}</p>}
          <DialogFooter>
            <Button disabled={busy || !text.trim()} onClick={() => void run(() => pasteLyrics(song.id, text), true)}>
              {busy && <Loader2 className="animate-spin" />}
              {t.player.pasteSave}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
