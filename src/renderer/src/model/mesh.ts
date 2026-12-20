import earcut from 'earcut'
import type { Pt } from './geo'
import { ensureWinding, ringArea, ringCentroid } from './geo'

export interface MeshBuilderOptions {
  triangleLimit?: number
}

/**
 * A triangle-soup builder. Keeping every layer as a closed shell means slicers
 * can union separate objects safely without repairing open surfaces.
 */
export class MeshBuilder {
  readonly positions: number[] = []
  private limit: number

  constructor(options: MeshBuilderOptions = {}) {
    this.limit = options.triangleLimit ?? 4_000_000
  }

  get triangleCount(): number {
    return this.positions.length / 9
  }

  addTriangle(a: [number, number, number], b: [number, number, number], c: [number, number, number]): void {
    if (this.positions.length / 9 >= this.limit) throw new Error('The model is too complex. Reduce the terrain resolution or area size.')
    this.positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2])
  }

  addQuad(
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number],
    expectedNormal?: [number, number, number]
  ): void {
    const n = normalOf(a, b, c)
    if (expectedNormal && dot(n, expectedNormal) < 0) {
      this.addTriangle(a, c, b)
      this.addTriangle(a, d, c)
    } else {
      this.addTriangle(a, b, c)
      this.addTriangle(a, c, d)
    }
  }

  finish(): Float32Array {
    return new Float32Array(this.positions)
  }
}

function normalOf(a: [number, number, number], b: [number, number, number], c: [number, number, number]): [number, number, number] {
  const ux = b[0] - a[0]
  const uy = b[1] - a[1]
  const uz = b[2] - a[2]
  const vx = c[0] - a[0]
  const vy = c[1] - a[1]
  const vz = c[2] - a[2]
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
}

function dot(a: [number, number, number], b: [number, number, number]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

interface Triangulation {
  flat: number[]
  holeIndices: number[]
  triangles: number[]
}

function prepareTriangulation(rings: Pt[][]): Triangulation | null {
  if (!rings.length || rings[0].length < 3) return null
  const normalized: Pt[][] = rings.map((ring, index) => ensureWinding(cleanRing(ring), index > 0))
  const flat: number[] = []
  const holeIndices: number[] = []
  for (let r = 0; r < normalized.length; r += 1) {
    if (r > 0) holeIndices.push(flat.length / 2)
    for (const [x, y] of normalized[r]) flat.push(x, y)
  }
  let triangles: number[] = []
  try {
    triangles = earcut(flat, holeIndices, 2)
  } catch {
    return null
  }
  if (!triangles.length) return null
  return { flat, holeIndices, triangles }
}

function cleanRing(points: Pt[], tolerance = 1e-5): Pt[] {
  const out: Pt[] = []
  for (const p of points) {
    if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue
    const last = out[out.length - 1]
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > tolerance) out.push([p[0], p[1]])
  }
  if (out.length > 1) {
    const first = out[0]
    const last = out[out.length - 1]
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) <= tolerance) out.pop()
  }
  return out
}

function topWinding(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): boolean {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax) > 0
}

/**
 * Extrude one or more rings (outer first, holes after) into a closed vertical
 * solid. Top and bottom heights can vary per XY position, which lets us drape
 * land cover over terrain and sink walls into the ground.
 */
