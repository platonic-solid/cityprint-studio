import { DEFAULT_AREA, DEFAULT_SETTINGS, PALETTES, type BuildingScope } from '../src/shared/types'
import { configureRuntime } from '../src/main/services/runtime'
import { fetchOsm } from '../src/main/services/overpass'
import { fetchTerrain } from '../src/main/services/terrain'
import { areaBounds, expandBounds } from '../src/renderer/src/model/geo'
import { generateModel } from '../src/renderer/src/model/generate'

async function run(scope: BuildingScope) {
  configureRuntime({ cacheDir: '.cache-building' })
  const area = { ...DEFAULT_AREA, lat: 43.6686, lon: -79.404979, widthM: 80, depthM: 80, shape: 'rectangle' as const }
  const settings = {
    ...DEFAULT_SETTINGS,
    heightSource: 'osm' as const,
    subject: { mode: 'building' as const, preset: 'house' as const, scope, marginM: 8 }
  }
  const bounds = areaBounds(area)
  const osm = await fetchOsm(expandBounds(bounds, 100, area.lat))
  const terrain = await fetchTerrain(expandBounds(bounds, 40, area.lat), 220, false).catch(() => null)
  const result = generateModel({ area, settings, palette: PALETTES[0], elements: osm.elements, terrain, title: 'House test' })
  console.log(scope, { buildings: result.stats.buildings, triangles: result.stats.triangles, warnings: result.warnings })
}
Promise.all([run('building'), run('lot'), run('block')]).catch((error) => { console.error(error); process.exit(1) })
