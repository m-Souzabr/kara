import { Volume2, VolumeX } from 'lucide-react'
import type { StemName } from '@/api/songs'
import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import { t } from '@/i18n/pt-BR'
import { cn } from '@/lib/utils'
import { PRESETS, usePlayer, type PresetName } from '@/store/player'

const STEM_ORDER: StemName[] = ['vocals', 'drums', 'bass', 'other']

export function MixPanel() {
  const { mix, muted, setVolume, toggleMute, applyPreset } = usePlayer()
  return (
    <section aria-label={t.player.mix} className="space-y-3 rounded-lg border bg-surface p-4">
      <div className="flex flex-wrap gap-2">
        {(Object.keys(PRESETS) as PresetName[]).map((name) => (
          <Button key={name} size="sm" variant="secondary" onClick={() => applyPreset(name)}>
            {t.player.presets[name]}
          </Button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {STEM_ORDER.map((stem) => (
          <div key={stem} className="flex items-center gap-3">
            <Button
              size="icon-sm"
              variant="ghost"
              aria-pressed={muted[stem]}
              aria-label={`${muted[stem] ? t.player.unmute : t.player.mute}: ${t.player.stems[stem]}`}
              onClick={() => toggleMute(stem)}
            >
              {muted[stem] ? <VolumeX className="text-danger" /> : <Volume2 />}
            </Button>
            <span className="w-16 text-sm">{t.player.stems[stem]}</span>
            <Slider
              aria-label={t.player.stems[stem]}
              className={cn(muted[stem] && 'opacity-40')}
              min={0}
              max={100}
              step={1}
              value={[Math.round(mix[stem] * 100)]}
              onValueChange={(v) => setVolume(stem, (Array.isArray(v) ? v[0] : v) / 100)}
            />
            <span className="w-10 text-right text-sm tabular-nums text-muted-foreground">{Math.round(mix[stem] * 100)}%</span>
          </div>
        ))}
      </div>
    </section>
  )
}
