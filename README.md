# Karaokê Pessoal

App pessoal de karaokê que roda **localmente** no seu computador e abre no navegador.

1. Cole o link de um vídeo do YouTube.
2. O app baixa só o áudio (yt-dlp) e o separa em 4 faixas (voz, bateria, baixo, outros) com o Demucs, via Replicate.
3. Busca a letra com marcação de tempo no LRCLIB. Se só houver letra simples (ou você colar uma), alinha com a voz usando o Whisper (OpenAI).
4. Toque com a voz zerada, controle o volume de cada faixa, monte playlists com contagem de 10 s entre as músicas.
5. Descubra a faixa de notas da sua voz e veja se cada música encaixa; transponha o tom sem mudar a velocidade.
6. Acompanhe a letra sílaba por sílaba, com uma linha que mostra as notas da melodia subindo e descendo.
7. Vários perfis no mesmo app, e um **modo jogo** que dá nota por música (afinação e acompanhamento) e diz o principal motivo da nota.

> **Uso estritamente pessoal.** Baixar áudio do YouTube pode contrariar os termos de serviço do YouTube; use por sua conta e risco. O servidor escuta **somente em `127.0.0.1`**, sem login (os perfis são só uma escolha, sem senha). Não hospede publicamente nem compartilhe.

## Requisitos

