import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { once } from 'node:events'
import { createGunzip } from 'node:zlib'
import { createInterface } from 'node:readline'
import path from 'node:path'
import type { Bounds, MassingPoint, MassingProgress, MassingResult } from '../../shared/types'
import { cachePath } from './runtime'

const VERSION = '2026-08-13'
const LINKS_URL = `https://bfppub.blob.core.windows.net/%24web/${VERSION}/dataset-links.csv`
const ZOOM = 9
const ATTRIBUTION = 'Building heights © Microsoft, CDLA Permissive 2.0.'
const MAGIC = 'MSP1'

interface MsIndex {
  count: number
  lon: Float32Array
  lat: Float32Array
  height: Float32Array
}

interface TileParts {
  urls: string[]
  size: number
}

interface MsFeature {
  type?: string
  properties?: { height?: number }
  geometry?: { type?: string; coordinates?: unknown }
}

export interface MicrosoftOptions {
  onProgress?: (progress: MassingProgress) => void
}

function massingDir(): string {
  return cachePath('massing')
}

function indexFile(quadkey: string): string {
  return path.join(massingDir(), `microsoft-${VERSION}-${quadkey}.bin`)
}

function linksFile(): string {
  return path.join(massingDir(), `microsoft-links-${VERSION}.csv`)
}

function partFile(quadkey: string, part: number): string {
  return path.join(massingDir(), `microsoft-${VERSION}-${quadkey}-${part}.csv.gz`)
}

async function fileSize(file: string): Promise<number> {
  try {
    return (await stat(file)).size
  } catch {
    return 0
  }
}

function parseSize(value: string): number {
  const match = /^([\d.]+)\s*([KMGT]?B)$/i.exec(value.trim())
  if (!match) return 0
  const n = Number(match[1])
  const unit = match[2].toUpperCase()
  const factor = unit === 'KB' ? 1024 : unit === 'MB' ? 1024 ** 2 : unit === 'GB' ? 1024 ** 3 : unit === 'TB' ? 1024 ** 4 : 1
  return Math.round(n * factor)
}

async function readLinks(): Promise<Map<string, TileParts>> {
  const file = linksFile()
  if ((await fileSize(file)) < 100_000) {
    const response = await fetch(LINKS_URL, { headers: { 'User-Agent': 'CityprintStudio/0.1 (local Microsoft heights)' } })
    if (!response.ok) throw new Error(`Microsoft Open Data returned HTTP ${response.status}.`)
    await writeFile(file, await response.text())
  }
  const text = await readFile(file, 'utf8')
  const rows = new Map<string, TileParts>()
  const lines = text.split('\n')
  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i].trim()
    if (!line) continue
    const [location, quadkey, url, size] = line.split(',')
    if (!quadkey || !url || !location) continue
    if (quadkey.length !== ZOOM) continue
    const entry = rows.get(quadkey)
    if (entry) entry.urls.push(url)
    else rows.set(quadkey, { urls: [url], size: parseSize(size ?? '') })
  }
  return rows
}

const DEG = Math.PI / 180

function tileX(lon: number, zoom: number): number {
  return Math.floor(((lon + 180) / 360) * 2 ** zoom)
}

function tileY(lat: number, zoom: number): number {
  return Math.floor(((1 - Math.asinh(Math.tan(lat * DEG)) / Math.PI) / 2) * 2 ** zoom)
}

function quadkey(x: number, y: number, zoom: number): string {
  let key = ''
  for (let i = zoom; i > 0; i -= 1) {
    const mask = 1 << (i - 1)
    let digit = 0
    if (x & mask) digit += 1
    if (y & mask) digit += 2
    key += digit
  }
  return key
}

function quadkeysForBounds(bounds: Bounds): string[] {
  const n = 2 ** ZOOM
  const x0 = Math.max(0, Math.min(n - 1, tileX(bounds.west, ZOOM)))
  const x1 = Math.max(0, Math.min(n - 1, tileX(bounds.east, ZOOM)))
  const y0 = Math.max(0, Math.min(n - 1, tileY(bounds.north, ZOOM)))
  const y1 = Math.max(0, Math.min(n - 1, tileY(bounds.south, ZOOM)))
  const keys: string[] = []
  for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x += 1) {
    for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y += 1) keys.push(quadkey(x, y, ZOOM))
  }
  return keys
}

