import { Activity, AlertCircle, Loader2, Music, Pencil, Play, Plus, RotateCw, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { deleteSong, listSongs, reanalyzeSong, retrySong, type Song } from '@/api/songs'
import { AddToPlaylistMenu } from '@/components/AddToPlaylistMenu'
import { MatchBadge } from '@/components/MatchBadge'
import { AddSongDialog } from '@/components/AddSongDialog'
import { EditSongDialog } from '@/components/EditSongDialog'
import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { formatDuration } from '@/lib/format'
import { cn } from '@/lib/utils'
import { formatRange } from '@/pitch/notes'
import { t } from '@/i18n/pt-BR'
import { usePlayer } from '@/store/player'
import { useProfiles } from '@/store/profile'
import { bestScores } from '@/api/scores'

const STEP_ORDER = ['downloading', 'separating', 'lyrics', 'aligning', 'analyzing']

export function Library() {
  const [songs, setSongs] = useState<Song[] | null>(null)
  const [query, setQuery] = useState('')
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<Song | null>(null)

  const activeId = useProfiles((s) => s.activeId)
  const [best, setBest] = useState<Record<string, number>>({})

  const refresh = useCallback(async () => {
    try {
      setSongs(await listSongs())
      if (activeId !== null) setBest(await bestScores(activeId))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }, [activeId])

  useEffect(() => { void refresh() }, [refresh])

  const processing = songs?.some((s) => s.status === 'processing') ?? false
  useEffect(() => {
    if (!processing) return
    const id = setInterval(() => void refresh(), 2000)
    return () => clearInterval(id)
  }, [processing, refresh])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (songs ?? []).filter((s) => !q || `${s.title} ${s.artist}`.toLowerCase().includes(q))
  }, [songs, query])

  async function remove(song: Song) {
    if (!window.confirm(t.library.confirmDelete)) return
    try {
      await deleteSong(song.id)
      usePlayer.getState().removeSong(song.id) // stop playback / drop from the queue
      await refresh()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  async function reanalyze(song: Song) {
    const id = toast.loading(t.match.reanalyze + '…')
    try {
      await reanalyzeSong(song.id)
      toast.success(t.match.reanalyzed, { id })
      await refresh()
    } catch (e) {
      toast.error((e as Error).message, { id })
    }
  }

  async function retry(song: Song) {
    try {
      await retrySong(song.id)
      await refresh()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <section className="space-y-4">
      <div className="flex items-center gap-3">
        <h1 className="mr-auto text-2xl font-bold">{t.library.title}</h1>
        <Input className="max-w-64" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.library.search} aria-label={t.library.search} />
        <Button onClick={() => setAdding(true)}><Plus />{t.library.add}</Button>
      </div>

      {songs === null ? (
        <p className="text-muted-foreground">{t.common.loading}</p>
      ) : songs.length === 0 ? (
        <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">{t.library.empty}</p>
      ) : filtered.length === 0 ? (
        <p className="text-muted-foreground">{t.library.noResults}</p>
      ) : (
        <ul className="space-y-2">
          {filtered.map((song) => (
            <SongRow key={song.id} song={song} best={best[song.id]} onEdit={() => setEditing(song)} onDelete={() => void remove(song)} onRetry={() => void retry(song)} onReanalyze={() => void reanalyze(song)} />
          ))}
        </ul>
      )}

      <AddSongDialog open={adding} onOpenChange={setAdding} onCreated={() => void refresh()} />
      <EditSongDialog song={editing} onClose={() => setEditing(null)} onSaved={() => void refresh()} />
    </section>
  )
}

function SongRow({ song, best, onEdit, onDelete, onRetry, onReanalyze }: { song: Song; best?: number; onEdit: () => void; onDelete: () => void; onRetry: () => void; onReanalyze: () => void }) {
  const stepIndex = Math.max(0, STEP_ORDER.indexOf(song.step ?? 'downloading'))
  return (
    <li className="flex items-center gap-4 rounded-lg border bg-surface p-3">
      {song.thumbnail_url ? (
        <img src={song.thumbnail_url} alt="" className="h-14 w-24 shrink-0 rounded-md object-cover" />
      ) : (
        <div className="grid h-14 w-24 shrink-0 place-items-center rounded-md bg-surface-raised"><Music className="text-muted-foreground" /></div>
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{song.title}</p>
        <p className="truncate text-sm text-muted-foreground">
          {song.artist} · {formatDuration(song.duration_sec)}
          {song.status === 'ready' && (
            <>
              {' · '}
              {song.pitch_low_midi != null && song.pitch_high_midi != null ? formatRange(song.pitch_low_midi, song.pitch_high_midi) : t.match.unavailable}
              {song.detected_key && ` · ${song.detected_key}`}
            </>
          )}
        </p>
        {song.status === 'ready' && (
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <MatchBadge match={song.match} />
            {best !== undefined && <span className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground" title={t.game.best}>🏆 {best}</span>}
          </div>
        )}
        {song.status === 'processing' && (
          <div className="mt-2 space-y-1">
            <p className="flex items-center gap-2 text-sm text-brand"><Loader2 className="size-4 animate-spin" />{t.library.steps[song.step ?? 'downloading']}</p>
            <Progress value={((stepIndex + 0.5) / STEP_ORDER.length) * 100} />
          </div>
        )}
        {song.status === 'error' && (
          <p className="mt-1 flex items-center gap-2 text-sm text-danger"><AlertCircle className="size-4 shrink-0" />{song.error_message}</p>
        )}
      </div>
      <div className="flex items-center gap-1">
        {song.status === 'ready' && (
          <Link to={`/tocar/${song.id}`} className={cn(buttonVariants({ size: 'sm' }))}><Play />{t.library.play}</Link>
        )}
        {song.status === 'ready' && <AddToPlaylistMenu songId={song.id} />}
        {song.status === 'ready' && <Button size="icon" variant="ghost" aria-label={t.match.reanalyze} title={t.match.reanalyze} onClick={onReanalyze}><Activity /></Button>}
        {song.status === 'error' && <Button size="sm" onClick={onRetry}><RotateCw />{t.common.retry}</Button>}
        <Button size="icon" variant="ghost" aria-label={t.library.edit} onClick={onEdit}><Pencil /></Button>
        <Button size="icon" variant="ghost" aria-label={t.common.delete} onClick={onDelete}><Trash2 /></Button>
      </div>
    </li>
  )
}
