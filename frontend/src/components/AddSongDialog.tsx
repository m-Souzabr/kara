import { Loader2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { createSong, previewSong, type Preview } from '@/api/songs'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { formatDuration } from '@/lib/format'
import { t } from '@/i18n/pt-BR'

const LANGS = ['pt', 'en', 'es', 'fr', 'it', 'de', 'ja', 'ko']

export function AddSongDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; onCreated: () => void }) {
  const [url, setUrl] = useState('')
  const [preview, setPreview] = useState<Preview | null>(null)
  const [artist, setArtist] = useState('')
  const [title, setTitle] = useState('')
  const [language, setLanguage] = useState('')
  const [busy, setBusy] = useState(false)

  function reset() {
    setUrl('')
    setPreview(null)
    setLanguage('')
  }

  async function search() {
    setBusy(true)
    try {
      const p = await previewSong(url)
      setPreview(p)
      setArtist(p.artist)
      setTitle(p.title)
    } catch (e) {
      setPreview(null)
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function process() {
    if (!preview) return
    setBusy(true)
    try {
      await createSong({ url: preview.url, title, artist, language: language || null })
      toast.success(t.addSong.started)
      onCreated()
      onOpenChange(false)
      reset()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const blocked = preview?.existing_song_id || preview?.exceeds_limit
  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) reset() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t.addSong.title}</DialogTitle>
          <DialogDescription>{t.addSong.urlLabel}</DialogDescription>
        </DialogHeader>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (url.trim()) void search() }}>
          <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder={t.addSong.urlPlaceholder} aria-label={t.addSong.urlLabel} autoFocus />
          <Button type="submit" disabled={busy || !url.trim()}>
            {busy && !preview ? <Loader2 className="animate-spin" /> : null}
            {t.addSong.search}
          </Button>
        </form>
        {preview && (
          <div className="space-y-3">
            <div className="flex gap-3">
              {preview.thumbnail && <img src={preview.thumbnail} alt="" className="h-20 w-36 rounded-lg object-cover" />}
              <div className="text-sm text-muted-foreground">
                <p className="line-clamp-2 text-foreground">{preview.raw_title}</p>
                <p>{formatDuration(preview.duration)}</p>
              </div>
            </div>
            {preview.existing_song_id ? (
              <p className="text-sm text-warning">
                {t.addSong.alreadyInLibrary}{' '}
                <Link className="underline" to={`/tocar/${preview.existing_song_id}`} onClick={() => onOpenChange(false)}>{t.addSong.openIt}</Link>
              </p>
            ) : preview.exceeds_limit ? (
              <p className="text-sm text-danger">{t.addSong.tooLong(preview.max_duration_minutes)}</p>
            ) : (
              <>
                <label className="block text-sm">{t.addSong.artist}<Input value={artist} onChange={(e) => setArtist(e.target.value)} /></label>
                <label className="block text-sm">{t.addSong.songTitle}<Input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
                <label className="block text-sm">
                  {t.addSong.language}
                  <select className="mt-1 h-8 w-full rounded-lg border bg-surface px-2 text-sm" value={language} onChange={(e) => setLanguage(e.target.value)}>
                    <option value="">{t.addSong.auto}</option>
                    {LANGS.map((l) => <option key={l} value={l}>{l}</option>)}
                  </select>
                </label>
                <p className="text-xs text-muted-foreground">{t.addSong.cost}</p>
              </>
            )}
          </div>
        )}
        <DialogFooter>
          <Button disabled={!preview || !!blocked || busy || !title.trim()} onClick={() => void process()}>
            {busy && preview ? <Loader2 className="animate-spin" /> : null}
            {t.addSong.process}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
