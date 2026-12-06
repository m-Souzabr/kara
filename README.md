# Karaokê Pessoal

App pessoal de karaokê que roda localmente e abre no navegador. Plano completo: issue #1.

> **Uso estritamente pessoal.** Baixar áudio do YouTube pode contrariar os termos do serviço; use por sua conta e risco. O servidor escuta somente em `127.0.0.1`, sem login.

## Requisitos

- Python 3.11–3.13 e [uv](https://docs.astral.sh/uv/)
- Node.js 20+
- ffmpeg (macOS: `brew install ffmpeg` · Windows: `winget install ffmpeg` · Linux: `sudo apt install ffmpeg`)

## Configuração

```bash
cp .env.example .env        # Windows: copy .env.example .env
# preencha REPLICATE_API_TOKEN e OPENAI_API_KEY
```

## Executar (produção local)

```bash
cd frontend && npm install && npm run build && cd ..
cd backend && uv sync && uv run python -m app.main
# abra http://127.0.0.1:8000
```

## Desenvolvimento

```bash
cd backend && uv run uvicorn app.main:app --reload     # API em :8000
cd frontend && npm run dev                              # Vite em :5173 com proxy /api
```

## Testes

```bash
cd backend && uv run pytest
```
