import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { ArrowDown, ArrowLeft, ArrowUp, GripVertical, Play, Plus, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { addPlaylistItem, getPlaylist, removePlaylistItem, reorderPlaylist, type PlaylistDetail as Detail, type PlaylistItem } from '@/api/playlists'
import { listSongs, type Song } from '@/api/songs'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { formatDuration } from '@/lib/format'
import { t } from '@/i18n/pt-BR'
import { usePlayer } from '@/store/player'
import type { QueueItem } from '@/store/queue'

export function PlaylistDetail() {
  const { id } = useParams()
  const pid = Number(id)
  const navigate = useNavigate()
  const startQueue = usePlayer((s) => s.startQueue)
  const [detail, setDetail] = useState<Detail | null>(null)
  const [picking, setPicking] = useState(false)

  const load = useCallback(async () => {
    try {
      setDetail(await getPlaylist(pid))
    } catch (e) {
      toast.error((e as Error).message)
      navigate('/playlists')
    }
  }, [pid, navigate])
  useEffect(() => { void load() }, [load])

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }))

  /** Optimistic reorder with rollback if the server rejects it. */
  async function applyOrder(items: PlaylistItem[]) {
    if (!detail) return
    const previous = detail
    setDetail({ ...detail, items })
    try {
      setDetail(await reorderPlaylist(pid, items.map((i) => i.id)))
    } catch (e) {
      setDetail(previous)
      toast.error((e as Error).message)
    }
  }

  function onDragEnd(e: DragEndEvent) {
    if (!detail || !e.over || e.active.id === e.over.id) return
    const from = detail.items.findIndex((i) => i.id === e.active.id)
    const to = detail.items.findIndex((i) => i.id === e.over!.id)
    void applyOrder(arrayMove(detail.items, from, to))
  }

  function move(index: number, delta: number) {
    if (!detail) return
    const to = index + delta
    if (to < 0 || to >= detail.items.length) return
    void applyOrder(arrayMove(detail.items, index, to))
  }

  async function remove(item: PlaylistItem) {
    try {
      setDetail(await removePlaylistItem(pid, item.id))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  async function add(song: Song) {
    try {
      setDetail(await addPlaylistItem(pid, song.id))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  async function play(startIndex: number) {
    if (!detail?.items.length) return
    const queue: QueueItem[] = detail.items.map((i) => ({ itemId: i.id, song: { id: i.song.id, title: i.song.title, artist: i.song.artist } }))
    const started = startQueue(pid, queue, startIndex) // sets the queue synchronously
    navigate(`/tocar/${queue[startIndex].song.id}`)
    await started
  }

  if (!detail) return <p className="text-muted-foreground">{t.common.loading}</p>
  return (
    <section className="space-y-4">
      <Link to="/playlists" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />{t.playlists.back}</Link>
      <div className="flex items-center gap-3">
        <div className="mr-auto">
          <h1 className="text-2xl font-bold">{detail.name}</h1>
          <p className="text-sm text-muted-foreground">{t.playlists.songs(detail.song_count)} · {formatDuration(detail.total_duration_sec)}</p>
        </div>
        <Button variant="secondary" onClick={() => setPicking(true)}><Plus />{t.playlists.addSong}</Button>
        <Button size="lg" className="h-10 px-5 text-base" disabled={!detail.items.length} onClick={() => void play(0)}><Play />{t.playlists.start}</Button>
      </div>

      {detail.items.length === 0 ? (
        <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">{t.playlists.emptyDetail}</p>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={detail.items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
            <ol className="space-y-2">
              {detail.items.map((item, index) => (
                <Row key={item.id} item={item} index={index} last={index === detail.items.length - 1} onMove={move} onRemove={() => void remove(item)} onPlay={() => void play(index)} />
              ))}
            </ol>
          </SortableContext>
        </DndContext>
      )}
      <SongPicker open={picking} onClose={() => setPicking(false)} onPick={add} />
    </section>
  )
}

function Row({ item, index, last, onMove, onRemove, onPlay }: { item: PlaylistItem; index: number; last: boolean; onMove: (i: number, d: number) => void; onRemove: () => void; onPlay: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: item.id })
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={`flex items-center gap-2 rounded-lg border bg-surface p-2 ${isDragging ? 'z-10 opacity-80 shadow-lg' : ''}`}>
      <button type="button" className="cursor-grab touch-none rounded p-1 text-muted-foreground hover:text-foreground" aria-label={t.playlists.drag} {...attributes} {...listeners}><GripVertical className="size-4" /></button>
      <span className="w-6 text-right text-sm tabular-nums text-muted-foreground">{index + 1}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{item.song.title}</p>
        <p className="truncate text-sm text-muted-foreground">{item.song.artist} · {formatDuration(item.song.duration_sec)}</p>
      </div>
      <Button size="sm" variant="secondary" onClick={onPlay}><Play />{t.playlists.startHere}</Button>
      <Button size="icon-sm" variant="ghost" aria-label={t.playlists.moveUp} disabled={index === 0} onClick={() => onMove(index, -1)}><ArrowUp /></Button>
      <Button size="icon-sm" variant="ghost" aria-label={t.playlists.moveDown} disabled={last} onClick={() => onMove(index, 1)}><ArrowDown /></Button>
      <Button size="icon-sm" variant="ghost" aria-label={t.playlists.remove} onClick={onRemove}><X /></Button>
    </li>
  )
}

function SongPicker({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (s: Song) => void }) {
  const [songs, setSongs] = useState<Song[]>([])
  const [q, setQ] = useState('')
  useEffect(() => {
    if (open) listSongs().then((all) => setSongs(all.filter((s) => s.status === 'ready'))).catch(() => undefined)
  }, [open])
  const shown = songs.filter((s) => `${s.title} ${s.artist}`.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent>
        <DialogHeader><DialogTitle>{t.playlists.addSong}</DialogTitle></DialogHeader>
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.library.search} aria-label={t.library.search} autoFocus />
        <ul className="max-h-80 space-y-1 overflow-y-auto">
          {shown.length === 0 && <li className="text-sm text-muted-foreground">{t.playlists.noReady}</li>}
          {shown.map((s) => (
            <li key={s.id}>
              <button type="button" className="flex w-full items-center gap-2 rounded-md p-2 text-left hover:bg-accent" onClick={() => onPick(s)}>
                <Plus className="size-4 text-brand" />
                <span className="truncate font-medium">{s.title}</span>
                <span className="truncate text-sm text-muted-foreground">{s.artist}</span>
              </button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  )
}
