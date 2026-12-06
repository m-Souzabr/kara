import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { t } from '@/i18n/pt-BR'
import { usePlayer } from '@/store/player'

export function EndScreen() {
  const navigate = useNavigate()
  const { repeatQueue, exitQueue, close, playlistId } = usePlayer()
  return (
    <div role="dialog" aria-label={t.queue.end} className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-8 bg-background p-8 text-center">
      <p className="text-6xl font-bold text-brand">{t.queue.end}</p>
      <div className="flex gap-3">
        <Button size="lg" className="h-12 px-6 text-base" onClick={() => void repeatQueue()}>{t.queue.repeat}</Button>
        <Button
          size="lg"
          variant="secondary"
          className="h-12 px-6 text-base"
          onClick={() => {
            const back = playlistId ? `/playlists/${playlistId}` : '/'
            exitQueue()
            close()
            navigate(back)
          }}
        >
          {t.queue.back}
        </Button>
      </div>
    </div>
  )
}
