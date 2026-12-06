import { useEffect } from 'react'
import { BrowserRouter, NavLink, Route, Routes } from 'react-router-dom'
import { ProfileSwitcher } from '@/components/ProfileSwitcher'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { t } from '@/i18n/pt-BR'
import { cn } from '@/lib/utils'
import { Coach } from '@/pages/Coach'
import { CoachDrills } from '@/pages/CoachDrills'
import { CoachProgress } from '@/pages/CoachProgress'
import { CoachSong } from '@/pages/CoachSong'
import { JamPlay } from '@/pages/JamPlay'
import { JamSetup } from '@/pages/JamSetup'
import { Library } from '@/pages/Library'
import { MyVoice } from '@/pages/MyVoice'
import { PlaylistDetail } from '@/pages/PlaylistDetail'
import { Playlists } from '@/pages/Playlists'
import { Player } from '@/pages/Player'
import { Settings } from '@/pages/Settings'
import { useProfiles } from '@/store/profile'

const links = [
  { to: '/', label: t.nav.library },
  { to: '/playlists', label: t.nav.playlists },
  { to: '/jam', label: t.nav.jam },
  { to: '/coach', label: t.nav.coach },
  { to: '/minha-voz', label: t.nav.myVoice },
  { to: '/configuracoes', label: t.nav.settings },
]

export default function App() {
  const { loaded, error, init } = useProfiles()
  useEffect(() => { void init() }, [init])
  return (
    <BrowserRouter>
      <TooltipProvider>
        <header className="border-b bg-surface">
          <nav className="mx-auto flex max-w-5xl items-center gap-1 px-4 py-3">
            <span className="mr-6 text-lg font-bold text-brand">{t.appName}</span>
            {links.map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                end={l.to === '/'}
                className={({ isActive }) =>
                  cn('rounded-lg px-3 py-1.5 text-sm font-medium transition-colors', isActive ? 'bg-brand text-brand-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground')
                }
              >
                {l.label}
              </NavLink>
            ))}
            <ProfileSwitcher />
          </nav>
        </header>
        <main className="mx-auto max-w-5xl p-4">
          {!loaded ? <p className="text-muted-foreground">{t.common.loading}</p> : error ? <p className="text-danger">{t.profiles.loadError} {error}</p> : (
          <Routes>
            <Route path="/" element={<Library />} />
            <Route path="/tocar/:id" element={<Player />} />
            <Route path="/playlists" element={<Playlists />} />
            <Route path="/playlists/:id" element={<PlaylistDetail />} />
            <Route path="/jam" element={<JamSetup />} />
            <Route path="/jam/jogo" element={<JamPlay />} />
            <Route path="/coach" element={<Coach />} />
            <Route path="/coach/treino" element={<CoachDrills />} />
            <Route path="/coach/evolucao" element={<CoachProgress />} />
            <Route path="/coach/:songId" element={<CoachSong />} />
            <Route path="/minha-voz" element={<MyVoice />} />
            <Route path="/configuracoes" element={<Settings />} />
          </Routes>
          )}
        </main>
        <Toaster />
      </TooltipProvider>
    </BrowserRouter>
  )
}
