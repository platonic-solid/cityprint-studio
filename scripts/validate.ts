import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

async function main() {
  const dir = resolve(process.env.CITYPRINT_TEST_DIR ?? 'test-output')
  const keys = process.argv.slice(2)
  const layers = keys.length ? keys : ['base', 'roads', 'parks', 'water', 'rail', 'trees', 'buildings']
  for (const key of layers) {
    let buffer: Buffer
    try {
      buffer = await readFile(resolve(dir, `${key}.f32`))
    } catch {
      continue
    }
    const positions = new Float32Array(buffer.buffer, buffer.byteOffset, buffer.byteLength / 4)
    const triangles = positions.length / 9
    const edges = new Map<string, number>()
    let degenerate = 0
    let minZ = Infinity
    let maxZ = -Infinity
    for (let t = 0; t < triangles; t += 1) {
      const idx = [t * 9, t * 9 + 3, t * 9 + 6]
      const verts = idx.map((i) => [positions[i], positions[i + 1], positions[i + 2]])
      const area2 = Math.hypot(
        (verts[1][1] - verts[0][1]) * (verts[2][2] - verts[0][2]) - (verts[1][2] - verts[0][2]) * (verts[2][1] - verts[0][1]),
        (verts[1][2] - verts[0][2]) * (verts[2][0] - verts[0][0]) - (verts[1][0] - verts[0][0]) * (verts[2][2] - verts[0][2]),
        (verts[1][0] - verts[0][0]) * (verts[2][1] - verts[0][1]) - (verts[1][1] - verts[0][1]) * (verts[2][0] - verts[0][0])
      )
      if (area2 < 1e-9) degenerate += 1
      for (const v of verts) {
        minZ = Math.min(minZ, v[2])
        maxZ = Math.max(maxZ, v[2])
      }
      for (let e = 0; e < 3; e += 1) {
        const a = verts[e].map((n) => n.toFixed(4)).join(',')
        const b = verts[(e + 1) % 3].map((n) => n.toFixed(4)).join(',')
        // Zero-length edges belong to degenerate triangles; they are not
        // holes, and slicers ignore them. Count only real perimeter edges.
        if (a === b) continue
        const edge = a < b ? `${a}|${b}` : `${b}|${a}`
        edges.set(edge, (edges.get(edge) ?? 0) + 1)
      }
    }
    let boundary = 0
    let nonManifold = 0
    for (const count of edges.values()) {
      if (count === 1) boundary += 1
      else if (count > 2) nonManifold += 1
    }
    console.log(`${key.padEnd(10)} tris=${triangles.toString().padStart(7)} boundaryEdges=${boundary.toString().padStart(6)} nonManifold=${nonManifold.toString().padStart(5)} degenerate=${degenerate} z=${minZ.toFixed(2)}..${maxZ.toFixed(2)}`)
  }
}
main().catch((error) => { console.error(error); process.exit(1) })
