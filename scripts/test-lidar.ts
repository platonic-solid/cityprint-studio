import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { DEFAULT_AREA, DEFAULT_SETTINGS, PALETTES } from '../src/shared/types'
import { configureRuntime } from '../src/main/services/runtime'
import { fetchOsm } from '../src/main/services/overpass'
import { fetchLidarGrid } from '../src/main/services/lidar'
import { areaBounds, expandBounds } from '../src/renderer/src/model/geo'
import { generateModel } from '../src/renderer/src/model/generate'

async function main() {
  configureRuntime({ cacheDir: resolve('.cache-lidar') })
  const area = { ...DEFAULT_AREA, widthM: 1019.18, depthM: 1019.18, shape: 'circle' as const }
  const settings = { ...DEFAULT_SETTINGS, heightSource: 'lidar' as const }
  const bounds = areaBounds(area)
  const osmBounds = expandBounds(bounds, 120, area.lat)
  console.log('fetching OSM…')
  const [osm, lidar] = await Promise.all([
    fetchOsm(osmBounds),
    fetchLidarGrid(bounds)
  ])
  console.log(`OSM ${osm.elements.length.toLocaleString()} elements`)
  console.log('lidar', { skipped: lidar.skipped, cached: lidar.cached, source: lidar.source, grid: lidar.grid ? { cols: lidar.grid.cols, rows: lidar.grid.rows, resolutionM: lidar.grid.resolutionM, bounds: [lidar.grid.west, lidar.grid.south, lidar.grid.east, lidar.grid.north] } : null })
  if (!lidar.grid) throw new Error('no lidar grid')
  const grid = lidar.grid
  const terrain = {
    west: grid.west,
    south: grid.south,
    east: grid.east,
    north: grid.north,
    cols: grid.cols,
    rows: grid.rows,
    elevations: grid.dtm,
    zoom: 0,
    source: 'HRDEM DTM 1 m (TRCA-GTA 2023)',
    cached: grid.cached
  }
  const result = generateModel({
    area,
    settings,
    palette: PALETTES[0],
    elements: osm.elements,
    terrain,
    title: 'The Annex, Toronto, Ontario',
    terrainSource: terrain.source,
    lidar: grid,
    lidarAttribution: lidar.attribution
  })
  console.log(JSON.stringify({ stats: result.stats, heightSource: result.heightSource, attribution: result.attribution, warnings: result.warnings }, null, 2))
  const out = resolve('.cache-lidar/out')
  await mkdir(out, { recursive: true })
  for (const layer of result.layers) await writeFile(resolve(out, `${layer.key}.f32`), Buffer.from(layer.positions.buffer))
  await writeFile(resolve(out, 'result.json'), JSON.stringify({ stats: result.stats, bounds: result.bounds, warnings: result.warnings }, null, 2))
}
main().catch((error) => {
  console.error(error)
  process.exit(1)
})
