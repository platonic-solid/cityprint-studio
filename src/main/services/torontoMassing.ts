import { createWriteStream } from 'node:fs'
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { once } from 'node:events'
import path from 'node:path'
import { unzipSync } from 'fflate'
import type { Bounds, MassingPoint, MassingProgress, MassingResult } from '../../shared/types'
import { cachePath } from './runtime'

const DATASET_URL =
  'https://ckan0.cf.opendata.inter.prod-toronto.ca/dataset/387b2e3b-2a76-4199-8b3b-0b7d22e2ec10/resource/667237d6-4d3c-4cf3-8cb7-e91c48d59375/download/3dmassingshapefile_2025_wgs84.zip'
const DATASET_VERSION = 2025
const TORONTO = { west: -79.66, south: 43.56, east: -79.1, north: 43.88 }
const ATTRIBUTION = 'Contains information licensed under the Open Government Licence – Toronto. Building heights: City of Toronto 3D Massing (2025).'
const MAGIC = 'CTM1'

interface MassingIndex {
  count: number
  lon: Float32Array
  lat: Float32Array
  max: Float32Array
  avg: Float32Array
  min: Float32Array
  source: Uint8Array
}

interface DbfField {
  name: string
  offset: number
  length: number
}

export interface MassingOptions {
  onProgress?: (progress: MassingProgress) => void
}

function overlapsToronto(bounds: Bounds): boolean {
  return bounds.west < TORONTO.east && bounds.east > TORONTO.west && bounds.south < TORONTO.north && bounds.north > TORONTO.south
}

function massingDir(): string {
  return cachePath('massing')
}

function paths(): { zip: string; dbf: string; index: string } {
  const dir = massingDir()
  return {
    zip: path.join(dir, `toronto-${DATASET_VERSION}.zip`),
    dbf: path.join(dir, `toronto-${DATASET_VERSION}.dbf`),
    index: path.join(dir, `toronto-${DATASET_VERSION}.bin`)
  }
}

async function fileSize(file: string): Promise<number> {
  try {
    return (await stat(file)).size
  } catch {
    return 0
  }
}

function parseNumber(value: string): number {
  const text = value.trim()
  if (!text) return Number.NaN
  const number = Number(text)
  return Number.isFinite(number) ? number : Number.NaN
}

function sourceLabel(value: string): string {
  const text = value.trim()
  if (!text) return 'Unknown'
  return text
}

function sourceCode(value: string): number {
  const text = value.toLowerCase()
  if (text.includes('lidar')) return 1
  if (text.includes('site')) return 2
  if (text.includes('3d')) return 3
  if (text.includes('photogram')) return 4
  if (text.includes('oblique')) return 5
  return 0
}

function decodeSource(code: number): string {
  return ['Unknown', 'Lidar-Derived', 'Site Plan', '3D Model', 'Photogrammetrics', 'Oblique Aerials'][code] ?? 'Unknown'
}

function readFields(buffer: Buffer): { count: number; headerLength: number; recordLength: number; fields: Map<string, DbfField> } {
  if (buffer.length < 32) throw new Error('The Toronto height file is truncated.')
  const count = buffer.readUInt32LE(4)
  const headerLength = buffer.readUInt16LE(8)
  const recordLength = buffer.readUInt16LE(10)
  const fields = new Map<string, DbfField>()
  let position = 32
  let offset = 1
  while (position + 32 <= buffer.length && buffer[position] !== 0x0d) {
    const rawName = buffer.toString('ascii', position, position + 11)
    const name = rawName.replace(/\0.*$/, '').trim().toUpperCase()
    const length = buffer[position + 16]
    if (name) fields.set(name, { name, length, offset })
    offset += length
    position += 32
  }
  if (!count || !headerLength || !recordLength) throw new Error('The Toronto height file has an invalid DBF header.')
  for (const required of ['LONGITUDE', 'LATITUDE', 'MAX_HEIGHT', 'AVG_HEIGHT', 'MIN_HEIGHT']) {
    if (!fields.has(required)) throw new Error(`The Toronto height file is missing ${required}.`)
  }
  return { count, headerLength, recordLength, fields }
}

function fieldText(buffer: Buffer, recordStart: number, field: DbfField | undefined): string {
  if (!field) return ''
  return buffer.toString('latin1', recordStart + field.offset, recordStart + field.offset + field.length).trim()
}

