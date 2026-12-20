import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { fromUrl } from 'geotiff'
import proj4 from 'proj4'
import type { Bounds, LidarGrid, LidarResult, MassingProgress } from '../../shared/types'
import { cachePath, keyFor } from './runtime'

const STAC_ITEMS_URL = 'https://datacube.services.geo.ca/stac/api/collections/hrdem-lidar/items'
const MAGIC = 'LID1'
const MAX_SIZE = 1024

interface HrdemItem {
  id: string
  datetime: string
  bbox: [number, number, number, number]
  dsm: string
  dtm: string
}

proj4.defs(
  'EPSG:3979',
  '+proj=lcc +lat_1=49 +lat_2=77 +lat_0=49 +lon_0=-95 +x_0=0 +y_0=0 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs +type=crs'
)

export interface LidarOptions {
  onProgress?: (progress: MassingProgress) => void
}

interface ReadWindow {
  x0: number
  y0: number
  x1: number
  y1: number
}

function projectedBounds(bounds: Bounds): { minX: number; minY: number; maxX: number; maxY: number } {
  const points = [
    [bounds.west, bounds.south],
    [bounds.east, bounds.south],
    [bounds.east, bounds.north],
    [bounds.west, bounds.north]
  ].map(([lon, lat]) => proj4('EPSG:4326', 'EPSG:3979', [lon, lat]))
  return {
    minX: Math.min(...points.map((p) => p[0])),
    minY: Math.min(...points.map((p) => p[1])),
    maxX: Math.max(...points.map((p) => p[0])),
    maxY: Math.max(...points.map((p) => p[1]))
  }
}

function pixelWindow(image: { getBoundingBox: () => number[]; getResolution: () => number[] }, bbox: { minX: number; minY: number; maxX: number; maxY: number }): ReadWindow {
  const [minX, minY, maxX, maxY] = image.getBoundingBox()
  const [resX, resY] = image.getResolution()
  const x0 = Math.max(0, Math.floor((Math.max(bbox.minX, minX) - minX) / resX))
  const x1 = Math.min(Math.ceil((Math.min(bbox.maxX, maxX) - minX) / resX), Math.round((maxX - minX) / resX))
  const y0 = Math.max(0, Math.floor((maxY - Math.min(bbox.maxY, maxY)) / Math.abs(resY)))
  const y1 = Math.min(Math.ceil((maxY - Math.max(bbox.minY, minY)) / Math.abs(resY)), Math.round((maxY - minY) / Math.abs(resY)))
  return { x0, y0, x1, y1 }
}

function median(values: Float32Array): number {
  const sorted = Array.from(values).filter((v) => Number.isFinite(v)).sort((a, b) => a - b)
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0
}

function flipRows(values: Float32Array, cols: number, rows: number): Float32Array {
  const out = new Float32Array(values.length)
  for (let y = 0; y < rows; y += 1) {
    const source = (rows - 1 - y) * cols
    out.set(values.subarray(source, source + cols), y * cols)
  }
  return out
}

function replaceNoData(values: Float32Array, noData: number | null): Float32Array {
  const out = new Float32Array(values.length)
  for (let i = 0; i < values.length; i += 1) out[i] = values[i] === noData ? Number.NaN : values[i]
  return out
}

function fillMissing(values: Float32Array): Float32Array {
  const fallback = median(values)
  const out = new Float32Array(values.length)
  for (let i = 0; i < values.length; i += 1) out[i] = Number.isFinite(values[i]) ? values[i] : fallback
  return out
}

function cacheFile(itemId: string, bounds: Bounds): string {
  const key = keyFor({
    itemId,
    west: bounds.west.toFixed(5),
    south: bounds.south.toFixed(5),
    east: bounds.east.toFixed(5),
    north: bounds.north.toFixed(5),
    size: MAX_SIZE
  })
  const safe = itemId.replace(/[^a-z0-9_-]+/gi, '-')
  return path.join(cachePath('lidar'), `hrdem-${safe}-${key}.bin`)
}

function overlapArea(item: HrdemItem, bounds: Bounds): number {
  const [west, south, east, north] = item.bbox
  const dx = Math.max(0, Math.min(east, bounds.east) - Math.max(west, bounds.west))
  const dy = Math.max(0, Math.min(north, bounds.north) - Math.max(south, bounds.south))
  return dx * dy
}

