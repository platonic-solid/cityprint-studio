import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { PALETTES, type GenerateResult, type LayerKey } from '../src/shared/types'
import { build3mf } from '../src/renderer/src/exporters/threeMf'
import { buildSingleStl, buildStlBundle } from '../src/renderer/src/exporters/stl'
import { buildGlb } from '../src/renderer/src/exporters/glb'

async function main() {
  const dir = resolve('test-output')
  const meta = JSON.parse(await readFile(resolve(dir, 'result.json'), 'utf8')) as { stats: GenerateResult['stats']; bounds: GenerateResult['bounds']; warnings: string[] }
  const layers: GenerateResult['layers'] = []
  const names: Record<LayerKey, string> = {
    base: 'Terrain & base',
    buildings: 'Buildings',
    roads: 'Roads',
    water: 'Water',
    parks: 'Parks & land',
    trees: 'Trees',
    rail: 'Rail'
  }
  for (const key of ['base', 'buildings', 'roads', 'parks', 'water', 'rail', 'trees'] as LayerKey[]) {
    try {
      const buffer = await readFile(resolve(dir, `${key}.f32`))
      const positions = new Float32Array(buffer.length / 4)
      positions.set(new Float32Array(buffer.buffer, buffer.byteOffset, buffer.length / 4))
      layers.push({ key, name: names[key], color: PALETTES[0].colors[key], positions, triangleCount: positions.length / 9 })
    } catch {
      // Missing layer.
    }
  }
  const result: GenerateResult = {
    layers,
    stats: meta.stats,
    bounds: meta.bounds,
    warnings: meta.warnings,
    title: 'The Annex, Toronto',
    attribution: 'Map data © OpenStreetMap contributors (ODbL). Terrain: Mapzen Terrarium / AWS Open Data.'
  }
  const out = resolve(dir, 'export')
  await mkdir(out, { recursive: true })
  const mf = build3mf(result)
  await writeFile(resolve(out, 'toronto.3mf'), mf)
  const stl = buildSingleStl(result)
  await writeFile(resolve(out, 'toronto.stl'), stl)
  const zip = buildStlBundle(result)
  await writeFile(resolve(out, 'toronto-stl.zip'), zip)
  const glb = await buildGlb(result)
  await writeFile(resolve(out, 'toronto.glb'), glb)
  console.log({ triangles: meta.stats.triangles, mf: mf.length, stl: stl.length, zip: zip.length, glb: glb.length })
}
main().catch((error) => { console.error(error); process.exit(1) })
