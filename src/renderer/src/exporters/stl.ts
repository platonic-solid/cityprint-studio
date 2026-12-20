import { zipSync } from 'fflate'
import type { GenerateResult, LayerMeshData } from '../../../shared/types'

function normal(a: number[], b: number[], c: number[]): [number, number, number] {
  const ux = b[0] - a[0]
  const uy = b[1] - a[1]
  const uz = b[2] - a[2]
  const vx = c[0] - a[0]
  const vy = c[1] - a[1]
  const vz = c[2] - a[2]
  const nx = uy * vz - uz * vy
  const ny = uz * vx - ux * vz
  const nz = ux * vy - uy * vx
  const length = Math.hypot(nx, ny, nz)
  return length > 0 ? [nx / length, ny / length, nz / length] : [0, 0, 0]
}

function concatPositions(layers: LayerMeshData[]): Float32Array {
  const total = layers.reduce((sum, layer) => sum + layer.positions.length, 0)
  const out = new Float32Array(total)
  let offset = 0
  for (const layer of layers) {
    out.set(layer.positions, offset)
    offset += layer.positions.length
  }
  return out
}

export function buildBinaryStl(positions: Float32Array, title: string): Uint8Array {
  const triangleCount = Math.floor(positions.length / 9)
  const buffer = new ArrayBuffer(84 + triangleCount * 50)
  const view = new DataView(buffer)
  const header = new TextEncoder().encode(`Cityprint Studio — ${title}`.slice(0, 79))
  new Uint8Array(buffer, 0, 80).set(header)
  view.setUint32(80, triangleCount, true)
  let offset = 84
  for (let t = 0; t < triangleCount; t += 1) {
    const i = t * 9
    const a = [positions[i], positions[i + 1], positions[i + 2]]
    const b = [positions[i + 3], positions[i + 4], positions[i + 5]]
    const c = [positions[i + 6], positions[i + 7], positions[i + 8]]
    const n = normal(a, b, c)
    view.setFloat32(offset, n[0], true)
    view.setFloat32(offset + 4, n[1], true)
    view.setFloat32(offset + 8, n[2], true)
    view.setFloat32(offset + 12, a[0], true)
    view.setFloat32(offset + 16, a[1], true)
    view.setFloat32(offset + 20, a[2], true)
    view.setFloat32(offset + 24, b[0], true)
    view.setFloat32(offset + 28, b[1], true)
    view.setFloat32(offset + 32, b[2], true)
    view.setFloat32(offset + 36, c[0], true)
    view.setFloat32(offset + 40, c[1], true)
    view.setFloat32(offset + 44, c[2], true)
    view.setUint16(offset + 48, 0, true)
    offset += 50
  }
  return new Uint8Array(buffer)
}

export function slug(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .toLowerCase()
    .slice(0, 60) || 'cityprint-model'
}

export function buildStlBundle(result: GenerateResult): Uint8Array {
  const files: Record<string, Uint8Array> = {}
  for (const layer of result.layers) {
    if (!layer.positions.length) continue
    files[`${slug(layer.name)}.stl`] = buildBinaryStl(layer.positions, layer.name)
  }
  files['README.txt'] = new TextEncoder().encode(
    `${result.title}\n\n${result.attribution}\n\nImport every STL at once and merge them into one object so each part keeps its colour assignment.\n`
  )
  return zipSync(files, { level: 6 })
}

export function buildSingleStl(result: GenerateResult): Uint8Array {
  return buildBinaryStl(concatPositions(result.layers), result.title)
}