function ringArea(ring: number[][]): number {
  let area = 0
  for (let i = 0; i < ring.length - 1; i += 1) {
    const a = ring[i]
    const b = ring[i + 1]
    area += a[0] * b[1] - b[0] * a[1]
  }
  return Math.abs(area) / 2
}

function outerRing(geometry: { type?: string; coordinates?: unknown } | undefined): number[][] | null {
  if (!geometry?.coordinates) return null
  if (geometry.type === 'Polygon') {
    const rings = geometry.coordinates as number[][][]
    return rings?.[0] ?? null
  }
  if (geometry.type === 'MultiPolygon') {
    const polygons = geometry.coordinates as number[][][][]
    let best: number[][] | null = null
    let bestArea = -1
    for (const polygon of polygons) {
      const ring = polygon?.[0]
      if (!ring || ring.length < 4) continue
      const area = ringArea(ring)
      if (area > bestArea) {
        best = ring
        bestArea = area
      }
    }
    return best
  }
  return null
}

function centroid(ring: number[][]): [number, number] | null {
  if (!ring || ring.length < 4) return null
  let sx = 0
  let sy = 0
  let n = 0
  for (const point of ring) {
    if (!Array.isArray(point) || point.length < 2) continue
    const lon = Number(point[0])
    const lat = Number(point[1])
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue
    sx += lon
    sy += lat
    n += 1
  }
  return n ? [sx / n, sy / n] : null
}

async function download(url: string, file: string, fallbackTotal: number, label: string, onProgress?: (progress: MassingProgress) => void): Promise<void> {
  if ((await fileSize(file)) > 10_000) return
  const response = await fetch(url, { headers: { 'User-Agent': 'CityprintStudio/0.1 (local Microsoft heights)' } })
  if (!response.ok) throw new Error(`Microsoft tile returned HTTP ${response.status}.`)
  const headerTotal = Number(response.headers.get('content-length') ?? 0)
  const total = headerTotal || fallbackTotal
  if (!response.body) throw new Error('Microsoft tile returned an empty download.')
  const temp = `${file}.part`
  const stream = createWriteStream(temp)
  const reader = response.body.getReader()
  let loaded = 0
  let lastReport = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      loaded += value.length
      if (!stream.write(Buffer.from(value))) await once(stream, 'drain')
      const now = Date.now()
      if (now - lastReport > 150 || (total > 0 && loaded >= total)) {
        lastReport = now
        onProgress?.({
          phase: 'download',
          provider: 'microsoft',
          loaded,
          total,
          message: `${label}… ${(loaded / 1_048_576).toFixed(1)}${total ? ` / ${(total / 1_048_576).toFixed(1)}` : ''} MB`
        })
      }
    }
    stream.end()
    await once(stream, 'finish')
    await rename(temp, file)
  } catch (error) {
    stream.destroy()
    await rm(temp, { force: true })
    throw error
  }
}

async function parsePart(file: string, quadkey: string, points: MassingPoint[], onProgress?: (progress: MassingProgress) => void): Promise<void> {
  const input = createReadStream(file).pipe(createGunzip())
  const lines = createInterface({ input, crlfDelay: Infinity })
  let count = 0
  for await (const line of lines) {
    if (!line) continue
    count += 1
    try {
      const feature = JSON.parse(line) as MsFeature
      const height = Number(feature.properties?.height)
      if (!Number.isFinite(height) || height <= 0) continue
      const ring = outerRing(feature.geometry)
      const center = ring ? centroid(ring) : null
      if (!center) continue
      points.push({ lon: center[0], lat: center[1], maxHeightM: height, avgHeightM: height, minHeightM: 0, source: 'Microsoft' })
    } catch {
      // Ignore one malformed line; the tiles are third-party data.
    }
    if (count % 50_000 === 0) {
      onProgress?.({ phase: 'index', provider: 'microsoft', loaded: count, total: 0, message: `Reading Microsoft tile ${quadkey}… ${(count / 1000).toFixed(0)}k features` })
    }
  }
  onProgress?.({ phase: 'index', provider: 'microsoft', loaded: count, total: count, message: `Microsoft tile ${quadkey}… ${(count / 1000).toFixed(0)}k features` })
}

