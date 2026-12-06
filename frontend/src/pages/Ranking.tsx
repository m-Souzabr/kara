import { Trophy } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { getRanking, listScores, type RankingRow, type ScoreRecord } from '@/api/scores'
import { listSongs, type Song } from '@/api/songs'
import { Avatar } from '@/components/ProfileSwitcher'
import { t } from '@/i18n/pt-BR'
import { reasonText } from '@/store/game'
import { useActiveProfile } from '@/store/profile'

export function Ranking() {
  const profile = useActiveProfile()
  const [songs, setSongs] = useState<Song[]>([])
  const [songId, setSongId] = useState('')
  const [rows, setRows] = useState<RankingRow[] | null>(null)
  const [history, setHistory] = useState<ScoreRecord[]>([])

  useEffect(() => { listSongs().then(setSongs).catch(() => undefined) }, [])
  useEffect(() => {
    getRanking(songId || undefined).then(setRows).catch((e: Error) => toast.error(e.message))
  }, [songId])
  useEffect(() => {
    if (!profile) return
    listScores({ profileId: profile.id, songId: songId || undefined, limit: 30 }).then(setHistory).catch(() => undefined)
  }, [profile, songId])

  const titleOf = (id: string) => songs.find((s) => s.id === id)?.title ?? '—'

  return (
    <section className="mx-auto max-w-2xl space-y-6">
      <h1 className="flex items-center gap-2 text-2xl font-bold"><Trophy className="text-brand" />{t.game.ranking.title}</h1>
      <label className="block text-sm">
        {t.game.ranking.bySong}
        <select className="mt-1 block h-9 w-full rounded-lg border bg-surface px-2" value={songId} onChange={(e) => setSongId(e.target.value)}>
          <option value="">{t.game.ranking.allSongs}</option>
          {songs.filter((s) => s.status === 'ready').map((s) => <option key={s.id} value={s.id}>{s.title} — {s.artist}</option>)}
        </select>
      </label>
      {rows && rows.length === 0 && <p className="rounded-lg border border-dashed p-6 text-center text-muted-foreground">{t.game.ranking.empty}</p>}
      {rows && rows.length > 0 && (
        <div className="space-y-2">
          {!songId && <p className="text-sm text-muted-foreground">{t.game.ranking.overall}</p>}
          <ol className="space-y-2">
            {rows.map((r, i) => (
              <li key={r.profile_id} className="flex items-center gap-3 rounded-lg border bg-surface p-3">
                <span className="w-6 text-center text-lg font-bold text-muted-foreground">{i + 1}</span>
                <Avatar name={r.name} color={r.color} />
                <span className="flex-1 truncate font-medium">{r.name}{r.profile_id === profile?.id && <span className="ml-2 text-xs text-brand">●</span>}</span>
                {!songId && <span className="text-sm text-muted-foreground">{t.game.ranking.songs(r.songs)}</span>}
                <span className="w-12 text-right text-2xl font-bold tabular-nums text-brand">{r.score}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
      {history.length > 0 && (
        <div className="space-y-2">
          <h2 className="font-medium">{t.game.ranking.history}{profile && ` · ${profile.name}`}</h2>
          <ul className="space-y-1">
            {history.map((h) => (
              <li key={h.id} className="flex items-baseline gap-3 rounded-lg border px-3 py-2 text-sm">
                <span className="w-10 text-xl font-bold tabular-nums">{h.score}</span>
                <span className="min-w-0 flex-1 truncate">{titleOf(h.song_id)}</span>
                {h.details.reason && h.details.reason.kind !== 'perfect' && <span className="hidden truncate text-muted-foreground sm:inline">{reasonText(h.details.reason.kind)}</span>}
                <time className="shrink-0 text-muted-foreground" dateTime={h.created_at}>{new Date(h.created_at).toLocaleDateString('pt-BR')}</time>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