export function addExtrudedRings(
  mesh: MeshBuilder,
  rings: Pt[][],
  topZ: (p: Pt) => number,
  bottomZ: (p: Pt) => number,
  options: { topCap?: boolean; bottomCap?: boolean } = {}
): boolean {
  const prepared = prepareTriangulation(rings)
  if (!prepared) return false
  const normalized = rings.map((ring, index) => ensureWinding(cleanRing(ring), index > 0))

  // Top and bottom caps.
  for (let t = 0; t < prepared.triangles.length; t += 3) {
    const i0 = prepared.triangles[t]
    const i1 = prepared.triangles[t + 1]
    const i2 = prepared.triangles[t + 2]
    const p0: Pt = [prepared.flat[i0 * 2], prepared.flat[i0 * 2 + 1]]
    const p1: Pt = [prepared.flat[i1 * 2], prepared.flat[i1 * 2 + 1]]
    const p2: Pt = [prepared.flat[i2 * 2], prepared.flat[i2 * 2 + 1]]
    const top = [
      [p0[0], p0[1], topZ(p0)],
      [p1[0], p1[1], topZ(p1)],
      [p2[0], p2[1], topZ(p2)]
    ] as Array<[number, number, number]>
    if (options.topCap !== false) {
      if (topWinding(p0[0], p0[1], p1[0], p1[1], p2[0], p2[1])) mesh.addTriangle(top[0], top[1], top[2])
      else mesh.addTriangle(top[0], top[2], top[1])
    }
    if (options.bottomCap === false) continue
    const bottom = [
      [p0[0], p0[1], bottomZ(p0)],
      [p1[0], p1[1], bottomZ(p1)],
      [p2[0], p2[1], bottomZ(p2)]
    ] as Array<[number, number, number]>
    if (topWinding(p0[0], p0[1], p1[0], p1[1], p2[0], p2[1])) mesh.addTriangle(bottom[0], bottom[2], bottom[1])
    else mesh.addTriangle(bottom[0], bottom[1], bottom[2])
  }

  // Side walls for every ring. Outer is CCW, so its right-hand side is outward;
  // holes are CW, which makes the same formula point into the hole.
  for (const ring of normalized) {
    for (let i = 0; i < ring.length; i += 1) {
      const a = ring[i]
      const b = ring[(i + 1) % ring.length]
      const dx = b[0] - a[0]
      const dy = b[1] - a[1]
      const len = Math.hypot(dx, dy)
      if (len < 1e-7) continue
      const expected: [number, number, number] = [dy / len, -dx / len, 0]
      mesh.addQuad(
        [a[0], a[1], bottomZ(a)],
        [b[0], b[1], bottomZ(b)],
        [b[0], b[1], topZ(b)],
        [a[0], a[1], topZ(a)],
        expected
      )
    }
  }
  return true
}

export function triangulatePolygon(rings: Pt[][]): number[] {
  return prepareTriangulation(rings)?.triangles ?? []
}

/** Terrain top is a pre-triangulated height field; base and skirts close it. */
export function addTerrainSolid(
  mesh: MeshBuilder,
  points: Pt[],
  topHeights: number[],
  triangles: number[],
  boundary: Pt[],
  boundaryHeights: number[],
  baseZ: number
): void {
  for (let t = 0; t < triangles.length; t += 3) {
    const i0 = triangles[t]
    const i1 = triangles[t + 1]
    const i2 = triangles[t + 2]
    const a: [number, number, number] = [points[i0][0], points[i0][1], topHeights[i0]]
    const b: [number, number, number] = [points[i1][0], points[i1][1], topHeights[i1]]
    const c: [number, number, number] = [points[i2][0], points[i2][1], topHeights[i2]]
    const n = normalOf(a, b, c)
    if (n[2] >= 0) mesh.addTriangle(a, b, c)
    else mesh.addTriangle(a, c, b)
  }

  // Bottom cap: the area is convex, so a centroid fan is safe and cheap.
  const [cx, cy] = ringCentroid(boundary)
  for (let i = 0; i < boundary.length; i += 1) {
    const a = boundary[i]
    const b = boundary[(i + 1) % boundary.length]
    mesh.addTriangle([cx, cy, baseZ], [b[0], b[1], baseZ], [a[0], a[1], baseZ])
  }

  // Perimeter skirt.
  for (let i = 0; i < boundary.length; i += 1) {
    const a = boundary[i]
    const b = boundary[(i + 1) % boundary.length]
    const az = boundaryHeights[i]
    const bz = boundaryHeights[(i + 1) % boundary.length]
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const len = Math.hypot(dx, dy) || 1
    mesh.addQuad(
      [a[0], a[1], baseZ],
      [b[0], b[1], baseZ],
      [b[0], b[1], bz],
      [a[0], a[1], az],
      [dy / len, -dx / len, 0]
    )
  }
}

