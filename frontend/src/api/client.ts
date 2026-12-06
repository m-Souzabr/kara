/** Typed fetch wrapper. Errors carry the pt-BR `detail` message from the backend. */
export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
    ...init,
  })
  if (!res.ok) {
    let detail = `Erro ${res.status}`
    try {
      const body = await res.json()
      if (typeof body.detail === 'string') detail = body.detail
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(res.status, detail)
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T)
}

export interface Health {
  replicate_configured: boolean
  openai_configured: boolean
  anthropic_configured: boolean
  ytdlp_version: string | null
  ffmpeg_found: boolean
}

export const getHealth = () => api<Health>('/health')