function buildIndexFromDbf(buffer: Buffer, onProgress?: (progress: MassingProgress) => void): MassingIndex {
  const { count, headerLength, recordLength, fields } = readFields(buffer)
  const lonField = fields.get('LONGITUDE')
  const latField = fields.get('LATITUDE')
  const maxField = fields.get('MAX_HEIGHT')
  const avgField = fields.get('AVG_HEIGHT')
  const minField = fields.get('MIN_HEIGHT')
  const srcField = fields.get('HEIGHT_SRC')
  if (!lonField || !latField || !maxField || !avgField || !minField) throw new Error('The Toronto height fields could not be read.')

  const lon = new Float32Array(count)
  const lat = new Float32Array(count)
  const max = new Float32Array(count)
  const avg = new Float32Array(count)
  const min = new Float32Array(count)
  const source = new Uint8Array(count)
  let n = 0
  for (let i = 0; i < count; i += 1) {
    const start = headerLength + i * recordLength
    if (start + recordLength > buffer.length) break
    if (buffer[start] === 0x2a) continue // deleted record
    const recordStart = start + 1
    const lonValue = parseNumber(fieldText(buffer, recordStart, lonField))
    const latValue = parseNumber(fieldText(buffer, recordStart, latField))
    if (!Number.isFinite(lonValue) || !Number.isFinite(latValue)) continue
    if (lonValue < TORONTO.west || lonValue > TORONTO.east || latValue < TORONTO.south || latValue > TORONTO.north) continue
    let maxValue = parseNumber(fieldText(buffer, recordStart, maxField))
    let avgValue = parseNumber(fieldText(buffer, recordStart, avgField))
    let minValue = parseNumber(fieldText(buffer, recordStart, minField))
    if (!Number.isFinite(maxValue) || maxValue <= 0) maxValue = Number.isFinite(avgValue) ? avgValue : 0
    if (!Number.isFinite(avgValue) || avgValue <= 0) avgValue = maxValue
    if (!Number.isFinite(minValue) || minValue < 0) minValue = 0
    if (maxValue <= 0) continue
    lon[n] = lonValue
    lat[n] = latValue
    max[n] = maxValue
    avg[n] = avgValue
    min[n] = minValue
    source[n] = sourceCode(srcField ? fieldText(buffer, recordStart, srcField) : '')
    n += 1
    if (i % 100000 === 0) onProgress?.({ phase: 'index', provider: 'toronto', loaded: i, total: count, message: `Indexing Toronto heights… ${Math.round((i / count) * 100)}%` })
  }
  onProgress?.({ phase: 'ready', provider: 'toronto', loaded: n, total: count, message: `${n.toLocaleString()} Toronto height records ready` })
  return {
    count: n,
    lon: lon.subarray(0, n),
    lat: lat.subarray(0, n),
    max: max.subarray(0, n),
    avg: avg.subarray(0, n),
    min: min.subarray(0, n),
    source: source.subarray(0, n)
  }
}

async function writeIndex(index: MassingIndex, file: string): Promise<void> {
  const buffer = Buffer.alloc(12 + index.count * 21)
  buffer.write(MAGIC, 0, 'ascii')
  buffer.writeUInt32LE(index.count, 4)
  buffer.writeUInt32LE(DATASET_VERSION, 8)
  let offset = 12
  new Float32Array(buffer.buffer, buffer.byteOffset + offset, index.count).set(index.lon)
  offset += index.count * 4
  new Float32Array(buffer.buffer, buffer.byteOffset + offset, index.count).set(index.lat)
  offset += index.count * 4
  new Float32Array(buffer.buffer, buffer.byteOffset + offset, index.count).set(index.max)
  offset += index.count * 4
  new Float32Array(buffer.buffer, buffer.byteOffset + offset, index.count).set(index.avg)
  offset += index.count * 4
  new Float32Array(buffer.buffer, buffer.byteOffset + offset, index.count).set(index.min)
  offset += index.count * 4
  buffer.set(index.source, offset)
  await writeFile(file, buffer)
}

function floatView(buffer: Buffer, offset: number, count: number): Float32Array {
  const view = new Float32Array(count)
  view.set(new Float32Array(buffer.buffer, buffer.byteOffset + offset, count))
  return view
}