export interface RibbonOptions {
  widthMm: number
  heightMm: number
  embedMm: number
  terrainZ: (x: number, y: number) => number
}

/**
 * A draped ribbon with vertical sides. Used for roads and railways.
 */
export function addRibbon(mesh: MeshBuilder, line: Pt[], options: RibbonOptions): void {
  if (line.length < 2) return
  const half = Math.max(0.18, options.widthMm) / 2
  const sections: Array<{ left: Pt; right: Pt }> = []
  for (let i = 0; i < line.length; i += 1) {
    const prev = line[Math.max(0, i - 1)]
    const next = line[Math.min(line.length - 1, i + 1)]
    let dx = next[0] - prev[0]
    let dy = next[1] - prev[1]
    const len = Math.hypot(dx, dy)
    if (len < 1e-7) {
      dx = 1
      dy = 0
    } else {
      dx /= len
      dy /= len
    }
    const normal: Pt = [-dy, dx]
    let miter = 1
    if (i > 0 && i < line.length - 1) {
      const pdx = line[i][0] - line[i - 1][0]
      const pdy = line[i][1] - line[i - 1][1]
      const ndx = line[i + 1][0] - line[i][0]
      const ndy = line[i + 1][1] - line[i][1]
      const pl = Math.hypot(pdx, pdy) || 1
      const nl = Math.hypot(ndx, ndy) || 1
      const n1: Pt = [-pdy / pl, pdx / pl]
      const n2: Pt = [-ndy / nl, ndx / nl]
      const avg: Pt = [n1[0] + n2[0], n1[1] + n2[1]]
      const avgLen = Math.hypot(avg[0], avg[1]) || 1
      miter = Math.min(3, 1 / Math.max(0.35, (avg[0] * normal[0] + avg[1] * normal[1]) / avgLen))
    }
    sections.push({
      left: [line[i][0] + normal[0] * half * miter, line[i][1] + normal[1] * half * miter],
      right: [line[i][0] - normal[0] * half * miter, line[i][1] - normal[1] * half * miter]
    })
  }

  const topAt = (p: Pt): number => options.terrainZ(p[0], p[1]) + options.heightMm
  const bottomAt = (p: Pt): number => options.terrainZ(p[0], p[1]) - options.embedMm
  const crossTop: Array<{ leftZ: number; rightZ: number }> = sections.map((s) => ({
    leftZ: topAt(s.left),
    rightZ: topAt(s.right)
  }))
  const crossBottom = sections.map((s) => ({ leftZ: bottomAt(s.left), rightZ: bottomAt(s.right) }))

  for (let i = 0; i < sections.length - 1; i += 1) {
    const s0 = sections[i]
    const s1 = sections[i + 1]
    const t0 = crossTop[i]
    const t1 = crossTop[i + 1]
    const b0 = crossBottom[i]
    const b1 = crossBottom[i + 1]
    const l0t: [number, number, number] = [s0.left[0], s0.left[1], t0.leftZ]
    const r0t: [number, number, number] = [s0.right[0], s0.right[1], t0.rightZ]
    const l1t: [number, number, number] = [s1.left[0], s1.left[1], t1.leftZ]
    const r1t: [number, number, number] = [s1.right[0], s1.right[1], t1.rightZ]
    const l0b: [number, number, number] = [s0.left[0], s0.left[1], b0.leftZ]
    const r0b: [number, number, number] = [s0.right[0], s0.right[1], b0.rightZ]
    const l1b: [number, number, number] = [s1.left[0], s1.left[1], b1.leftZ]
    const r1b: [number, number, number] = [s1.right[0], s1.right[1], b1.rightZ]
    mesh.addQuad(l0t, r0t, r1t, l1t, [0, 0, 1])
    mesh.addQuad(l0b, l1b, r1b, r0b, [0, 0, -1])
    mesh.addQuad(l0b, l0t, l1t, l1b, [-1, 0, 0])
    mesh.addQuad(r0b, r1b, r1t, r0t, [1, 0, 0])
  }

  // End caps.
  const first = sections[0]
  const last = sections[sections.length - 1]
  const firstTop = crossTop[0]
  const firstBottom = crossBottom[0]
  const lastTop = crossTop[crossTop.length - 1]
  const lastBottom = crossBottom[crossBottom.length - 1]
  const dx0 = line[1][0] - line[0][0]
  const dy0 = line[1][1] - line[0][1]
  const dl0 = Math.hypot(dx0, dy0) || 1
  mesh.addQuad(
    [first.left[0], first.left[1], firstBottom.leftZ],
    [first.right[0], first.right[1], firstBottom.rightZ],
    [first.right[0], first.right[1], firstTop.rightZ],
    [first.left[0], first.left[1], firstTop.leftZ],
    [-dx0 / dl0, -dy0 / dl0, 0]
  )
  const dx1 = line[line.length - 1][0] - line[line.length - 2][0]
  const dy1 = line[line.length - 1][1] - line[line.length - 2][1]
  const dl1 = Math.hypot(dx1, dy1) || 1
  mesh.addQuad(
    [last.right[0], last.right[1], lastBottom.rightZ],
    [last.left[0], last.left[1], lastBottom.leftZ],
    [last.left[0], last.left[1], lastTop.leftZ],
    [last.right[0], last.right[1], lastTop.rightZ],
    [dx1 / dl1, dy1 / dl1, 0]
  )
}

