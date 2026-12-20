import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { DEFAULT_AREA, DEFAULT_SETTINGS, PALETTES } from '../shared/types'
import type { AreaSelection, ModelSettings } from '../shared/types'
import { fetchOsm } from '../main/services/overpass'
import { fetchTerrain } from '../main/services/terrain'
import { configureRuntime } from '../main/services/runtime'
import { areaBounds, expandBounds } from '../renderer/src/model/geo'
import { generateModel } from '../renderer/src/model/generate'
import { build3mf } from '../renderer/src/exporters/threeMf'
import { buildStlBundle, buildSingleStl } from '../renderer/src/exporters/stl'

function usage(): void {
  console.log(`Cityprint Studio — headless city exporter

Usage:
  npm run city -- --center 43.6686,-79.405 --width 1000 --out toronto

Options:
  --center LAT,LON   centre of the area (default: Toronto)
  --width METRES     width on the ground, 50–60000 (default 1000)
  --depth METRES     depth on the ground (default: width)
  --shape SHAPE      rectangle, rounded, circle, or hexagon (default circle)
  --rotation DEGREES rotate the area clockwise (default 0)
  --scale MM_PER_M   printed millimetres per real metre (default 0.11)
  --height-scale N   vertical exaggeration, 1 = realistic (default 1)
  --title TEXT       project title
  --out PATH         output path without extension (default ./cityprint)
  --format FORMAT    3mf, stl, or both (default both)
  --no-parks         omit parks and land cover
  --no-trees         omit trees
  --no-water         omit water
  --refresh          ignore the local map/terrain cache
  --help             show this help

Data: OpenStreetMap (ODbL) + Mapzen Terrarium on AWS. Cache: .cityprint-cache.`)
}

function readArgs(argv: string[]): Record<string, string | boolean> {
  const result: Record<string, string | boolean> = {}
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (!arg.startsWith('--')) continue
    const key = arg.slice(2)
    if (key === 'help' || key === 'refresh' || key.startsWith('no-')) {
      result[key] = true
      continue
    }
    const next = argv[i + 1]
    if (next && !next.startsWith('--')) {
      result[key] = next
      i += 1
    } else {
      result[key] = true
    }
  }
  return result
}

async function main(): Promise<void> {
  const args = readArgs(process.argv.slice(2))
  if (args.help) {
    usage()
    return
  }
  const center = String(args.center ?? '43.6686,-79.404979').split(',').map(Number)
  if (center.length !== 2 || !center.every(Number.isFinite)) throw new Error('Use --center LAT,LON')
  const width = Number(args.width ?? 1000)
  const depth = Number(args.depth ?? width)
  const shape = (String(args.shape ?? 'circle') as AreaSelection['shape'])
  if (!['rectangle', 'rounded', 'circle', 'hexagon'].includes(shape)) throw new Error('Unknown --shape')
  const area: AreaSelection = {
    ...DEFAULT_AREA,
    lat: center[0],
    lon: center[1],
    widthM: width,
    depthM: shape === 'circle' ? width : depth,
    shape,
    rotationDeg: Number(args.rotation ?? 0)
  }
  const settings: ModelSettings = {
    ...DEFAULT_SETTINGS,
    scaleMmPerM: Number(args.scale ?? 0.11),
    buildings: {
      ...DEFAULT_SETTINGS.buildings,
      heightScale: Number(args['height-scale'] ?? 1)
    },
    parks: { ...DEFAULT_SETTINGS.parks, enabled: !args['no-parks'] },
    trees: { ...DEFAULT_SETTINGS.trees, enabled: !args['no-trees'] },
    water: { ...DEFAULT_SETTINGS.water, enabled: !args['no-water'] }
  }
  const title = String(args.title ?? 'Cityprint model')
  const outBase = resolve(String(args.out ?? 'cityprint'))
  const refresh = Boolean(args.refresh)

  configureRuntime({ cacheDir: resolve('.cityprint-cache') })
  const bounds = areaBounds(area)
  const margin = Math.max(80, Math.min(400, Math.max(area.widthM, area.depthM) * 0.06))
  console.log(`Fetching ${width} m ${shape} at ${center[0]}, ${center[1]}…`)
  const [osm, terrainResult] = await Promise.all([
    fetchOsm(expandBounds(bounds, margin, area.lat), { refresh }),
    fetchTerrain(expandBounds(bounds, 45, area.lat), 320, refresh)
      .then((data) => ({ data, error: null as Error | null }))
      .catch((error) => ({ data: null, error: error instanceof Error ? error : new Error('terrain failed') }))
  ])
  if (terrainResult.error) console.warn(`Terrain unavailable, using a flat base: ${terrainResult.error.message}`)
  console.log(`OSM: ${osm.elements.length.toLocaleString()} features from ${osm.source}${osm.cached ? ' (cached)' : ''}`)
  const result = generateModel(
    { area, settings, palette: PALETTES[0], elements: osm.elements, terrain: terrainResult.data, title },
    (step, percent, detail) => {
      if (process.stdout.isTTY) process.stdout.write(`\r${percent.toFixed(0).padStart(3)}% ${step}${detail ? ` — ${detail}` : ''}   `)
    }
  )
  if (process.stdout.isTTY) process.stdout.write('\n')
  await mkdir(resolve(outBase, '..'), { recursive: true })
  const format = String(args.format ?? 'both')
  if (format === '3mf' || format === 'both') {
    const mf = build3mf(result, { title })
    await writeFile(`${outBase}.3mf`, mf)
    console.log(`3MF  ${outBase}.3mf (${(mf.length / 1024 / 1024).toFixed(1)} MB)`)
  }
  if (format === 'stl' || format === 'both') {
    const zip = buildStlBundle(result)
    await writeFile(`${outBase}-stl.zip`, zip)
    console.log(`STL  ${outBase}-stl.zip (${(zip.length / 1024 / 1024).toFixed(1)} MB)`)
  }
  if (format === 'stl-single') {
    const stl = buildSingleStl(result)
    await writeFile(`${outBase}.stl`, stl)
    console.log(`STL  ${outBase}.stl (${(stl.length / 1024 / 1024).toFixed(1)} MB)`)
  }
  console.log(
    `\n${result.stats.buildings.toLocaleString()} buildings · ${result.stats.roads.toLocaleString()} road runs · ` +
      `${result.stats.triangles.toLocaleString()} triangles · ${result.stats.printWidthMm.toFixed(1)} × ${result.stats.printDepthMm.toFixed(1)} mm`
  )
  for (const warning of result.warnings) console.warn(`Warning: ${warning}`)
  console.log('\nMap data © OpenStreetMap contributors (ODbL). Terrain: Mapzen Terrarium / AWS Open Data.')
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
