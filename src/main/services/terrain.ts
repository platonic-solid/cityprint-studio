import { PNG } from 'pngjs'
import type { Bounds, TerrainGrid } from '../../shared/types'
import { readCacheBinary, writeCacheBinary } from './runtime'
import { request } from './http'

const TERRAIN_ZOOM_MAX = 15
const TERRAIN_ZOOM_MIN = 10
const MAX_TILES = 18
const TILE_SIZE = 256

function lonToTileX(lon: number, zoom: number): number {
  return ((lon + 180) / 360) * 2 ** zoom
}

function latToTileY(lat: number, zoom: number): number {
  const rad = (lat * Math.PI) / 180
  return ((1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2) * 2 ** zoom
}

function chooseZoom(bounds: Bounds): number {
  for (let zoom = TERRAIN_ZOOM_MAX; zoom >= TERRAIN_ZOOM_MIN; zoom -= 1) {
    const x0 = Math.floor(lonToTileX(bounds.west, zoom))
    const x1 = Math.floor(lonToTileX(bounds.east, zoom))
    const y0 = Math.floor(latToTileY(bounds.north, zoom))
    const y1 = Math.floor(latToTileY(bounds.south, zoom))
    const count = (x1 - x0 + 1) * (y1 - y0 + 1)
    if (count <= MAX_TILES) return zoom
  }
  return TERRAIN_ZOOM_MIN
}

function decodeTerrarium(buffer: Buffer): { width: number; height: number; values: Float32Array } | null {
  try {
    const png = PNG.sync.read(buffer)
    const values = new Float32Array(png.width * png.height)
    for (let i = 0, p = 0; i < values.length; i += 1, p += 4) {
      values[i] = png.data[p] * 256 + png.data[p + 1] + png.data[p + 2] / 256 - 32768
    }
    return { width: png.width, height: png.height, values }
  } catch {
    return null
  }
}

export async function fetchTerrain(bounds: Bounds, gridSize = 320, refresh = false): Promise<TerrainGrid> {
  if (!Number.isFinite(bounds.north) || bounds.north <= bounds.south) throw new Error('Invalid north/south bounds.')
  if (bounds.north > 85 || bounds.south < -85) throw new Error('Terrain data is not available this close to the poles.')
  if (bounds.east - bounds.west > 180) throw new Error('This area crosses the antimeridian and is not supported yet.')

  const zoom = chooseZoom(bounds)
  const x0 = Math.floor(lonToTileX(bounds.west, zoom))
  const x1 = Math.floor(lonToTileX(bounds.east, zoom))
  const y0 = Math.floor(latToTileY(bounds.north, zoom))
  const y1 = Math.floor(latToTileY(bounds.south, zoom))
  const mosaicW = (x1 - x0 + 1) * TILE_SIZE
  const mosaicH = (y1 - y0 + 1) * TILE_SIZE
  const mosaic = new Float32Array(mosaicW * mosaicH)
  let fetched = 0
  let fromCache = 0
  let failed = 0

  for (let ty = y0; ty <= y1; ty += 1) {
    for (let tx = x0; tx <= x1; tx += 1) {
      const key = `terrain/${zoom}/${tx}/${ty}`
      let buffer = refresh ? null : await readCacheBinary(key, 'png')
      const wasCached = Boolean(buffer)
      if (!buffer) {
        try {
          const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${zoom}/${tx}/${ty}.png`
          const response = await request(url, { timeoutMs: 30_000, retries: 2 })
          buffer = Buffer.from(await response.arrayBuffer())
          await writeCacheBinary(key, 'png', buffer)
        } catch {
          failed += 1
          continue
        }
      }
      const decoded = decodeTerrarium(buffer)
      if (!decoded) {
        failed += 1
        continue
      }
      if (wasCached) fromCache += 1
      else fetched += 1
      const destX = (tx - x0) * TILE_SIZE
      const destY = (ty - y0) * TILE_SIZE
      for (let row = 0; row < decoded.height; row += 1) {
        const sourceOffset = row * decoded.width
        const destOffset = (destY + row) * mosaicW + destX
        mosaic.set(decoded.values.subarray(sourceOffset, sourceOffset + decoded.width), destOffset)
      }
    }
  }

  const totalTiles = (x1 - x0 + 1) * (y1 - y0 + 1)
  if (failed === totalTiles) {
    throw new Error('Elevation tiles could not be downloaded. Check your connection and try again.')
  }

  const size = Math.max(64, Math.min(512, Math.round(gridSize)))
  const cols = size
  const rows = size
  const elevations = new Float32Array(cols * rows)
  const lonScale = 2 ** zoom * TILE_SIZE
  const originX = x0 * TILE_SIZE
  const originY = y0 * TILE_SIZE

  for (let row = 0; row < rows; row += 1) {
    const lat = bounds.south + ((bounds.north - bounds.south) * row) / (rows - 1)
    const globalY = latToTileY(lat, zoom) * TILE_SIZE - originY
    const y0i = Math.max(0, Math.min(mosaicH - 1, Math.floor(globalY)))
    const y1i = Math.max(0, Math.min(mosaicH - 1, y0i + 1))
    const fy = Math.max(0, Math.min(1, globalY - y0i))
    for (let col = 0; col < cols; col += 1) {
      const lon = bounds.west + ((bounds.east - bounds.west) * col) / (cols - 1)
      const globalX = lonToTileX(lon, zoom) * TILE_SIZE - originX
      const x0i = Math.max(0, Math.min(mosaicW - 1, Math.floor(globalX)))
      const x1i = Math.max(0, Math.min(mosaicW - 1, x0i + 1))
      const fx = Math.max(0, Math.min(1, globalX - x0i))
      const a = mosaic[y0i * mosaicW + x0i]
      const b = mosaic[y0i * mosaicW + x1i]
      const c = mosaic[y1i * mosaicW + x0i]
      const d = mosaic[y1i * mosaicW + x1i]
      elevations[row * cols + col] = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy
    }
  }

  return {
    west: bounds.west,
    south: bounds.south,
    east: bounds.east,
    north: bounds.north,
    cols,
    rows,
    elevations,
    zoom,
    source: `Mapzen Terrarium · z${zoom} · ${failed ? `${failed} tile${failed === 1 ? '' : 's'} missing` : `${totalTiles} tiles`}`,
    cached: fetched === 0 && fromCache > 0
  }
}