export function addCone(
  mesh: MeshBuilder,
  x: number,
  y: number,
  baseZ: number,
  radius: number,
  height: number,
  segments = 7,
  phase = 0
): void {
  const r = Math.max(0.16, radius)
  const h = Math.max(0.35, height)
  const apex: [number, number, number] = [x, y, baseZ + h]
  const ring: Array<[number, number, number]> = []
  for (let i = 0; i < segments; i += 1) {
    const a = (i / segments) * Math.PI * 2 + phase
    ring.push([x + Math.cos(a) * r, y + Math.sin(a) * r, baseZ])
  }
  for (let i = 0; i < segments; i += 1) {
    const a = ring[i]
    const b = ring[(i + 1) % segments]
    mesh.addTriangle(a, b, apex)
    mesh.addTriangle([x, y, baseZ], b, a)
  }
}


/** Closed cylinder, used for trunks and palm stems. */
export function addCylinder(
  mesh: MeshBuilder,
  x: number,
  y: number,
  baseZ: number,
  radius: number,
  height: number,
  segments = 6
): void {
  const r = Math.max(0.08, radius)
  const h = Math.max(0.2, height)
  const lower: Array<[number, number, number]> = []
  const upper: Array<[number, number, number]> = []
  for (let i = 0; i < segments; i += 1) {
    const a = (i / segments) * Math.PI * 2
    lower.push([x + Math.cos(a) * r, y + Math.sin(a) * r, baseZ])
    upper.push([x + Math.cos(a) * r, y + Math.sin(a) * r, baseZ + h])
  }
  const axis: [number, number, number] = [x, y, baseZ + h / 2]
  for (let i = 0; i < segments; i += 1) {
    const j = (i + 1) % segments
    addFace(mesh, lower[i], lower[j], upper[j], axis)
    addFace(mesh, lower[i], upper[j], upper[i], axis)
    addFace(mesh, [x, y, baseZ], lower[i], lower[j], [x, y, baseZ - 1])
    addFace(mesh, [x, y, baseZ + h], upper[j], upper[i], [x, y, baseZ + h + 1])
  }
}