async function findHrdemItem(bounds: Bounds): Promise<HrdemItem | null> {
  const bbox = `${bounds.west.toFixed(6)},${bounds.south.toFixed(6)},${bounds.east.toFixed(6)},${bounds.north.toFixed(6)}`
  const response = await fetch(`${STAC_ITEMS_URL}?bbox=${encodeURIComponent(bbox)}&limit=50`, {
    headers: { 'User-Agent': 'CityprintStudio/0.1 (HRDEM LiDAR)' }
  })
  if (!response.ok) throw new Error(`HRDEM STAC returned HTTP ${response.status}.`)
  const data = (await response.json()) as { features?: Array<Record<string, unknown>> }
  const candidates: HrdemItem[] = []
  for (const feature of data.features ?? []) {
    const assets = feature.assets as Record<string, { href?: string }> | undefined
    const dsm = assets?.dsm?.href
    const dtm = assets?.dtm?.href
    const bboxValue = feature.bbox as number[] | undefined
    if (!dsm || !dtm || !bboxValue || bboxValue.length < 4) continue
    const properties = feature.properties as Record<string, unknown> | undefined
    const id = String(feature.id ?? '')
    if (!id) continue
    candidates.push({
      id,
      datetime: String(properties?.datetime ?? ''),
      bbox: [bboxValue[0], bboxValue[1], bboxValue[2], bboxValue[3]],
      dsm,
      dtm
    })
  }
  candidates.sort((a, b) => {
    const overlap = overlapArea(b, bounds) - overlapArea(a, bounds)
    if (overlap !== 0) return overlap
    return b.datetime.localeCompare(a.datetime)
  })
  return candidates.find((item) => overlapArea(item, bounds) > 0) ?? null
}

function writeGrid(file: string, grid: LidarGrid): Promise<void> {
  const count = grid.cols * grid.rows
  const buffer = Buffer.alloc(48 + count * 8)
  buffer.write(MAGIC, 0, 'ascii')
  buffer.writeUInt32LE(grid.cols, 4)
  buffer.writeUInt32LE(grid.rows, 8)
  buffer.writeDoubleLE(grid.west, 12)
  buffer.writeDoubleLE(grid.south, 20)
  buffer.writeDoubleLE(grid.east, 28)
  buffer.writeDoubleLE(grid.north, 36)
  buffer.writeFloatLE(grid.resolutionM, 44)
  new Float32Array(buffer.buffer, buffer.byteOffset + 48, count).set(grid.dsm)
  new Float32Array(buffer.buffer, buffer.byteOffset + 48 + count * 4, count).set(grid.dtm)
  return mkdir(path.dirname(file), { recursive: true }).then(() => writeFile(file, buffer))
}

async function readCached(file: string, source: string): Promise<LidarGrid | null> {
  try {
    const buffer = await readFile(file)
    if (buffer.length < 48 || buffer.toString('ascii', 0, 4) !== MAGIC) return null
    const cols = buffer.readUInt32LE(4)
    const rows = buffer.readUInt32LE(8)
    const count = cols * rows
    if (!cols || !rows || buffer.length < 48 + count * 8) return null
    const west = buffer.readDoubleLE(12)
    const south = buffer.readDoubleLE(20)
    const east = buffer.readDoubleLE(28)
    const north = buffer.readDoubleLE(36)
    const resolutionM = buffer.readFloatLE(44)
    const dsm = new Float32Array(count)
    const dtm = new Float32Array(count)
    for (let i = 0; i < count; i += 1) dsm[i] = buffer.readFloatLE(48 + i * 4)
    for (let i = 0; i < count; i += 1) dtm[i] = buffer.readFloatLE(48 + count * 4 + i * 4)
    return { west, south, east, north, cols, rows, resolutionM, dsm, dtm, source, cached: true }
  } catch {
    return null
  }
}

function boundsFromWindow(image: { getBoundingBox: () => number[]; getResolution: () => number[] }, window: ReadWindow): Bounds {
  const [minX, minY, maxX, maxY] = image.getBoundingBox()
  const [resX, resY] = image.getResolution()
  const west = minX + window.x0 * resX
  const east = minX + window.x1 * resX
  const north = maxY - window.y0 * Math.abs(resY)
  const south = maxY - window.y1 * Math.abs(resY)
  const corners = [
    [west, south],
    [east, south],
    [east, north],
    [west, north]
  ].map(([x, y]) => proj4('EPSG:3979', 'EPSG:4326', [x, y]))
  return {
    west: Math.min(...corners.map((p) => p[0])),
    south: Math.min(...corners.map((p) => p[1])),
    east: Math.max(...corners.map((p) => p[0])),
    north: Math.max(...corners.map((p) => p[1]))
  }
}

