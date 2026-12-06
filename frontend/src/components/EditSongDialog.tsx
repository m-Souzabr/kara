import { useState } from 'react'
import { toast } from 'sonner'
import { patchSong, type Song } from '@/api/songs'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { t } from '@/i18n/pt-BR'

export function EditSongDialog({ song, onClose, onSaved }: { song: Song | null; onClose: () => void; onSaved: () => void }) {
  return (
    <Dialog open={!!song} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent>{song && <EditForm key={song.id} song={song} onClose={onClose} onSaved={onSaved} />}</DialogContent>
    </Dialog>
  )
}

function EditForm({ song, onClose, onSaved }: { song: Song; onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState(song.title)
  const [artist, setArtist] = useState(song.artist)
  const [language, setLanguage] = useState(song.language ?? '')

  async function save() {
    try {
      await patchSong(song.id, { title, artist, language })
      toast.success(t.editSong.saved)
      onSaved()
      onClose()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <>
      <DialogHeader><DialogTitle>{t.editSong.title}</DialogTitle></DialogHeader>
      <label className="block text-sm">{t.addSong.artist}<Input value={artist} onChange={(e) => setArtist(e.target.value)} /></label>
      <label className="block text-sm">{t.addSong.songTitle}<Input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      <label className="block text-sm">{t.addSong.language} (pt, en, es…)<Input value={language} onChange={(e) => setLanguage(e.target.value)} /></label>
      <DialogFooter>
        <Button disabled={!title.trim()} onClick={() => void save()}>{t.common.save}</Button>
      </DialogFooter>
    </>
  )
}