function addFace(
  mesh: MeshBuilder,
  a: [number, number, number],
  b: [number, number, number],
  c: [number, number, number],
  inside: [number, number, number]
): void {
  const n = normalOf(a, b, c)
  const centroid: [number, number, number] = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3]
  const out: [number, number, number] = [centroid[0] - inside[0], centroid[1] - inside[1], centroid[2] - inside[2]]
  if (dot(n, out) < 0) mesh.addTriangle(a, c, b)
  else mesh.addTriangle(a, b, c)
}

/**
 * A low-poly, deterministically bumpy canopy. The bumps and asymmetry stop a
 * row of trees from reading as identical traffic cones while keeping every
 * tree a single closed printable shell.
 */
export function addBumpyCanopy(
  mesh: MeshBuilder,
  x: number,
  y: number,
  baseZ: number,
  radius: number,
  height: number,
  seed: number,
  segments = 8,
  rings = 4
): void {
  const r = Math.max(0.22, radius)
  const h = Math.max(0.35, height)
  const centerZ = baseZ + h * 0.52
  const rz = h * 0.48
  const rows: Array<Array<[number, number, number]>> = []
  for (let i = 1; i < rings; i += 1) {
    const phi = -Math.PI / 2 + (Math.PI * i) / rings
    const ring: Array<[number, number, number]> = []
    for (let j = 0; j < segments; j += 1) {
      const theta = (j / segments) * Math.PI * 2
      const bump = 1 + 0.13 * Math.sin(seed + i * 2.1 + j * 1.7) + 0.07 * Math.cos(seed * 0.7 + j * 3.1 - i)
      const rad = r * Math.cos(phi) * bump
      ring.push([
        x + Math.cos(theta) * rad,
        y + Math.sin(theta) * rad,
        centerZ + Math.sin(phi) * rz * (1 + (bump - 1) * 0.35)
      ])
    }
    rows.push(ring)
  }
  const center: [number, number, number] = [x, y, centerZ]
  const top: [number, number, number] = [x, y, centerZ + rz]
  const bottom: [number, number, number] = [x, y, centerZ - rz]
  const first = rows[0]
  const last = rows[rows.length - 1]
  for (let j = 0; j < segments; j += 1) {
    const k = (j + 1) % segments
    addFace(mesh, bottom, first[k], first[j], center)
    addFace(mesh, top, last[j], last[k], center)
  }
  for (let i = 0; i < rows.length - 1; i += 1) {
    const lower = rows[i]
    const upper = rows[i + 1]
    for (let j = 0; j < segments; j += 1) {
      const k = (j + 1) % segments
      addFace(mesh, lower[j], lower[k], upper[k], center)
      addFace(mesh, lower[j], upper[k], upper[j], center)
    }
  }
}

export function addEvergreenTree(
  mesh: MeshBuilder,
  x: number,
  y: number,
  baseZ: number,
  radius: number,
  height: number,
  seed: number
): void {
  const r = Math.max(0.24, radius)
  const h = Math.max(0.5, height)
  addCylinder(mesh, x, y, baseZ, r * 0.14, h * 0.34, 5)
  const tiers = 3
  for (let i = 0; i < tiers; i += 1) {
    const t = i / tiers
    addCone(mesh, x + Math.sin(seed + i) * r * 0.05, y + Math.cos(seed + i) * r * 0.05, baseZ + h * (0.18 + t * 0.24), r * (1 - t * 0.28), h * (0.42 - t * 0.05), 7, seed + i * 0.8)
  }
}


