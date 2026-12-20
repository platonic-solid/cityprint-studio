import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { DEFAULT_AREA, DEFAULT_SETTINGS, PALETTES } from '../src/shared/types'
import { configureRuntime } from '../src/main/services/runtime'
import { fetchOsm } from '../src/main/services/overpass'
import { fetchLidarGrid } from '../src/main/services/lidar'
import { areaBounds, expandBounds } from '../src/renderer/src/model/geo'
import { generateModel } from '../src/renderer/src/model/generate'

async function main() {
  configureRuntime({ cacheDir: resolve('.cache-lidar-building') })
  const area = { ...DEFAULT_AREA, lat: 43.6686, lon: -79.404979, widthM: 80, depthM: 80, shape: 'rectangle' as const }
  const settings = {
    ...DEFAULT_SETTINGS,
    heightSource: 'lidar' as const,
    subject: { mode: 'building' as const, preset: 'house' as const, scope: 'building' as const, marginM: 0 }
  }
  const bounds = areaBounds(area)
  const [osm, lidar] = await Promise.all([fetchOsm(expandBounds(bounds, 100, area.lat)), fetchLidarGrid(bounds)])
  if (!lidar.grid) throw new Error('no lidar grid')
  const terrain = {
    west: lidar.grid.west,
    south: lidar.grid.south,
    east: lidar.grid.east,
    north: lidar.grid.north,
    cols: lidar.grid.cols,
    rows: lidar.grid.rows,
    elevations: lidar.grid.dtm,
    zoom: 0,
    source: lidar.grid.source,
    cached: lidar.grid.cached
  }
  const result = generateModel({ area, settings, palette: PALETTES[0], elements: osm.elements, terrain, title: 'LiDAR house test', terrainSource: terrain.source, lidar: lidar.grid, lidarAttribution: lidar.attribution })
  console.log(JSON.stringify({ stats: result.stats, warnings: result.warnings }, null, 2))
  const out = resolve('.cache-lidar-building/out')
  await mkdir(out, { recursive: true })
  for (const layer of result.layers) await writeFile(resolve(out, `${layer.key}.f32`), Buffer.from(layer.positions.buffer))
}
main().catch((error) => { console.error(error); process.exit(1) })