export async function fetchLidarGrid(bounds: Bounds, options: LidarOptions = {}): Promise<LidarResult> {
  options.onProgress?.({ phase: 'index', provider: 'lidar', loaded: 0, total: 0, message: 'Searching HRDEM STAC…' })
  const item = await findHrdemItem(bounds)
  if (!item) {
    return { grid: null, source: 'none', attribution: '', cached: false, skipped: true }
  }
  const source = `NRCan HRDEM ${item.id} · 1 m DSM/DTM`
  const attribution = `Contains information licensed under the Open Government Licence – Canada. Ground and building heights: Natural Resources Canada HRDEM (${item.id}, 1 m).`
  const file = cacheFile(item.id, bounds)
  const cached = await readCached(file, source)
  if (cached) {
    options.onProgress?.({ phase: 'ready', provider: 'lidar', loaded: cached.cols * cached.rows, total: cached.cols * cached.rows, message: 'HRDEM LiDAR grid loaded from cache' })
    return { grid: cached, source, attribution, cached: true, skipped: false }
  }

  const bbox = projectedBounds(bounds)
  options.onProgress?.({ phase: 'index', provider: 'lidar', loaded: 0, total: 0, message: `Opening ${item.id} DSM/DTM tiles…` })
  const [dsmTiff, dtmTiff] = await Promise.all([
    fromUrl(item.dsm, { allowFullFile: false }),
    fromUrl(item.dtm, { allowFullFile: false })
  ])
  const [dsmImage, dtmImage] = await Promise.all([dsmTiff.getImage(), dtmTiff.getImage()])
  const [dsmMinX, dsmMinY, dsmMaxX, dsmMaxY] = dsmImage.getBoundingBox()
  const [dtmMinX, dtmMinY, dtmMaxX, dtmMaxY] = dtmImage.getBoundingBox()
  const minX = Math.max(dsmMinX, dtmMinX, bbox.minX)
  const minY = Math.max(dsmMinY, dtmMinY, bbox.minY)
  const maxX = Math.min(dsmMaxX, dtmMaxX, bbox.maxX)
  const maxY = Math.min(dsmMaxY, dtmMaxY, bbox.maxY)
  if (maxX - minX < 20 || maxY - minY < 20) {
    return { grid: null, source: 'none', attribution: '', cached: false, skipped: true }
  }
  const intersection = { minX, minY, maxX, maxY }
  const dsmWindow = pixelWindow(dsmImage, intersection)
  const dtmWindow = pixelWindow(dtmImage, intersection)
  const widthPx = dsmWindow.x1 - dsmWindow.x0
  const heightPx = dsmWindow.y1 - dsmWindow.y0
  if (widthPx < 2 || heightPx < 2) {
    return { grid: null, source: 'none', attribution: '', cached: false, skipped: true }
  }
  const scale = Math.min(1, MAX_SIZE / Math.max(widthPx, heightPx))
  const cols = Math.max(8, Math.min(MAX_SIZE, Math.round(widthPx * scale)))
  const rows = Math.max(8, Math.min(MAX_SIZE, Math.round(heightPx * scale)))
  options.onProgress?.({ phase: 'index', provider: 'lidar', loaded: 0, total: cols * rows, message: `Reading HRDEM 1 m DSM/DTM… ${cols} × ${rows}` })
  const [dsmRaw, dtmRaw] = await Promise.all([
    dsmImage.readRasters({ window: [dsmWindow.x0, dsmWindow.y0, dsmWindow.x1, dsmWindow.y1], width: cols, height: rows, samples: [0], interleave: false }),
    dtmImage.readRasters({ window: [dtmWindow.x0, dtmWindow.y0, dtmWindow.x1, dtmWindow.y1], width: cols, height: rows, samples: [0], interleave: false })
  ])
  const dsmValues = Float32Array.from(dsmRaw[0] as ArrayLike<number>)
  const dtmValues = Float32Array.from(dtmRaw[0] as ArrayLike<number>)
  const dsm = flipRows(replaceNoData(dsmValues, dsmImage.getGDALNoData()), cols, rows)
  const dtm = flipRows(fillMissing(replaceNoData(dtmValues, dtmImage.getGDALNoData())), cols, rows)
  const gridBounds = boundsFromWindow(dsmImage, dsmWindow)
  const resolutionM = (gridBounds.east - gridBounds.west) / Math.max(1, cols) * 111320 * Math.cos((gridBounds.north + gridBounds.south) * 0.5 * Math.PI / 180)
  const grid: LidarGrid = {
    ...gridBounds,
    cols,
    rows,
    resolutionM,
    dsm,
    dtm,
    source,
    cached: false
  }
  await writeGrid(file, grid)
  options.onProgress?.({ phase: 'ready', provider: 'lidar', loaded: cols * rows, total: cols * rows, message: 'HRDEM LiDAR grid ready' })
  return { grid, source, attribution, cached: false, skipped: false }
}