| Item | Observação |
| --- | --- |
| Python 3.11 a 3.13 | O Python 3.14 ainda não é suportado pelo `librosa`/`numba`. |
| [uv](https://docs.astral.sh/uv/) | Gerencia o ambiente virtual e as dependências do backend. |
| Node.js 20+ | Para compilar o frontend. |
| ffmpeg | Conversão de áudio pelo yt-dlp e pelo app. |
| Conta no [Replicate](https://replicate.com) | Separação de faixas (custa alguns centavos de dólar por música). |
| Chave da [OpenAI](https://platform.openai.com) | **Opcional**: só para sincronizar letras sem marcação de tempo e "Transcrever com IA". |

### Instalar o ffmpeg

- **macOS:** `brew install ffmpeg`
- **Windows:** `winget install ffmpeg` (ou `choco install ffmpeg`), depois reabra o terminal
- **Linux (Debian/Ubuntu):** `sudo apt install ffmpeg`

Confira com `ffmpeg -version`. A tela **Configurações** mostra se o app o encontrou.

### Instalar o uv

- **macOS/Linux:** `curl -LsSf https://astral.sh/uv/install.sh | sh`
- **Windows (PowerShell):** `powershell -c "irm https://astral.sh/uv/install.ps1 | iex"`

## Configuração

Copie o arquivo de exemplo e preencha as chaves (o `.env` nunca é versionado):

```bash
cp .env.example .env          # Windows: copy .env.example .env
```

```
REPLICATE_API_TOKEN=          # obrigatório para adicionar músicas
OPENAI_API_KEY=               # opcional (letras sem marcação de tempo)
REPLICATE_DEMUCS_MODEL=ryan5453/demucs
DATA_DIR=./data               # banco SQLite e faixas ficam aqui
HOST=127.0.0.1
PORT=8000
```

As chaves ficam **só no backend**; o navegador nunca as recebe. `GET /api/health` devolve apenas se estão configuradas (sim/não). Se uma chave faltar, o app abre normalmente e a ação que depende dela mostra uma mensagem clara (ex.: "Configure REPLICATE_API_TOKEN no arquivo .env").

## Executar

### Uso normal (build + um único servidor)

```bash
# macOS/Linux
cd frontend && npm install && npm run build && cd ..
cd backend && uv sync && uv run python -m app.main
```

```powershell
# Windows (PowerShell)
cd frontend; npm install; npm run build; cd ..
cd backend; uv sync; uv run python -m app.main
```

Abra **http://127.0.0.1:8000**.

Os comandos do backend precisam rodar dentro de `backend/`. Da raiz do repositório, use `uv run --directory backend python -m app.main`.

### Desenvolvimento (com recarga automática)

```bash
cd backend && uv run uvicorn app.main:app --reload      # API em :8000
cd frontend && npm run dev                               # Vite em :5173 (proxy de /api)
```

### Ambiente virtual

O `uv sync` cria `backend/.venv` (Python 3.12). Para ativar manualmente:

```bash
source backend/.venv/bin/activate     # Windows: backend\.venv\Scripts\activate
```

## Testes

```bash
cd backend && uv run pytest        # backend (nenhum teste usa rede nem gasta dinheiro)
cd frontend && npm test            # frontend (vitest)
```

Os clientes externos (Replicate, OpenAI, LRCLIB) são testados com mocks.

## Como usar

- **Biblioteca → Adicionar música:** cole o link, confira artista/título e clique em **Processar**. Acompanhe as etapas (baixando, separando, letra, sincronizando, analisando tom). Em caso de erro, **Tentar novamente** retoma do passo que falhou sem pagar a separação de novo.
- **Player:** Espaço pausa/retoma, ← → voltam/avançam 5 s, **F** tela cheia. Presets de mix (Karaokê, Original, Voz guia, Sem bateria) e sliders por faixa; o mix, o tom e o atraso da letra são salvos **por música**.
- **Playlists:** arraste para reordenar (ou use ↑/↓). **Iniciar playlist** toca tudo em sequência; entre as músicas há a contagem com a próxima e as duas seguintes (Espaço pausa a contagem, Enter pula).
- **Minha voz:** calibração guiada pelo microfone (nota mais grave e mais aguda confortáveis). Depois disso a Biblioteca mostra o selo **No seu tom / Ajustar +N / Fora da sua faixa**, e o player oferece **Aplicar tom sugerido**.
- **Letra por sílaba:** a sílaba atual é preenchida em tempo real (estilo karaokê). Sem tempo por palavra, o tempo dentro da linha é **estimado** pelo número de letras; **Sincronizar por palavra (IA)** gasta uma transcrição do Whisper (uma vez por música) para usar os tempos reais. O botão **Por linha** volta ao destaque antigo.
- **Linha de notas:** abaixo da letra, as notas da melodia rolam com a música; a linha entre elas fica verde quando a próxima nota é mais aguda e âmbar quando é mais grave, e acompanha a troca de tom. Músicas analisadas antes desta versão precisam de **Reanalisar tom** (ícone na Biblioteca) para gerar o contorno.
- **Perfis:** o seletor no topo troca o perfil ativo (lembrado entre sessões); o ícone ao lado cria, renomeia, muda a cor e apaga perfis. **Minha voz**, os selos de compatibilidade e as pontuações são por perfil; biblioteca, playlists e os ajustes de mix, tom e atraso da letra continuam **por música** e compartilhados. Na primeira execução depois da atualização, a faixa de voz existente vira o "Perfil 1".
- **Jam session (modo jogo):** a tela **Jam** monta a sessão: adicione jogadores (um perfil existente ou só um nome de convidado), escolha a playlist e marque, em cada música, quem canta (uma música com mais de um jogador é cantada em conjunto e a nota vale para todos; músicas sem ninguém são puladas). A tolerância de afinação e o atraso do microfone ficam nessa tela. **Iniciar Jam** abre o modo de jogo, que mostra só a música, a letra por sílaba, a linha de notas, quem canta e quem é o próximo, sem mixer, tom ou configurações (Espaço pausa, F tela cheia, Enter pula a contagem). A nota (0 a 100) soma **afinação** (dentro da tolerância, em qualquer oitava, seguindo o tom salvo da música) e **acompanhamento** (cantou onde havia voz, entrando no tempo); ao fim de cada música aparecem a nota, o **principal motivo** (ex.: "Afinação baixa nos agudos") e os versos que mais custaram pontos, e no final a classificação da sessão. Jogadores com perfil também gravam no histórico e no **Ranking**; convidados só contam na sessão. Use fones de ouvido.
- **Configurações:** duração da contagem, volume padrão da voz, duração máxima de música, estado do ambiente e versão do yt-dlp.

## Decisões técnicas

- **Backend:** FastAPI + SQLAlchemy (SQLite). O pipeline roda em segundo plano, uma música por vez, com passos idempotentes (cada passo grava seus arquivos e é pulado na repetição). Reiniciar o servidor durante o processamento marca a música como "Processamento interrompido"; **Tentar novamente** continua, reaproveitando o `replicate_prediction_id`.
- **Frontend:** React + TypeScript + Vite, Tailwind CSS v4 + shadcn/ui (tokens no único arquivo `frontend/src/styles/theme.css`), Zustand. Toda a interface está em `frontend/src/i18n/pt-BR.ts`.
- **Áudio:** um único `AudioContext`; as 4 faixas iniciam na mesma chamada `start(when, offset)`; pausa/retoma por `suspend()/resume()`; seek recria as fontes.
- **Transposição de tom:** SoundTouch AudioWorklet (`@soundtouchjs/audio-worklet`), aplicado uma vez depois da soma das faixas e ignorado quando o tom é 0. Aceita mudança durante a reprodução. *Não foi feito teste de escuta para comparar com alternativas (Tone.js `PitchShift`, ou `ffmpeg rubberband` no servidor, o plano B); se a qualidade não agradar, troque a implementação em `frontend/src/audio/engine.ts`.* O nó de transposição acrescenta uma pequena latência; se a letra parecer adiantada com tom transposto, use o ajuste de atraso da letra.
- **Letra:** LRCLIB (`/get`, depois `/search` com tolerância de 5 s). O alinhamento com Whisper usa `difflib.SequenceMatcher` sobre tokens normalizados, com interpolação nas linhas sem âncora; as palavras transcritas ficam em cache (`words.json`) para não pagar duas vezes.
- **Tom e faixa da música:** `librosa.pyin` no stem de voz (percentis 5/95) e perfis de Krumhansl-Schmuckler para o tom (aproximado).
- **Contorno de notas:** o mesmo `librosa.pyin` do stem de voz é segmentado em notas estáveis (mudança de mais de 0,8 semitom ou pausa > 2 quadros) e salvo em `notes.json` na pasta da música; `GET /api/songs/{id}/timing` devolve as notas e as palavras do Whisper (`words.json`).
- **Sílabas:** divisão aproximada em português (`frontend/src/lyrics/syllables.ts`) e tempo proporcional às letras dentro da palavra. As linhas seguem o atraso da letra; os tempos do Whisper e as notas já são tempo de áudio e por isso não são deslocados pelo atraso (depois de acertar o atraso, tudo coincide).
- **Perfis:** tabela `profiles`; `voice_profile.profile_id`. A migração do SQLite é idempotente (`db.migrate`). Rotas `/api/profiles`, `/api/voice-profile?profile_id=` e `?profile_id=` em `/api/songs`. O perfil ativo fica em `localStorage`.
- **Jam:** tabelas `jams`, `jam_players`, `jam_picks`, `jam_results`; rotas `/api/jams` (criar, ler com classificação, gravar resultado). O resultado de uma música é gravado para cada jogador que a escolheu; quem tem perfil também recebe um registro em `scores`.
- **Pontuação:** calculada no navegador (`frontend/src/game/scoring.ts`, pura e testada) e gravada em `scores` (`POST /api/scores`; `GET /api/scores`, `/best`, `/ranking`). Metade da nota é afinação e metade é acompanhamento; cada ponto perdido é atribuído a um motivo (silêncio, atraso, afinação baixa/alta em agudos/graves) e o maior vira o principal motivo.
- **Compatibilidade:** `backend/app/services/pitch_match.py` testa deslocamentos de −12 a +12 semitons e escolhe o de menor excesso (empate: menor |deslocamento|).

## Solução de problemas

| Sintoma | O que fazer |
| --- | --- |
| "Falha no yt-dlp…" ao baixar | O YouTube muda com frequência. Atualize: `cd backend && uv sync -U` (ou `uv pip install -U yt-dlp`). A versão aparece em Configurações. |
| "ffmpeg não encontrado" | Instale o ffmpeg (acima) e reinicie o servidor. |
| "Configure REPLICATE_API_TOKEN…" | Preencha o `.env` e reinicie o servidor. |
| "Token do Replicate inválido" / "Créditos insuficientes" | Confira o token e o saldo na conta do Replicate. |
| Letra fora de sincronia | Use os botões −0,5 s / +0,5 s no player (fica salvo para a música). |
| "Alinhamento fraco" | A letra colada difere muito do que é cantado; confira o idioma e a letra, ou use **Transcrever com IA**. |
| Microfone negado | Clique no cadeado ao lado do endereço e permita o microfone. Em `127.0.0.1`/`localhost` o navegador permite o acesso. |
| Sem som ao abrir o player | O navegador exige um clique antes de tocar áudio; use o botão Tocar. |
| Troca de tom desativada | O navegador precisa suportar `AudioWorklet` (Chrome, Edge, Firefox e Safari recentes). |
| Música ficou como "Processamento interrompido" | O servidor reiniciou durante o processamento; clique em **Tentar novamente**. |

## Roteiro de teste manual (ponta a ponta)

1. Configure as chaves e abra o app.
2. Adicione 3 músicas por link (uma com LRC sincronizado, uma só com letra simples, uma obscura sem letra).
3. Toque a primeira: voz zerada, letra acompanhando, ajuste a bateria, pause com Espaço, busque no meio.
4. Calibre **Minha voz** e confira os selos na biblioteca.
5. Aplique o tom sugerido em uma música; confirme que o andamento e a letra não mudam.
6. Crie uma playlist com as 3 músicas, reordene e inicie; confira a contagem (próxima + duas seguintes) e teste Espaço e Enter.
7. Reinicie o servidor e confira que biblioteca, playlists, mixes, tons e perfil de voz persistem.

## Fora do escopo

Upload de arquivos de áudio, comandos em linguagem natural, versão mobile, gravação da voz do usuário e vídeo.
