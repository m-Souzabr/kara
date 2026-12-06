/** All user-facing strings (pt-BR). */
export const t = {
  appName: 'Karaokê',
  nav: { library: 'Biblioteca', playlists: 'Playlists', myVoice: 'Minha voz', settings: 'Configurações' },
  common: { loading: 'Carregando…', save: 'Salvar', cancel: 'Cancelar', delete: 'Apagar', retry: 'Tentar novamente' },
  library: { title: 'Biblioteca', empty: 'Nenhuma música ainda.' },
  playlists: { title: 'Playlists', empty: 'Nenhuma playlist ainda.' },
  myVoice: { title: 'Minha voz' },
  settings: {
    title: 'Configurações',
    environment: 'Estado do ambiente',
    replicate: 'Replicate configurado',
    openai: 'OpenAI configurada',
    ffmpeg: 'ffmpeg encontrado',
    ytdlp: 'Versão do yt-dlp',
    yes: 'Sim',
    no: 'Não',
    personalUse:
      'Uso estritamente pessoal. Baixar áudio do YouTube pode contrariar os termos do serviço; use por sua conta e risco.',
  },
} as const