async function loadIndex(file: string): Promise<MassingIndex | null> {
  try {
    const buffer = await readFile(file)
    if (buffer.length < 12 || buffer.toString('ascii', 0, 4) !== MAGIC) return null
    if (buffer.readUInt32LE(8) !== DATASET_VERSION) return null
    const count = buffer.readUInt32LE(4)
    if (!count || buffer.length < 12 + count * 21) return null
    let offset = 12
    const lon = floatView(buffer, offset, count)
    offset += count * 4
    const lat = floatView(buffer, offset, count)
    offset += count * 4
    const max = floatView(buffer, offset, count)
    offset += count * 4
    const avg = floatView(buffer, offset, count)
    offset += count * 4
    const min = floatView(buffer, offset, count)
    offset += count * 4
    const source = new Uint8Array(count)
    source.set(buffer.subarray(offset, offset + count))
    return { count, lon, lat, max, avg, min, source }
  } catch {
    return null
  }
}

async function downloadZip(file: string, onProgress?: (progress: MassingProgress) => void): Promise<void> {
  const response = await fetch(DATASET_URL, { headers: { 'User-Agent': 'CityprintStudio/0.1 (local Toronto heights)' } })
  if (!response.ok) throw new Error(`Toronto Open Data returned HTTP ${response.status}.`)
  const total = Number(response.headers.get('content-length') ?? 0)
  if (!response.body) throw new Error('Toronto Open Data returned an empty download.')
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
          loaded,
          total,
          message: `Downloading Toronto heights… ${(loaded / 1_048_576).toFixed(1)} ${total ? `/ ${(total / 1_048_576).toFixed(1)}` : ''} MB`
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

async function ensureDbf(onProgress?: (progress: MassingProgress) => void): Promise<string> {
  const { zip, dbf } = paths()
  await mkdir(massingDir(), { recursive: true })
  if ((await fileSize(dbf)) > 1_000_000) return dbf
  if ((await fileSize(zip)) < 1_000_000) await downloadZip(zip, onProgress)
  const zipped = await readFile(zip)
  const entries = unzipSync(new Uint8Array(zipped))
  const name = Object.keys(entries).find((entry) => entry.toLowerCase().endsWith('.dbf'))
  if (!name) throw new Error('The Toronto download did not contain a DBF file.')
  await writeFile(dbf, entries[name])
  await rm(zip, { force: true })
  return dbf
}

async function ensureIndex(onProgress?: (progress: MassingProgress) => void): Promise<{ index: MassingIndex; cached: boolean }> {
  const { index: indexFile, dbf } = paths()
  const cached = await loadIndex(indexFile)
  if (cached) return { index: cached, cached: true }
  const dbfFile = await ensureDbf(onProgress)
  onProgress?.({ phase: 'index', provider: 'toronto', loaded: 0, total: 0, message: 'Indexing Toronto heights…' })
  const buffer = await readFile(dbfFile)
  const index = buildIndexFromDbf(buffer, onProgress)
  await writeIndex(index, indexFile)
  return { index, cached: false }
}

function query(index: MassingIndex, bounds: Bounds): MassingPoint[] {
  const margin = 0.00035 // about 30 m
  const west = bounds.west - margin
  const east = bounds.east + margin
  const south = bounds.south - margin
  const north = bounds.north + margin
  const points: MassingPoint[] = []
  for (let i = 0; i < index.count; i += 1) {
    const lon = index.lon[i]
    const lat = index.lat[i]
    if (lon < west || lon > east || lat < south || lat > north) continue
    points.push({
      lon,
      lat,
      maxHeightM: index.max[i],
      avgHeightM: index.avg[i],
      minHeightM: index.min[i],
      source: decodeSource(index.source[i])
    })
  }
  return points
}

export async function fetchTorontoMassing(bounds: Bounds, options: MassingOptions = {}): Promise<MassingResult> {
  if (!overlapsToronto(bounds)) {
    return { points: [], source: 'none', attribution: '', cached: true, downloaded: false, skipped: true, count: 0 }
  }
  const before = await fileSize(paths().index)
  const { index, cached } = await ensureIndex(options.onProgress)
  const points = query(index, bounds)
  return {
    points,
    source: 'toronto-3d-massing',
    attribution: ATTRIBUTION,
    cached,
    downloaded: !cached && before === 0,
    skipped: false,
    count: points.length
  }
}
