import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { DEFAULT_AREA, DEFAULT_SETTINGS, PALETTES, type BuildingScope, type BuildingPreset } from '../src/shared/types'
import { configureRuntime } from '../src/main/services/runtime'
import { fetchOsm } from '../src/main/services/overpass'
import { fetchLidarGrid } from '../src/main/services/lidar'
import { areaBounds, expandBounds } from '../src/renderer/src/model/geo'
import { generateModel } from '../src/renderer/src/model/generate'

configureRuntime({ cacheDir: resolve('.cache-roof-types') })
const cases: Array<{ name: string; lat: number; lon: number; width: number; preset: BuildingPreset; scope: BuildingScope; margin: number }> = [
  { name: 'house', lat: 43.6686, lon: -79.404979, width: 80, preset: 'house', scope: 'building', margin: 0 },
  { name: 'apartment', lat: 43.6705, lon: -79.394, width: 220, preset: 'apartment', scope: 'lot', margin: 24 },
  { name: 'civic', lat: 43.6535, lon: -79.3839, width: 400, preset: 'civic', scope: 'block', margin: 0 }
]

async function run(item: (typeof cases)[number]) {
  const area = { ...DEFAULT_AREA, lat: item.lat, lon: item.lon, widthM: item.width, depthM: item.width, shape: 'rectangle' as const }
  const settings = {
    ...DEFAULT_SETTINGS,
    heightSource: 'lidar' as const,
    subject: { mode: 'building' as const, preset: item.preset, scope: item.scope, marginM: item.margin }
  }
  const bounds = areaBounds(area)
  const [osm, lidar] = await Promise.all([fetchOsm(expandBounds(bounds, 100, area.lat)), fetchLidarGrid(bounds)])
  if (!lidar.grid) throw new Error(`${item.name}: no lidar`)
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
  const result = generateModel({ area, settings, palette: PALETTES[0], elements: osm.elements, terrain, title: item.name, terrainSource: terrain.source, lidar: lidar.grid, lidarAttribution: lidar.attribution })
  const out = resolve('.cache-roof-types', item.name)
  await mkdir(out, { recursive: true })
  for (const layer of result.layers) await writeFile(resolve(out, `${layer.key}.f32`), Buffer.from(layer.positions.buffer))
  await writeFile(resolve(out, 'result.json'), JSON.stringify({ stats: result.stats, warnings: result.warnings }, null, 2))
  console.log(item.name, { buildings: result.stats.buildings, roofPlanes: result.stats.roofPlanes, height: result.stats.printHeightMm, triangles: result.stats.triangles })
}

Promise.all(cases.map(run)).catch((error) => { console.error(error); process.exit(1) })
