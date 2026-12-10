type Options = { method?: string; body?: unknown; signal?: AbortSignal }
export class ApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export async function api<T>(path: string, options: Options = {}): Promise<T> {
  const timeout = AbortSignal.timeout(18000)
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout
  const response = await fetch('/api' + path, {
    method: options.method ?? (options.body === undefined ? 'GET' : 'POST'),
    headers: options.body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    credentials: 'same-origin',
    signal,
  })
  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    const fields = payload?.fields?.filter((f: { field: string }) => f.field)
      .map((f: { field: string; message: string }) => f.field.replace(/^investment\./, '') + ' ' + f.message)
    throw new ApiError(response.status, (fields?.join(' · ') || payload?.detail) ?? 'FinPilot could not reach the local service.')
  }
  if (payload === null) throw new ApiError(response.status, 'FinPilot could not reach the local service.')
  return payload as T
}