/** A flat underside for a roof solid. The roof's top surface shares this ring. */
export function addRoofBottom(mesh: MeshBuilder, corners: Pt[], z: number): boolean {
  const prepared = prepareTriangulation([corners])
  if (!prepared) return false
  for (let i = 0; i < prepared.triangles.length; i += 3) {
    const a = prepared.triangles[i]
    const b = prepared.triangles[i + 1]
    const c = prepared.triangles[i + 2]
    mesh.addTriangle(
      [prepared.flat[a * 2], prepared.flat[a * 2 + 1], z],
      [prepared.flat[c * 2], prepared.flat[c * 2 + 1], z],
      [prepared.flat[b * 2], prepared.flat[b * 2 + 1], z]
    )
  }
  return true
}

/**
 * A closed mono-pitch roof: a planar top, a bottom cap at the eave, and
 * perimeter faces joining the two. Direction is the uphill direction in local
 * mm coordinates.
 */
export function addShedRoofSolid(
  mesh: MeshBuilder,
  corners: Pt[],
  eaveZ: number,
  rise: number,
  direction: Pt
): boolean {
  if (corners.length < 3) return false
  const dx = direction[0] || 0
  const dy = direction[1] || 1
  const length = Math.hypot(dx, dy) || 1
  const ux = dx / length
  const uy = dy / length
  let minProjection = Infinity
  let maxProjection = -Infinity
  for (const corner of corners) {
    const projection = corner[0] * ux + corner[1] * uy
    if (projection < minProjection) minProjection = projection
    if (projection > maxProjection) maxProjection = projection
  }
  const span = Math.max(0.01, maxProjection - minProjection)
  const top = new Map<number, [number, number, number]>()
  corners.forEach((corner, index) => {
    const t = (corner[0] * ux + corner[1] * uy - minProjection) / span
    top.set(index, [corner[0], corner[1], eaveZ + rise * t])
  })
  const prepared = prepareTriangulation([corners])
  if (!prepared) return false
  const [cx, cy] = ringCentroid(corners)
  for (let i = 0; i < prepared.triangles.length; i += 3) {
    const ia = prepared.triangles[i]
    const ib = prepared.triangles[i + 1]
    const ic = prepared.triangles[i + 2]
    const a = top.get(ia)!
    const b = top.get(ib)!
    const c = top.get(ic)!
    const n = normalOf(a, b, c)
    if (n[2] >= 0) mesh.addTriangle(a, b, c)
    else mesh.addTriangle(a, c, b)
  }
  for (let i = 0; i < prepared.triangles.length; i += 3) {
    const ia = prepared.triangles[i]
    const ib = prepared.triangles[i + 1]
    const ic = prepared.triangles[i + 2]
    mesh.addTriangle(
      [prepared.flat[ic * 2], prepared.flat[ic * 2 + 1], eaveZ],
      [prepared.flat[ib * 2], prepared.flat[ib * 2 + 1], eaveZ],
      [prepared.flat[ia * 2], prepared.flat[ia * 2 + 1], eaveZ]
    )
  }
  for (let i = 0; i < corners.length; i += 1) {
    const j = (i + 1) % corners.length
    const a = corners[i]
    const b = corners[j]
    const bottomA: [number, number, number] = [a[0], a[1], eaveZ]
    const bottomB: [number, number, number] = [b[0], b[1], eaveZ]
    const topA = top.get(i)!
    const topB = top.get(j)!
    const mid: [number, number, number] = [(a[0] + b[0]) / 2 - cx, (a[1] + b[1]) / 2 - cy, 0]
    mesh.addQuad(bottomA, bottomB, topB, topA, mid)
  }
  return true
}

