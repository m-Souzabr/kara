/** Pure queue helpers (no React), shared by the player store and screens. */
export interface QueueSong {
  id: string
  title: string
  artist: string
}
export interface QueueItem {
  itemId: number
  song: QueueSong
}

export const hasNext = (queue: QueueItem[], index: number) => index + 1 < queue.length
export const hasPrevious = (index: number) => index > 0

/** Next song plus the following ones (the countdown shows next + 2 more). */
export function upcoming(queue: QueueItem[], index: number, count = 3): QueueItem[] {
  return queue.slice(index + 1, index + 1 + count)
}

/** Move an element within an array (used by drag-and-drop and the ↑/↓ buttons). */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list
  const copy = list.slice()
  const [item] = copy.splice(from, 1)
  copy.splice(to, 0, item)
  return copy
}
