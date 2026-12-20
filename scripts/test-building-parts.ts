import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { DEFAULT_AREA, DEFAULT_SETTINGS, PALETTES } from '../src/shared/types'
import { configureRuntime } from '../src/main/services/runtime'
import { fetchOsm } from '../src/main/services/overpass'
import { fetchTerrain } from '../src/main/services/terrain'
import { areaBounds, expandBounds } from '../src/renderer/src/model/geo'
import { generateModel } from '../src/renderer/src/model/generate'

async function main() {
  configureRuntime({ cacheDir: '.cache-parts' })
  const area = { ...DEFAULT_AREA, lat: 43.6535, lon: -79.3839, widthM: 400, depthM: 400, shape: 'rectangle' as const }
  const settings = {
    ...DEFAULT_SETTINGS,
    heightSource: 'osm' as const,
    subject: { mode: 'building' as const, preset: 'civic' as const, scope: 'building' as const, marginM: 0, buildingId: 'relation/542980' }
  }
  const bounds = areaBounds(area)
  const [osm, terrain] = await Promise.all([
    fetchOsm(expandBounds(bounds, 100, area.lat)),
    fetchTerrain(expandBounds(bounds, 45, area.lat), 220, false).catch(() => null)
  ])
  const result = generateModel({ area, settings, palette: PALETTES[0], elements: osm.elements, terrain, title: 'City Hall parts' })
  console.log(JSON.stringify({ stats: result.stats, warnings: result.warnings }, null, 2))
  const out = resolve('.cache-parts/out')
  await mkdir(out, { recursive: true })
  for (const layer of result.layers) await writeFile(resolve(out, `${layer.key}.f32`), Buffer.from(layer.positions.buffer))
}
main().catch((error) => { console.error(error); process.exit(1) })