/** A closed picture-frame solid, used for the optional border rim. */
export function addRim(
  mesh: MeshBuilder,
  outer: Pt[],
  inner: Pt[],
  topZ: number,
  baseZ: number
): void {
  const n = Math.min(outer.length, inner.length)
  if (n < 3) return
  for (let i = 0; i < n; i += 1) {
    const j = (i + 1) % n
    const o0: [number, number, number] = [outer[i][0], outer[i][1], topZ]
    const o1: [number, number, number] = [outer[j][0], outer[j][1], topZ]
    const i0: [number, number, number] = [inner[i][0], inner[i][1], topZ]
    const i1: [number, number, number] = [inner[j][0], inner[j][1], topZ]
    mesh.addQuad(o0, o1, i1, i0, [0, 0, 1])
    mesh.addQuad([o0[0], o0[1], baseZ], [i0[0], i0[1], baseZ], [i1[0], i1[1], baseZ], [o1[0], o1[1], baseZ], [0, 0, -1])
    const dx = outer[j][0] - outer[i][0]
    const dy = outer[j][1] - outer[i][1]
    const len = Math.hypot(dx, dy) || 1
    mesh.addQuad(
      [outer[i][0], outer[i][1], baseZ],
      [outer[j][0], outer[j][1], baseZ],
      o1,
      o0,
      [dy / len, -dx / len, 0]
    )
    mesh.addQuad(
      [inner[i][0], inner[i][1], baseZ],
      i0,
      i1,
      [inner[j][0], inner[j][1], baseZ],
      [-dy / len, dx / len, 0]
    )
  }
}

interface RoofFrame {
  center: Pt
  longDir: Pt
  longHalf: number
  shortHalf: number
  longA: [Pt, Pt]
  longB: [Pt, Pt]
  endA: [Pt, Pt]
  endB: [Pt, Pt]
}

function midpoint(a: Pt, b: Pt): Pt {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
}

function sub(a: Pt, b: Pt): Pt {
  return [a[0] - b[0], a[1] - b[1]]
}

function lengthOf(v: Pt): number {
  return Math.hypot(v[0], v[1])
}

function normalize(v: Pt): Pt {
  const l = lengthOf(v) || 1
  return [v[0] / l, v[1] / l]
}

function roofFrame(corners: Pt[]): RoofFrame | null {
  if (corners.length !== 4) return null
  const [p0, p1, p2, p3] = corners
  const longFirst = distance(p0, p1) >= distance(p1, p2)
  const longA: [Pt, Pt] = longFirst ? [p0, p1] : [p1, p2]
  const longB: [Pt, Pt] = longFirst ? [p3, p2] : [p0, p3]
  const endA: [Pt, Pt] = longFirst ? [p1, p2] : [p0, p1]
  const endB: [Pt, Pt] = longFirst ? [p3, p0] : [p2, p3]
  const midA = midpoint(endA[0], endA[1])
  const midB = midpoint(endB[0], endB[1])
  const center: Pt = [(p0[0] + p1[0] + p2[0] + p3[0]) / 4, (p0[1] + p1[1] + p2[1] + p3[1]) / 4]
  const longDir = normalize(sub(midA, midB))
  const longHalf = distance(midA, midB) / 2
  const shortHalf = distance(midpoint(longA[0], longA[1]), midpoint(longB[0], longB[1])) / 2
  return { center, longDir, longHalf, shortHalf, longA, longB, endA, endB }
}

function addOrientedTriangle(
  mesh: MeshBuilder,
  a: [number, number, number],
  b: [number, number, number],
  c: [number, number, number],
  expected: [number, number, number]
): void {
  const n = normalOf(a, b, c)
  if (dot(n, expected) < 0) mesh.addTriangle(a, c, b)
  else mesh.addTriangle(a, b, c)
}

/**
 * A ridge roof closed by the building walls. ridgeHalf = longHalf makes a
 * gabled roof; a shorter ridge makes a hipped roof; zero makes a pyramid.
 * Either way the four roof planes meet the eave ring exactly.
 */
