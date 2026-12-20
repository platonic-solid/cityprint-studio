import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fetchOsm } from '../src/main/services/overpass'
import { fetchTerrain } from '../src/main/services/terrain'
import { configureRuntime } from '../src/main/services/runtime'
import { DEFAULT_AREA, DEFAULT_SETTINGS, PALETTES } from '../src/shared/types'
import type { AreaSelection, ModelSettings } from '../src/shared/types'
import { areaBounds, makeFrame, projectLonLat } from '../src/renderer/src/model/geo'
import { generateModel } from '../src/renderer/src/model/generate'

async function main() {
const outDir = resolve('test-output')
await mkdir(outDir, { recursive: true })
configureRuntime({ cacheDir: resolve('.cache-test') })

const area: AreaSelection = {
  ...DEFAULT_AREA,
  widthM: Number(process.env.WIDTH ?? 700),
  depthM: Number(process.env.WIDTH ?? 700),
  shape: 'circle'
}
const settings: ModelSettings = {
  ...DEFAULT_SETTINGS,
  scaleMmPerM: Number(process.env.SCALE ?? 0.16),
  terrain: { ...DEFAULT_SETTINGS.terrain, resolution: 180 },
  trees: { ...DEFAULT_SETTINGS.trees, enabled: true, maxTrees: 2000 }
}

const bounds = areaBounds(area)
const frame = makeFrame(area.lat, area.lon)
function expand(b: ReturnType<typeof areaBounds>, marginM: number) {
  const dLat = marginM / frame.mPerDegLat
  const dLon = marginM / frame.mPerDegLon
  return { west: b.west - dLon, south: b.south - dLat, east: b.east + dLon, north: b.north + dLat }
}
const dataBounds = expand(bounds, 120)
console.log('Fetching OSM', dataBounds)
const osm = await fetchOsm(dataBounds)
console.log('OSM elements', osm.elements.length, 'from', osm.source)
console.log('Fetching terrain')
const terrain = await fetchTerrain(bounds, 320)
console.log('Terrain', terrain.cols, terrain.rows, terrain.zoom, terrain.source)
const result = generateModel(
  {
    area,
    settings,
    palette: PALETTES[0],
    elements: osm.elements,
    terrain,
    title: 'Toronto test'
  },
  (step, percent, detail) => console.log(`${percent}% ${step} ${detail ?? ''}`)
)
console.log('Stats', result.stats)
console.log('Bounds', result.bounds)
console.log('Warnings', result.warnings)
for (const layer of result.layers) {
  console.log(layer.key, layer.triangleCount, 'triangles')
  await writeFile(resolve(outDir, `${layer.key}.f32`), Buffer.from(layer.positions.buffer))
}
await writeFile(resolve(outDir, 'result.json'), JSON.stringify({ stats: result.stats, bounds: result.bounds, warnings: result.warnings }))

}

main().catch((error) => { console.error(error); process.exit(1) })
