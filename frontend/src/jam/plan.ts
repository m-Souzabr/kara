/** Playlist items that someone picked, in playlist order (songs nobody sings are skipped). */
export function songsToPlay<T extends { song: { id: string } }>(items: T[], picks: Record<string, string[]>): T[] {
  return items.filter((i) => (picks[i.song.id]?.length ?? 0) > 0)
}

/** Toggle one player on a song's pick list. */
export function togglePick(picks: Record<string, string[]>, songId: string, playerKey: string): Record<string, string[]> {
  const cur = picks[songId] ?? []
  return { ...picks, [songId]: cur.includes(playerKey) ? cur.filter((k) => k !== playerKey) : [...cur, playerKey] }
}

/** Remove a player from every pick list. */
export function dropPlayer(picks: Record<string, string[]>, playerKey: string): Record<string, string[]> {
  return Object.fromEntries(Object.entries(picks).map(([song, keys]) => [song, keys.filter((k) => k !== playerKey)]))
}
