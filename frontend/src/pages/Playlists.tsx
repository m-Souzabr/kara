import { ListMusic, Pencil, Plus, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { createPlaylist, deletePlaylist, listPlaylists, renamePlaylist, type PlaylistSummary } from '@/api/playlists'
import { NameDialog } from '@/components/NameDialog'
import { Button } from '@/components/ui/button'
import { formatDuration } from '@/lib/format'
import { t } from '@/i18n/pt-BR'

export function Playlists() {
  const [lists, setLists] = useState<PlaylistSummary[] | null>(null)
  const [creating, setCreating] = useState(false)
  const [renaming, setRenaming] = useState<PlaylistSummary | null>(null)

  const refresh = useCallback(async () => {
    try {
      setLists(await listPlaylists())
    } catch (e) {
      toast.error((e as Error).message)
    }
  }, [])
  useEffect(() => { void refresh() }, [refresh])

  async function remove(p: PlaylistSummary) {
    if (!window.confirm(t.playlists.confirmDelete)) return
    try {
      await deletePlaylist(p.id)
      await refresh()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <section className="space-y-4">
      <div className="flex items-center">
        <h1 className="mr-auto text-2xl font-bold">{t.playlists.title}</h1>
        <Button onClick={() => setCreating(true)}><Plus />{t.playlists.create}</Button>
      </div>
      {lists === null ? (
        <p className="text-muted-foreground">{t.common.loading}</p>
      ) : lists.length === 0 ? (
        <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">{t.playlists.empty}</p>
      ) : (
        <ul className="space-y-2">
          {lists.map((p) => (
            <li key={p.id} className="flex items-center gap-3 rounded-lg border bg-surface p-3">
              <ListMusic className="text-brand" />
              <Link to={`/playlists/${p.id}`} className="min-w-0 flex-1">
                <p className="truncate font-medium">{p.name}</p>
                <p className="text-sm text-muted-foreground">{t.playlists.songs(p.song_count)} · {formatDuration(p.total_duration_sec)}</p>
              </Link>
              <Button size="icon" variant="ghost" aria-label={t.playlists.rename} onClick={() => setRenaming(p)}><Pencil /></Button>
              <Button size="icon" variant="ghost" aria-label={t.common.delete} onClick={() => void remove(p)}><Trash2 /></Button>
            </li>
          ))}
        </ul>
      )}
      <NameDialog open={creating} title={t.playlists.create} onClose={() => setCreating(false)} onSubmit={async (name) => { await createPlaylist(name); await refresh() }} />
      <NameDialog open={!!renaming} title={t.playlists.rename} initial={renaming?.name} onClose={() => setRenaming(null)} onSubmit={async (name) => { if (renaming) await renamePlaylist(renaming.id, name); await refresh() }} />
    </section>
  )
}
