import { Mic, Play, Trash2, UserPlus, Users } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { createJam } from '@/api/jams'
import { getPlaylist, listPlaylists, type PlaylistDetail, type PlaylistSummary } from '@/api/playlists'
import { Avatar } from '@/components/ProfileSwitcher'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { dropPlayer, songsToPlay, togglePick } from '@/jam/plan'
import { t } from '@/i18n/pt-BR'
import { TOLERANCES, useGame } from '@/store/game'
import { usePlayer } from '@/store/player'
import { useProfiles } from '@/store/profile'
import type { QueueItem } from '@/store/queue'

const PALETTE = ['#8b5cf6', '#ec4899', '#f59e0b', '#22c55e', '#06b6d4', '#ef4444']

interface Player {
  key: string
  name: string
  color: string
  profileId?: number
}

let counter = 0
const nextKey = () => `p${++counter}`

/** Jam session setup (issue #14): players, playlist and who sings which song. */
export function JamSetup() {
  const navigate = useNavigate()
  const profiles = useProfiles((s) => s.profiles)
  const { tolerance, latencyMs, setTolerance, setLatency, setJam } = useGame()
  const [players, setPlayers] = useState<Player[]>([])
  const [guest, setGuest] = useState('')
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([])
  const [playlist, setPlaylist] = useState<PlaylistDetail | null>(null)
  const [picks, setPicks] = useState<Record<string, string[]>>({})
  const [busy, setBusy] = useState(false)

  // Coming back here ends any running jam.
  useEffect(() => {
    const st = usePlayer.getState()
    if (st.queue.length || st.song) {
      st.exitQueue()
      st.close()
    }
    setJam(null)
    listPlaylists().then(setPlaylists).catch((e: Error) => toast.error(e.message))
  }, [setJam])

  async function choosePlaylist(id: number | null) {
    setPicks({})
    if (id === null) return setPlaylist(null)
    try {
      setPlaylist(await getPlaylist(id))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const color = () => PALETTE[players.length % PALETTE.length]
  const addProfile = (id: number) => {
    const p = profiles.find((x) => x.id === id)
    if (p) setPlayers([...players, { key: nextKey(), name: p.name, color: p.color, profileId: p.id }])
  }
  const addGuest = () => {
    if (!guest.trim()) return
    setPlayers([...players, { key: nextKey(), name: guest.trim(), color: color() }])
    setGuest('')
  }
  const removePlayer = (key: string) => {
    setPlayers(players.filter((p) => p.key !== key))
    setPicks(dropPlayer(picks, key))
  }

  const items = playlist ? songsToPlay(playlist.items, picks) : []
  const canStart = players.length > 0 && items.length > 0 && !busy
  const freeProfiles = profiles.filter((p) => !players.some((x) => x.profileId === p.id))

  async function start() {
    if (!playlist) return
    setBusy(true)
    try {
      const jam = await createJam({
        playlist_id: playlist.id,
        players: players.map((p) => ({ name: p.name, color: p.color, profile_id: p.profileId })),
        picks: items.map((i) => ({ song_id: i.song.id, player_indexes: picks[i.song.id].map((k) => players.findIndex((p) => p.key === k)) })),
      })
      setJam(jam)
      const queue: QueueItem[] = items.map((i) => ({ itemId: i.id, song: { id: i.song.id, title: i.song.title, artist: i.song.artist } }))
      void usePlayer.getState().startQueue(playlist.id, queue, 0)
      navigate('/jam/jogo')
    } catch (e) {
      toast.error((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <section className="mx-auto max-w-3xl space-y-6">
      <h1 className="flex items-center gap-2 text-2xl font-bold"><Mic className="text-brand" />{t.jam.title}</h1>
      <p className="text-muted-foreground">{t.jam.intro}</p>

      <div className="space-y-3 rounded-lg border bg-surface p-4">
        <h2 className="flex items-center gap-2 font-medium"><Users className="size-4" />{t.jam.players}</h2>
        <ul className="flex flex-wrap gap-2">
          {players.map((p) => (
            <li key={p.key} className="flex items-center gap-2 rounded-full border py-1 pl-1 pr-2">
              <Avatar name={p.name} color={p.color} />
              <span className="text-sm">{p.name}</span>
              {p.profileId === undefined && <span className="text-xs text-muted-foreground">({t.jam.guest})</span>}
              <button type="button" aria-label={t.jam.removePlayer(p.name)} className="text-muted-foreground hover:text-danger" onClick={() => removePlayer(p.key)}><Trash2 className="size-3.5" /></button>
            </li>
          ))}
          {players.length === 0 && <li className="text-sm text-muted-foreground">{t.jam.noPlayers}</li>}
        </ul>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm">
            {t.jam.addProfile}
            <select
              className="mt-1 block h-9 rounded-lg border bg-surface px-2"
              value=""
              disabled={freeProfiles.length === 0}
              onChange={(e) => e.target.value && addProfile(Number(e.target.value))}
            >
              <option value="">{t.jam.pickProfile}</option>
              {freeProfiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); addGuest() }}>
            <label className="text-sm">
              {t.jam.addGuest}
              <Input className="mt-1" value={guest} maxLength={40} placeholder={t.jam.guestName} onChange={(e) => setGuest(e.target.value)} />
            </label>
            <Button type="submit" variant="secondary" disabled={!guest.trim()}><UserPlus />{t.profiles.add}</Button>
          </form>
        </div>
      </div>

      <div className="space-y-3 rounded-lg border bg-surface p-4">
        <h2 className="font-medium">{t.jam.playlist}</h2>
        <select className="block h-9 w-full rounded-lg border bg-surface px-2" value={playlist?.id ?? ''} onChange={(e) => void choosePlaylist(e.target.value ? Number(e.target.value) : null)}>
          <option value="">{t.jam.pickPlaylist}</option>
          {playlists.map((p) => <option key={p.id} value={p.id}>{p.name} ({t.playlists.songs(p.song_count)})</option>)}
        </select>
        {playlist && (
          playlist.items.length === 0 ? <p className="text-sm text-muted-foreground">{t.playlists.emptyDetail}</p> : (
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">{t.jam.pickHint}</p>
              <ul className="space-y-1">
                {playlist.items.map((item) => {
                  const chosen = picks[item.song.id] ?? []
                  return (
                    <li key={item.id} className="flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{item.song.title}</p>
                        <p className="truncate text-xs text-muted-foreground">{item.song.artist}</p>
                      </div>
                      {players.map((p) => (
                        <button
                          key={p.key}
                          type="button"
                          aria-pressed={chosen.includes(p.key)}
                          aria-label={`${p.name}: ${item.song.title}`}
                          title={p.name}
                          onClick={() => setPicks(togglePick(picks, item.song.id, p.key))}
                          className={`rounded-full border-2 p-0.5 transition ${chosen.includes(p.key) ? 'opacity-100' : 'opacity-30 hover:opacity-70'}`}
                          style={{ borderColor: chosen.includes(p.key) ? p.color : 'transparent' }}
                        >
                          <Avatar name={p.name} color={p.color} />
                        </button>
                      ))}
                      {players.length > 1 && (
                        <Button size="sm" variant="ghost" onClick={() => setPicks({ ...picks, [item.song.id]: chosen.length === players.length ? [] : players.map((p) => p.key) })}>{t.jam.everyone}</Button>
                      )}
                    </li>
                  )
                })}
              </ul>
            </div>
          )
        )}
      </div>

      <div className="space-y-3 rounded-lg border bg-surface p-4">
        <h2 className="font-medium">{t.jam.scoring}</h2>
        <p className="text-sm text-warning">{t.game.headphones}</p>
        <div className="flex flex-wrap items-end gap-4">
          <label className="text-sm">
            {t.game.tolerance}
            <select className="mt-1 block h-8 rounded-lg border bg-surface px-2 text-sm" value={tolerance} onChange={(e) => setTolerance(Number(e.target.value))}>
              {TOLERANCES.map((v) => <option key={v} value={v}>{t.game.toleranceOption(v)}</option>)}
            </select>
          </label>
          <label className="text-sm">
            {t.game.latency}
            <input type="number" min={0} max={1000} step={10} value={latencyMs} className="mt-1 block h-8 w-24 rounded-lg border bg-surface px-2 text-sm" onChange={(e) => setLatency(Number(e.target.value))} />
          </label>
          <p className="min-w-40 flex-1 text-xs text-muted-foreground">{t.game.latencyHint}</p>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <Button size="lg" className="h-11 px-6 text-base" disabled={!canStart} onClick={() => void start()}><Play />{t.jam.start}</Button>
        {!canStart && !busy && <p className="text-sm text-muted-foreground">{t.jam.needMore}</p>}
        {canStart && <p className="text-sm text-muted-foreground">{t.jam.willPlay(items.length)}</p>}
      </div>
    </section>
  )
}
