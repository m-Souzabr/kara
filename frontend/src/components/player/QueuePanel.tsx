import { ListMusic } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { t } from '@/i18n/pt-BR'
import { usePlayer } from '@/store/player'

export function QueuePanel() {
  const { queue, queueIndex } = usePlayer()
  const [open, setOpen] = useState(false)
  if (!queue.length) return null
  const rest = queue.slice(queueIndex + 1)
  return (
    <aside className="rounded-lg border bg-surface p-3">
      <Button variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ListMusic />{t.queue.title} ({queueIndex + 1}/{queue.length})
      </Button>
      {open && (
        <ol className="mt-2 space-y-1 text-sm">
          {rest.length === 0 && <li className="text-muted-foreground">{t.queue.nothing}</li>}
          {rest.map((item, i) => (
            <li key={item.itemId} className="flex gap-2">
              <span className="w-5 text-right text-muted-foreground">{queueIndex + 2 + i}</span>
              <span className="truncate">{item.song.title}</span>
              <span className="truncate text-muted-foreground">{item.song.artist}</span>
            </li>
          ))}
        </ol>
      )}
    </aside>
  )
}
