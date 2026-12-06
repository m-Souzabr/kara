import { ListPlus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { addPlaylistItem, createPlaylist, listPlaylists, type PlaylistSummary } from '@/api/playlists'
import { NameDialog } from '@/components/NameDialog'
import { buttonVariants } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { t } from '@/i18n/pt-BR'
import { cn } from '@/lib/utils'

export function AddToPlaylistMenu({ songId }: { songId: string }) {
  const [lists, setLists] = useState<PlaylistSummary[]>([])
  const [open, setOpen] = useState(false)
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    if (open) listPlaylists().then(setLists).catch(() => undefined)
  }, [open])

  async function addTo(p: { id: number; name: string }) {
    try {
      await addPlaylistItem(p.id, songId)
      toast.success(t.playlists.added(p.name))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <>
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger aria-label={t.playlists.addToPlaylist} className={cn(buttonVariants({ variant: 'ghost', size: 'icon' }))}>
          <ListPlus />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {lists.map((p) => (
            <DropdownMenuItem key={p.id} onClick={() => void addTo(p)}>{p.name}</DropdownMenuItem>
          ))}
          {lists.length > 0 && <DropdownMenuSeparator />}
          <DropdownMenuItem onClick={() => setCreating(true)}>{t.playlists.create}…</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <NameDialog open={creating} title={t.playlists.create} onClose={() => setCreating(false)} onSubmit={async (name) => { const p = await createPlaylist(name); await addTo(p) }} />
    </>
  )
}
