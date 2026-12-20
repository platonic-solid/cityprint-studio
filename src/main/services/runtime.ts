import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

let cacheRoot = path.resolve(process.cwd(), '.cityprint-cache')
let version = '0.1.0'

export function configureRuntime(options: { cacheDir?: string; version?: string } = {}): void {
  if (options.cacheDir) cacheRoot = options.cacheDir
  if (options.version) version = options.version
}

export function runtimeVersion(): string {
  return version
}

export function getCacheRoot(): string {
  return cacheRoot
}

export function cachePath(...parts: string[]): string {
  return path.join(cacheRoot, ...parts)
}

export function keyFor(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32)
}

export interface CachedValue<T> {
  value: T
  ageMs: number
}

export async function readCacheJson<T>(key: string, maxAgeMs: number): Promise<CachedValue<T> | null> {
  try {
    const file = cachePath(`${key}.json`)
    const [raw, stat] = await Promise.all([readFile(file, 'utf8'), import('node:fs/promises').then((fs) => fs.stat(file))])
    const ageMs = Date.now() - stat.mtimeMs
    if (ageMs > maxAgeMs) return null
    return { value: JSON.parse(raw) as T, ageMs }
  } catch {
    return null
  }
}

export async function writeCacheJson(key: string, value: unknown): Promise<void> {
  const file = cachePath(`${key}.json`)
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, JSON.stringify(value))
}

export async function readCacheBinary(key: string, ext: string): Promise<Buffer | null> {
  try {
    return await readFile(cachePath(`${key}.${ext}`))
  } catch {
    return null
  }
}

export async function writeCacheBinary(key: string, ext: string, data: Uint8Array): Promise<void> {
  const file = cachePath(`${key}.${ext}`)
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, data)
}

export function cacheAgeDays(ageMs: number): string {
  const days = ageMs / 86_400_000
  if (days < 1 / 24) return 'just now'
  if (days < 1) return `${Math.round(days * 24)} h ago`
  return `${Math.round(days)} d ago`
}
