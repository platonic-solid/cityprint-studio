import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { DEFAULT_AREA } from '../src/shared/types'
import { configureRuntime } from '../src/main/services/runtime'
import { fetchOsm } from '../src/main/services/overpass'
import { fetchLidarGrid } from '../src/main/services/lidar'
import { areaBounds, expandBounds, pointInRing, ringBounds, unprojectPt, makeFrame } from '../src/renderer/src/model/geo'
import { parseOsm } from '../src/renderer/src/model/parseOsm'

const BUILDING_ID = 'way/804678502'
const SCALE = 2
const STEP_M = 0.4

async function main() {
  configureRuntime({ cacheDir: '.cache-roof-test' })
  const area = { ...DEFAULT_AREA, lat: 43.6686, lon: -79.404979, widthM: 80, depthM: 80, shape: 'rectangle' as const }
  const bounds = areaBounds(area)
  const frame = makeFrame(area.lat, area.lon)
  const [osm, lidar] = await Promise.all([fetchOsm(expandBounds(bounds, 40, area.lat)), fetchLidarGrid(bounds)])
  if (!lidar.grid) throw new Error('no LiDAR')
  const grid = lidar.grid
  const building = parseOsm(osm.elements, area, SCALE).buildings.find((b) => b.id === BUILDING_ID)
  if (!building) throw new Error('building not found')
  const ring = building.rings[0].map(([x, y]) => [x / SCALE, y / SCALE] as [number, number])
  const bb = ringBounds(building.rings[0])
  const minX = bb.minX / SCALE, maxX = bb.maxX / SCALE, minY = bb.minY / SCALE, maxY = bb.maxY / SCALE
  const sample = (x: number, y: number, arr: Float32Array): number | null => {
    const ll = unprojectPt([x, y], frame)
    if (ll.lon < grid.west || ll.lon > grid.east || ll.lat < grid.south || ll.lat > grid.north) return null
    const fx = ((ll.lon - grid.west) / Math.max(1e-12, grid.east - grid.west)) * (grid.cols - 1)
    const fy = ((ll.lat - grid.south) / Math.max(1e-12, grid.north - grid.south)) * (grid.rows - 1)
    const x0 = Math.max(0, Math.min(grid.cols - 1, Math.floor(fx))), y0 = Math.max(0, Math.min(grid.rows - 1, Math.floor(fy)))
    const x1 = Math.min(grid.cols - 1, x0 + 1), y1 = Math.min(grid.rows - 1, y0 + 1)
    const tx = fx - x0, ty = fy - y0
    const v00 = arr[y0 * grid.cols + x0], v10 = arr[y0 * grid.cols + x1], v01 = arr[y1 * grid.cols + x0], v11 = arr[y1 * grid.cols + x1]
    const v = (v00 * (1 - tx) + v10 * tx) * (1 - ty) + (v01 * (1 - tx) + v11 * tx) * ty
    return Number.isFinite(v) ? v : null
  }
  const roof: Array<[number, number, number]> = []
  const ground: Array<[number, number, number]> = []
  for (let x = minX; x <= maxX; x += STEP_M) {
    for (let y = minY; y <= maxY; y += STEP_M) {
      if (!pointInRing([x * SCALE, y * SCALE], building.rings[0])) continue
      const dsm = sample(x, y, grid.dsm), dtm = sample(x, y, grid.dtm)
      if (dsm !== null && dtm !== null && dsm - dtm > 1.5) roof.push([x, y, dsm])
    }
  }
  for (let x = minX - 6; x <= maxX + 6; x += STEP_M) {
    for (const y of [minY - 4, minY - 3, maxY + 3, maxY + 4]) {
      const dtm = sample(x, y, grid.dtm)
      if (dtm !== null) ground.push([x, y, dtm])
    }
  }
  for (let y = minY - 4; y <= maxY + 4; y += STEP_M) {
    for (const x of [minX - 4, minX - 3, maxX + 3, maxX + 4]) {
      const dtm = sample(x, y, grid.dtm)
      if (dtm !== null) ground.push([x, y, dtm])
    }
  }
  const out = resolve('.cache-roof-test')
  await mkdir(out, { recursive: true })
  await writeFile(resolve(out, 'points.json'), JSON.stringify({ roof, ground }))
  const feature = { type: 'Feature', properties: { id: BUILDING_ID }, geometry: { type: 'Polygon', coordinates: [[...ring, ring[0]]] } }
  await writeFile(resolve(out, 'footprint.geojson'), JSON.stringify({ type: 'FeatureCollection', features: [feature] }))
  console.log(JSON.stringify({ building: BUILDING_ID, ring: ring.length, roof: roof.length, ground: ground.length, bounds: [minX, minY, maxX, maxY] }))
}
main().catch((e) => { console.error(e); process.exit(1) })
