import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { DEFAULT_AREA, DEFAULT_SETTINGS, PALETTES } from '../src/shared/types'
import { configureRuntime } from '../src/main/services/runtime'
import { fetchOsm } from '../src/main/services/overpass'
import { fetchTerrain } from '../src/main/services/terrain'
import { fetchTorontoMassing } from '../src/main/services/torontoMassing'
import { areaBounds, expandBounds } from '../src/renderer/src/model/geo'
import { generateModel } from '../src/renderer/src/model/generate'

async function main() {
  configureRuntime({ cacheDir: resolve('.cache-heights') })
  const area = { ...DEFAULT_AREA, widthM: 1019.18, depthM: 1019.18, shape: 'circle' as const }
  const settings = { ...DEFAULT_SETTINGS, heightSource: 'toronto' as const }
  const bounds = areaBounds(area)
  const osmBounds = expandBounds(bounds, 120, area.lat)
  const terrainBounds = expandBounds(bounds, 45, area.lat)
  console.log('fetching OSM + terrain…')
  const [osm, terrain] = await Promise.all([
    fetchOsm(osmBounds),
    fetchTerrain(terrainBounds, 320, false).catch(() => null)
  ])
  console.log(`OSM ${osm.elements.length.toLocaleString()} elements`)
  console.log('fetching Toronto massing…')
  const massing = await fetchTorontoMassing(bounds, {
    onProgress: (progress) => {
      if (progress.phase === 'download' || progress.phase === 'index') {
        process.stdout.write(`\r${progress.message ?? progress.phase}          `)
      }
    }
  })
  process.stdout.write('\n')
  console.log(`massing: ${massing.count.toLocaleString()} points, skipped=${massing.skipped}, cached=${massing.cached}`)
  const result = generateModel({
    area,
    settings,
    palette: PALETTES[0],
    elements: osm.elements,
    terrain,
    title: 'The Annex, Toronto, Ontario',
    massing: massing.points,
    massingAttribution: massing.attribution
  })
  console.log(JSON.stringify({ stats: result.stats, heightSource: result.heightSource, attribution: result.attribution, warnings: result.warnings }, null, 2))
  const out = resolve('.cache-heights/out')
  await mkdir(out, { recursive: true })
  for (const layer of result.layers) {
    await writeFile(resolve(out, `${layer.key}.f32`), Buffer.from(layer.positions.buffer))
  }
  await writeFile(resolve(out, 'result.json'), JSON.stringify({ stats: result.stats, bounds: result.bounds, warnings: result.warnings }, null, 2))
}
main().catch((error) => {
  console.error(error)
  process.exit(1)
})