export function addRidgedRoof(
  mesh: MeshBuilder,
  corners: Pt[],
  eaveZ: number,
  rise: number,
  ridgeHalf: number
): boolean {
  const frame = roofFrame(corners)
  if (!frame) return false
  const half = Math.max(0, Math.min(frame.longHalf, ridgeHalf))
  const rA: [number, number, number] = [
    frame.center[0] + frame.longDir[0] * half,
    frame.center[1] + frame.longDir[1] * half,
    eaveZ + rise
  ]
  const rB: [number, number, number] = [
    frame.center[0] - frame.longDir[0] * half,
    frame.center[1] - frame.longDir[1] * half,
    eaveZ + rise
  ]
  const a0: [number, number, number] = [frame.longA[0][0], frame.longA[0][1], eaveZ]
  const a1: [number, number, number] = [frame.longA[1][0], frame.longA[1][1], eaveZ]
  const b0: [number, number, number] = [frame.longB[0][0], frame.longB[0][1], eaveZ]
  const b1: [number, number, number] = [frame.longB[1][0], frame.longB[1][1], eaveZ]
  mesh.addQuad(a0, a1, rA, rB, [0, 0, 1])
  mesh.addQuad(b0, b1, rA, rB, [0, 0, 1])
  const outA = normalize(sub(midpoint(frame.endA[0], frame.endA[1]), frame.center))
  const outB = normalize(sub(midpoint(frame.endB[0], frame.endB[1]), frame.center))
  addOrientedTriangle(
    mesh,
    [frame.endA[0][0], frame.endA[0][1], eaveZ],
    [frame.endA[1][0], frame.endA[1][1], eaveZ],
    rA,
    [outA[0], outA[1], 0]
  )
  addOrientedTriangle(
    mesh,
    [frame.endB[0][0], frame.endB[0][1], eaveZ],
    [frame.endB[1][0], frame.endB[1][1], eaveZ],
    rB,
    [outB[0], outB[1], 0]
  )
  return true
}

/** A single apex for non-rectangular or pyramidal footprints. */
export function addPyramidRoof(
  mesh: MeshBuilder,
  corners: Pt[],
  eaveZ: number,
  rise: number
): boolean {
  if (corners.length < 3) return false
  const [cx, cy] = ringCentroid(corners)
  const apex: [number, number, number] = [cx, cy, eaveZ + rise]
  for (let i = 0; i < corners.length; i += 1) {
    const a = corners[i]
    const b = corners[(i + 1) % corners.length]
    const av: [number, number, number] = [a[0], a[1], eaveZ]
    const bv: [number, number, number] = [b[0], b[1], eaveZ]
    const n = normalOf(av, bv, apex)
    if (n[2] >= 0) mesh.addTriangle(av, bv, apex)
    else mesh.addTriangle(av, apex, bv)
  }
  return true
}

export function isNearRectangle(corners: Pt[]): boolean {
  if (corners.length !== 4) return false
  const edges: Pt[] = []
  for (let i = 0; i < 4; i += 1) edges.push(sub(corners[(i + 1) % 4], corners[i]))
  for (let i = 0; i < 4; i += 1) {
    const e0 = edges[i]
    const e1 = edges[(i + 1) % 4]
    const cosine = Math.abs((e0[0] * e1[0] + e0[1] * e1[1]) / ((lengthOf(e0) || 1) * (lengthOf(e1) || 1)))
    if (cosine > 0.02) return false
  }
  const opposite = Math.abs(lengthOf(edges[0]) - lengthOf(edges[2])) / Math.max(lengthOf(edges[0]), lengthOf(edges[2]), 1)
  const opposite2 = Math.abs(lengthOf(edges[1]) - lengthOf(edges[3])) / Math.max(lengthOf(edges[1]), lengthOf(edges[3]), 1)
  return opposite < 0.025 && opposite2 < 0.025
}

export function roofRidgeHalf(corners: Pt[], gabled: boolean): number {
  const frame = roofFrame(corners)
  if (!frame) return 0
  return gabled ? frame.longHalf : Math.max(0, frame.longHalf - frame.shortHalf)
}

function distance(a: Pt, b: Pt): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1])
}