async function writeIndex(file: string, points: MassingPoint[]): Promise<void> {
  const buffer = Buffer.alloc(12 + points.length * 12)
  buffer.write(MAGIC, 0, 'ascii')
  buffer.writeUInt32LE(points.length, 4)
  buffer.writeUInt32LE(9, 8)
  let offset = 12
  for (let i = 0; i < points.length; i += 1) buffer.writeFloatLE(points[i].lon, offset + i * 4)
  offset += points.length * 4
  for (let i = 0; i < points.length; i += 1) buffer.writeFloatLE(points[i].lat, offset + i * 4)
  offset += points.length * 4
  for (let i = 0; i < points.length; i += 1) buffer.writeFloatLE(points[i].maxHeightM, offset + i * 4)
  await writeFile(file, buffer)
}

async function loadIndex(file: string): Promise<MsIndex | null> {
  try {
    const buffer = await readFile(file)
    if (buffer.length < 12 || buffer.toString('ascii', 0, 4) !== MAGIC) return null
    const count = buffer.readUInt32LE(4)
    if (!count || buffer.length < 12 + count * 12) return null
    const lon = new Float32Array(count)
    const lat = new Float32Array(count)
    const height = new Float32Array(count)
    let offset = 12
    for (let i = 0; i < count; i += 1) lon[i] = buffer.readFloatLE(offset + i * 4)
    offset += count * 4
    for (let i = 0; i < count; i += 1) lat[i] = buffer.readFloatLE(offset + i * 4)
    offset += count * 4
    for (let i = 0; i < count; i += 1) height[i] = buffer.readFloatLE(offset + i * 4)
    return { count, lon, lat, height }
  } catch {
    return null
  }
}

async function ensureTile(quadkey: string, parts: TileParts, onProgress?: (progress: MassingProgress) => void): Promise<{ index: MsIndex; cached: boolean }> {
  const cached = await loadIndex(indexFile(quadkey))
  if (cached) return { index: cached, cached: true }
  const points: MassingPoint[] = []
  for (let i = 0; i < parts.urls.length; i += 1) {
    const file = partFile(quadkey, i)
    await download(parts.urls[i], file, parts.size, `Microsoft tile ${quadkey}`, onProgress)
    await parsePart(file, quadkey, points, onProgress)
    await rm(file, { force: true })
  }
  await writeIndex(indexFile(quadkey), points)
  return { index: { count: points.length, lon: new Float32Array(points.map((p) => p.lon)), lat: new Float32Array(points.map((p) => p.lat)), height: new Float32Array(points.map((p) => p.maxHeightM)) }, cached: false }
}

function query(index: MsIndex, bounds: Bounds): MassingPoint[] {
  const margin = 0.00035
  const west = bounds.west - margin
  const east = bounds.east + margin
  const south = bounds.south - margin
  const north = bounds.north + margin
  const points: MassingPoint[] = []
  for (let i = 0; i < index.count; i += 1) {
    if (index.lon[i] < west || index.lon[i] > east || index.lat[i] < south || index.lat[i] > north) continue
    points.push({ lon: index.lon[i], lat: index.lat[i], maxHeightM: index.height[i], avgHeightM: index.height[i], minHeightM: 0, source: 'Microsoft' })
  }
  return points
}

export async function fetchMicrosoftMassing(bounds: Bounds, options: MicrosoftOptions = {}): Promise<MassingResult> {
  await mkdir(massingDir(), { recursive: true })
  const links = await readLinks()
  const keys = quadkeysForBounds(bounds)
  const points: MassingPoint[] = []
  let downloaded = false
  let tiles = 0
  for (const key of keys) {
    const parts = links.get(key)
    if (!parts) continue
    tiles += 1
    const before = await fileSize(indexFile(key))
    const { index, cached } = await ensureTile(key, parts, options.onProgress)
    if (!cached) downloaded = true
    if (!before) downloaded = true
    points.push(...query(index, bounds))
  }
  if (!tiles) {
    return { points: [], source: 'none', attribution: '', cached: true, downloaded: false, skipped: true, count: 0 }
  }
  options.onProgress?.({ phase: 'ready', provider: 'microsoft', loaded: points.length, total: points.length, message: `${points.length.toLocaleString()} Microsoft height records in view` })
  return {
    points,
    source: 'microsoft-buildings',
    attribution: ATTRIBUTION,
    cached: !downloaded,
    downloaded,
    skipped: points.length === 0,
    count: points.length
  }
}
