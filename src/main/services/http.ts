import { runtimeVersion } from './runtime'

export const USER_AGENT = `CityprintStudio/${runtimeVersion()} (local desktop city-model builder; https://github.com/platonic-solid/cityprint-studio)`
const DEFAULT_TIMEOUT = 45_000

export class HttpError extends Error {
  status: number
  url: string

  constructor(message: string, status: number, url: string) {
    super(message)
    this.name = 'HttpError'
    this.status = status
    this.url = url
  }
}

export interface RequestOptions extends RequestInit {
  timeoutMs?: number
  retries?: number
}

export async function request(url: string, options: RequestOptions = {}): Promise<Response> {
  const { timeoutMs = DEFAULT_TIMEOUT, retries = 1, headers, ...init } = options
  let lastError: unknown
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await fetch(url, {
        ...init,
        signal: controller.signal,
        headers: {
          'User-Agent': USER_AGENT,
          Accept: '*/*',
          ...(headers as Record<string, string> | undefined)
        }
      })
      if (!response.ok) {
        const body = await response.text().catch(() => '')
        throw new HttpError(
          `Request failed (${response.status})${body ? `: ${body.slice(0, 180)}` : ''}`,
          response.status,
          url
        )
      }
      return response
    } catch (error) {
      lastError = error
      if (error instanceof HttpError && error.status >= 400 && error.status < 500 && error.status !== 429) break
      if (attempt < retries) await new Promise((resolve) => setTimeout(resolve, 700 * (attempt + 1)))
    } finally {
      clearTimeout(timer)
    }
  }
  if (lastError instanceof Error && lastError.name === 'AbortError') {
    throw new Error(`The request to ${new URL(url).hostname} timed out.`)
  }
  throw lastError instanceof Error ? lastError : new Error('Network request failed.')
}

export async function requestJson<T>(url: string, options: RequestOptions = {}): Promise<T> {
  const response = await request(url, { ...options, headers: { Accept: 'application/json', ...(options.headers as Record<string, string>) } })
  return (await response.json()) as T
}
