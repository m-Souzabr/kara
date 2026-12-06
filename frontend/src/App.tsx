import { BrowserRouter, NavLink, Route, Routes } from 'react-router-dom'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { t } from '@/i18n/pt-BR'
import { cn } from '@/lib/utils'
import { Library } from '@/pages/Library'
import { Placeholder } from '@/pages/Placeholder'
import { PlaylistDetail } from '@/pages/PlaylistDetail'
import { Playlists } from '@/pages/Playlists'
import { Player } from '@/pages/Player'
import { Settings } from '@/pages/Settings'

const links = [
  { to: '/', label: t.nav.library },
  { to: '/playlists', label: t.nav.playlists },
  { to: '/minha-voz', label: t.nav.myVoice },
  { to: '/configuracoes', label: t.nav.settings },
]

export default function App() {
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
          </nav>
        </header>
        <main className="mx-auto max-w-5xl p-4">
          <Routes>
            <Route path="/" element={<Library />} />
            <Route path="/tocar/:id" element={<Player />} />
            <Route path="/playlists" element={<Playlists />} />
            <Route path="/playlists/:id" element={<PlaylistDetail />} />
            <Route path="/minha-voz" element={<Placeholder title={t.myVoice.title} />} />
            <Route path="/configuracoes" element={<Settings />} />
          </Routes>
        </main>
        <Toaster />
      </TooltipProvider>
    </BrowserRouter>
  )
}
