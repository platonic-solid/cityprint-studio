import type {
  AreaSelection,
  GenerateResult,
  LayerKey,
  LayerMeshData,
  ModelBounds,
  ModelSettings,
  LidarGrid,
  MassingPoint,
  ModelStats,
  OsmElement,
  Palette,
  TerrainGrid
} from '../../../shared/types'
import { LAYER_NAMES } from '../../../shared/types'
import Delaunator from 'delaunator'
import * as polygonClippingNamespace from 'polygon-clipping'
import type { MultiPolygon, Polygon as ClipPolygon, Ring as ClipRing } from 'polygon-clipping'
import {
  areaRingMeters,
  clamp,
  clipSegmentToConvexRing,
  distanceToSegment,
  ensureWinding,
  makeFrame,
  offsetConvexRing,
  pointInPolygon,
  pointInRing,
  polylineLength,
  projectLonLat,
  resamplePolyline,
  unprojectPt,
  ringArea,
  ringBounds,
  ringCentroid
} from './geo'
import type { Pt } from './geo'
import {
  MeshBuilder,
  addBumpyCanopy,
  addCone,
  addCylinder,
  addEvergreenTree,
  addExtrudedRings,
  addPyramidRoof,
  addRibbon,
  addRidgedRoof,
  addRoofBottom,
  addShedRoofSolid,
  isNearRectangle,
  roofRidgeHalf,
  addRim,
  addTerrainSolid
} from './mesh'
import type { BuildingFeature, LineFeature, ParsedOsm, PolygonFeature, TreeFeature } from './parseOsm'
import { parseOsm, roadImportance, roadRealWidth } from './parseOsm'

const polygonClipping = ((polygonClippingNamespace as unknown as { default?: typeof polygonClippingNamespace }).default ??
  polygonClippingNamespace) as typeof polygonClippingNamespace
const intersection = polygonClipping.intersection

export interface MeasuredRoof {
  id: string
  vertices: Array<[number, number, number]>
  triangles: Array<[number, number, number]>
  anchor: [number, number]
  ground: number
  roofPlanes: number
}

export interface GenerateInput {
  area: AreaSelection
  settings: ModelSettings
  palette: Palette
  elements: OsmElement[]
  terrain: TerrainGrid | null
  title: string
  terrainSource?: string
  massing?: MassingPoint[]
  massingSource?: 'toronto-3d-massing' | 'microsoft-buildings'
  massingAttribution?: string
  lidar?: LidarGrid
  lidarAttribution?: string
  measuredRoofs?: MeasuredRoof[]
}

export type ProgressReporter = (step: string, percent: number, detail?: string) => void

class HeightField {
  private grid: TerrainGrid | null
  private values: Float32Array | null
  private frame
  private scale: number

  constructor(grid: TerrainGrid | null, area: AreaSelection, scale: number, smoothing: number) {
    this.grid = grid
    this.frame = makeFrame(area.lat, area.lon)
    this.scale = scale
    if (!grid) {
      this.values = null
      return
    }
    const raw = new Float32Array(grid.elevations)
    const strength = clamp(smoothing, 0, 1)
    if (strength > 0.01) {
      const blurred = new Float32Array(raw.length)
      const w = strength * 0.5
      for (let y = 0; y < grid.rows; y += 1) {
        for (let x = 0; x < grid.cols; x += 1) {
          let sum = 0
          let weight = 0
          for (let dy = -1; dy <= 1; dy += 1) {
            for (let dx = -1; dx <= 1; dx += 1) {
              const sx = Math.max(0, Math.min(grid.cols - 1, x + dx))
              const sy = Math.max(0, Math.min(grid.rows - 1, y + dy))
              const factor = dx === 0 && dy === 0 ? 1 : w
              sum += raw[sy * grid.cols + sx] * factor
              weight += factor
            }
          }
          blurred[y * grid.cols + x] = sum / weight
        }
      }
      this.values = blurred
    } else {
      this.values = raw
    }
  }

  get available(): boolean {
    return Boolean(this.grid && this.values)
  }

  atLonLat(lon: number, lat: number): number {
    if (!this.grid || !this.values) return 0
    const fx = clamp(((lon - this.grid.west) / (this.grid.east - this.grid.west)) * (this.grid.cols - 1), 0, this.grid.cols - 1)
    const fy = clamp(((lat - this.grid.south) / (this.grid.north - this.grid.south)) * (this.grid.rows - 1), 0, this.grid.rows - 1)
    const x0 = Math.floor(fx)
    const y0 = Math.floor(fy)
    const x1 = Math.min(this.grid.cols - 1, x0 + 1)
    const y1 = Math.min(this.grid.rows - 1, y0 + 1)
    const tx = fx - x0
    const ty = fy - y0
    const a = this.values[y0 * this.grid.cols + x0]
    const b = this.values[y0 * this.grid.cols + x1]
    const c = this.values[y1 * this.grid.cols + x0]
    const d = this.values[y1 * this.grid.cols + x1]
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty
  }

  atMm(x: number, y: number): number {
    const east = x / this.scale
    const north = y / this.scale
    const lon = this.frame.lon0 + east / this.frame.mPerDegLon
    const lat = this.frame.lat0 + north / this.frame.mPerDegLat
    return this.atLonLat(lon, lat)
  }
}

function bboxOfRings(rings: Pt[][]) {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const ring of rings) {
    const bounds = ringBounds(ring)
    minX = Math.min(minX, bounds.minX)
    minY = Math.min(minY, bounds.minY)
    maxX = Math.max(maxX, bounds.maxX)
    maxY = Math.max(maxY, bounds.maxY)
  }
  return { minX, minY, maxX, maxY }
}

function allPointsInside(ring: Pt[], area: Pt[], tolerance = 0.01): boolean {
  for (const point of ring) {
    let inside = true
    for (let i = 0; i < area.length; i += 1) {
      const a = area[i]
      const b = area[(i + 1) % area.length]
      const cross = (b[0] - a[0]) * (point[1] - a[1]) - (b[1] - a[1]) * (point[0] - a[0])
      if (cross < -tolerance) {
        inside = false
        break
      }
    }
    if (!inside) return false
  }
  return true
}

function ringsToClipPolygon(rings: Pt[][]): ClipPolygon {
  return rings.map((ring) => ring.map(([x, y]) => [x, y] as [number, number]))
}

/** Drop vertices closer than the printer can resolve, then remove near-collinear points.
 *  Complex OSM footprints otherwise produce sub-0.1 mm wall strips (which shade as saw teeth) and
 *  self-touching rings that make earcut emit fan triangles across the building. */
function simplifyRingForPrint(ring: Pt[], minDist: number, collinear = true): Pt[] {
  const deduped: Pt[] = []
  for (const point of ring) {
    const last = deduped[deduped.length - 1]
    if (!last || Math.hypot(point[0] - last[0], point[1] - last[1]) >= minDist) deduped.push([point[0], point[1]])
  }
  if (deduped.length > 2) {
    const first = deduped[0]
    const last = deduped[deduped.length - 1]
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) < minDist) deduped.pop()
  }
  if (!collinear || deduped.length < 4) return deduped
  const out: Pt[] = []
  for (let i = 0; i < deduped.length; i += 1) {
    const a = deduped[(i - 1 + deduped.length) % deduped.length]
    const b = deduped[i]
    const c = deduped[(i + 1) % deduped.length]
    const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    const span = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1
    if (Math.abs(cross) / span > minDist * 0.05) out.push(b)
  }
  return out.length >= 3 ? out : deduped
}

function clipPolygonsToArea(polygons: Pt[][][], area: Pt[]): Pt[][][] {
  const clipArea: ClipPolygon = [area.map(([x, y]) => [x, y] as [number, number])]
  const out: Pt[][][] = []
  for (const rings of polygons) {
    if (!rings.length) continue
    const bbox = bboxOfRings(rings)
    const areaBounds = ringBounds(area)
    if (bbox.maxX < areaBounds.minX || bbox.minX > areaBounds.maxX || bbox.maxY < areaBounds.minY || bbox.minY > areaBounds.maxY) {
      continue
    }
    if (allPointsInside(rings[0], area)) {
      out.push(rings.map((ring) => ring.map(([x, y]) => [x, y] as Pt)))
      continue
    }
    try {
      const result = intersection(ringsToClipPolygon(rings), clipArea) as MultiPolygon
      for (const polygon of result) {
        const converted = polygon
          .map((ring: ClipRing) => ring.map(([x, y]: [number, number]) => [x, y] as Pt))
          .filter((ring: Pt[]) => ring.length >= 3)
        if (converted.length) out.push(converted)
      }
    } catch {
      // Degenerate geometry from the map. Skipping it is safer than emitting a broken shell.
    }
  }
  return out
}

function clipLineRuns(line: Pt[], area: Pt[]): Pt[][] {
  const runs: Pt[][] = []
  let current: Pt[] | null = null
  for (let i = 1; i < line.length; i += 1) {
    const clipped = clipSegmentToConvexRing(line[i - 1], line[i], area)
    if (!clipped) {
      if (current && current.length > 1) runs.push(current)
      current = null
      continue
    }
    const [a, b] = clipped
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.02) continue
    if (!current) {
      current = [a, b]
      continue
    }
    const end = current[current.length - 1]
    if (Math.hypot(end[0] - a[0], end[1] - a[1]) < 0.06) {
      current.push(b)
    } else {
      if (current.length > 1) runs.push(current)
      current = [a, b]
    }
  }
  if (current && current.length > 1) runs.push(current)
  return runs
}

function roadWidthMm(kind: string, settings: ModelSettings, scale: number): number {
  const real = roadRealWidth(kind) * scale
  if (settings.roads.toScale) return clamp(real, settings.roads.minWidthMm, 4)
  const base: Record<string, number> = {
    motorway: 1.15,
    trunk: 1.05,
    primary: 0.92,
    secondary: 0.8,
    tertiary: 0.72,
    residential: 0.6,
    living_street: 0.56,
    service: 0.5,
    pedestrian: 0.62,
    footway: 0.43,
    cycleway: 0.46,
    path: 0.4,
    steps: 0.44,
    track: 0.46,
    runway: 2.6,
    taxiway: 1.5,
    apron: 3.2
  }
  return clamp(base[kind] ?? 0.5, settings.roads.minWidthMm, 3.2)
}

function hashTree(id: string): number {
  let h = 2166136261
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0) / 4294967296
}

function makeTree(mesh: MeshBuilder, tree: TreeFeature, height: number, terrainMm: number): void {
  const h = Math.max(0.7, height)
  const seed = hashTree(tree.id) * 31
  const radius = Math.max(0.26, Math.min(h * 0.6, tree.crownM ? tree.crownM * 0.5 * (height / 9.5) : h * 0.34))
  if (tree.kind === 'evergreen') {
    addEvergreenTree(mesh, tree.point[0], tree.point[1], terrainMm, radius, h, seed)
    return
  }
  const trunkHeight = tree.kind === 'palm' ? h * 0.72 : h * 0.46
  addCylinder(mesh, tree.point[0], tree.point[1], terrainMm, Math.max(0.09, radius * 0.14), trunkHeight, 5)
  if (tree.kind === 'palm') {
    addBumpyCanopy(mesh, tree.point[0], tree.point[1], terrainMm + trunkHeight * 0.78, radius * 1.2, h * 0.34, seed, 7, 3)
  } else {
    addBumpyCanopy(mesh, tree.point[0], tree.point[1], terrainMm + trunkHeight * 0.72, radius, h * 0.64, seed, 8, 4)
  }
}

function totalPolygonArea(rings: Pt[][]): number {
  if (!rings.length) return 0
  let area = Math.abs(ringArea(rings[0]))
  for (let i = 1; i < rings.length; i += 1) area -= Math.abs(ringArea(rings[i]))
  return Math.max(0, area)
}

function sampleLidar(grid: LidarGrid, lon: number, lat: number): { dsm: number; dtm: number } | null {
  if (lon < grid.west || lon > grid.east || lat < grid.south || lat > grid.north) return null
  const fx = ((lon - grid.west) / Math.max(1e-12, grid.east - grid.west)) * (grid.cols - 1)
  const fy = ((lat - grid.south) / Math.max(1e-12, grid.north - grid.south)) * (grid.rows - 1)
  const x0 = Math.max(0, Math.min(grid.cols - 1, Math.floor(fx)))
  const y0 = Math.max(0, Math.min(grid.rows - 1, Math.floor(fy)))
  const x1 = Math.min(grid.cols - 1, x0 + 1)
  const y1 = Math.min(grid.rows - 1, y0 + 1)
  const tx = fx - x0
  const ty = fy - y0
  const dsm00 = grid.dsm[y0 * grid.cols + x0]
  const dsm10 = grid.dsm[y0 * grid.cols + x1]
  const dsm01 = grid.dsm[y1 * grid.cols + x0]
  const dsm11 = grid.dsm[y1 * grid.cols + x1]
  const dtm00 = grid.dtm[y0 * grid.cols + x0]
  const dtm10 = grid.dtm[y0 * grid.cols + x1]
  const dtm01 = grid.dtm[y1 * grid.cols + x0]
  const dtm11 = grid.dtm[y1 * grid.cols + x1]
  const dsm = (dsm00 * (1 - tx) + dsm10 * tx) * (1 - ty) + (dsm01 * (1 - tx) + dsm11 * tx) * ty
  const dtm = (dtm00 * (1 - tx) + dtm10 * tx) * (1 - ty) + (dtm01 * (1 - tx) + dtm11 * tx) * ty
  return Number.isFinite(dsm) && Number.isFinite(dtm) ? { dsm, dtm } : null
}

function applyLidarHeights(buildings: BuildingFeature[], lidar: LidarGrid, area: AreaSelection, scale: number): number {
  const frame = makeFrame(area.lat, area.lon)
  let matched = 0
  for (const building of buildings) {
    if (building.tags['building:part']) continue
    const outer = building.rings[0]
    if (!outer || outer.length < 3) continue
    const bounds = ringBounds(outer)
    const candidates: Pt[] = [[(bounds.minX + bounds.maxX) / 2, (bounds.minY + bounds.maxY) / 2]]
    for (let i = 1; i <= 3; i += 1) {
      for (let j = 1; j <= 3; j += 1) {
        const px = bounds.minX + ((bounds.maxX - bounds.minX) * i) / 4
        const py = bounds.minY + ((bounds.maxY - bounds.minY) * j) / 4
        if (pointInRing([px, py], outer)) candidates.push([px, py])
      }
    }
    const samples: Array<{ x: number; y: number; h: number }> = []
    for (const point of candidates) {
      const lonLat = unprojectPt([point[0] / scale, point[1] / scale], frame)
      const sample = sampleLidar(lidar, lonLat.lon, lonLat.lat)
      if (!sample) continue
      const height = sample.dsm - sample.dtm
      if (Number.isFinite(height) && height > 1.5 && height < 400) samples.push({ x: point[0], y: point[1], h: height })
    }
    if (!samples.length) continue
    const heights = samples.map((sample) => sample.h).sort((a, b) => a - b)
    const relief = heights[heights.length - 1] - heights[0]
    const p = (fraction: number) => heights[Math.min(heights.length - 1, Math.floor((heights.length - 1) * fraction))]
    const median = p(0.5)
    const eave = clamp(p(0.2), 2, 350)
    const ridge = p(0.9)
    // Least-squares plane: h = ax + by + c. A small residual with a real
    // gradient is a mono-pitch roof; a large residual is a ridge/hip form.
    let meanX = 0
    let meanY = 0
    let meanH = 0
    for (const sample of samples) {
      meanX += sample.x
      meanY += sample.y
      meanH += sample.h
    }
    meanX /= samples.length
    meanY /= samples.length
    meanH /= samples.length
    let sxx = 0
    let sxy = 0
    let syy = 0
    let sxh = 0
    let syh = 0
    for (const sample of samples) {
      const dx = sample.x - meanX
      const dy = sample.y - meanY
      const dh = sample.h - meanH
      sxx += dx * dx
      sxy += dx * dy
      syy += dy * dy
      sxh += dx * dh
      syh += dy * dh
    }
    const det = sxx * syy - sxy * sxy
    let a = 0
    let b = 0
    let residual = 0
    if (Math.abs(det) > 1e-9) {
      a = (sxh * syy - syh * sxy) / det
      b = (syh * sxx - sxh * sxy) / det
      for (const sample of samples) {
        const predicted = meanH + a * (sample.x - meanX) + b * (sample.y - meanY)
        residual += (sample.h - predicted) ** 2
      }
      residual = Math.sqrt(residual / samples.length)
    }
    const slope = Math.hypot(a, b)
    const osmShape = building.roofShape
    let style: 'flat' | 'shed' | 'gable' | 'hip' = 'flat'
    if (relief < 0.9 || slope < 0.035) {
      style = 'flat'
    } else if (residual < 0.55 && slope > 0.075 && !['gabled', 'hipped', 'half-hipped', 'pyramidal'].includes(osmShape)) {
      style = 'shed'
    } else if (['gabled', 'half-hipped'].includes(osmShape)) {
      style = isNearRectangle(outer) ? 'gable' : 'hip'
    } else if (['hipped', 'pyramidal'].includes(osmShape)) {
      style = 'hip'
    } else {
      const width = bounds.maxX - bounds.minX
      const depth = bounds.maxY - bounds.minY
      style = isNearRectangle(outer) && Math.max(width, depth) / Math.max(1, Math.min(width, depth)) > 1.2 ? 'gable' : 'hip'
    }
    const rise = style === 'flat' ? 0 : Math.max(0.6, ridge - (style === 'shed' ? heights[0] : eave))
    building.heightM = style === 'flat' ? clamp(median, 2, 350) : clamp(style === 'shed' ? heights[0] : eave, 2, 350)
    building.lidarRoofStyle = style
    building.lidarRoofRiseM = clamp(rise, 0.5, 10)
    if (style === 'shed') {
      const length = Math.hypot(a, b) || 1
      building.lidarRoofDirection = [a / length, b / length]
    }
    building.lidarMatched = true
    matched += 1
  }
  return matched
}

function applyMassingHeights(
  buildings: BuildingFeature[],
  massing: MassingPoint[],
  area: AreaSelection,
  scale: number
): number {
  if (!massing.length) return 0
  const frame = makeFrame(area.lat, area.lon)
  const cell = 0.002 // about 150 m at Toronto's latitude
  const buckets = new Map<string, MassingPoint[]>()
  const bucketKey = (lon: number, lat: number) => `${Math.floor(lon / cell)}:${Math.floor(lat / cell)}`
  for (const point of massing) {
    const key = bucketKey(point.lon, point.lat)
    const list = buckets.get(key)
    if (list) list.push(point)
    else buckets.set(key, [point])
  }
  let matched = 0
  for (const building of buildings) {
    if (building.tags['building:part']) continue
    const outer = building.rings[0]
    if (!outer || outer.length < 3) continue
    const [cx, cy] = ringCentroid(outer)
    const lonLat = unprojectPt([cx / scale, cy / scale], frame)
    const bucketLon = Math.floor(lonLat.lon / cell)
    const bucketLat = Math.floor(lonLat.lat / cell)
    let best: MassingPoint | null = null
    let bestDistance = Infinity
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        const list = buckets.get(`${bucketLon + dx}:${bucketLat + dy}`)
        if (!list) continue
        for (const point of list) {
          const dxM = (point.lon - lonLat.lon) * frame.mPerDegLon
          const dyM = (point.lat - lonLat.lat) * frame.mPerDegLat
          const d2 = dxM * dxM + dyM * dyM
          if (d2 < bestDistance) {
            bestDistance = d2
            best = point
          }
        }
      }
    }
    if (!best || bestDistance > 30 * 30) continue
    const height = best.maxHeightM > 0 ? best.maxHeightM : best.avgHeightM
    if (!Number.isFinite(height) || height <= 0) continue
    building.heightM = clamp(height, 2, 350)
    building.massingMatched = true
    matched += 1
  }
  return matched
}

function hasOpenBoundary(mesh: MeshBuilder, startTriangle: number): boolean {
  const edges = new Map<string, number>()
  const positions = mesh.positions
  for (let t = startTriangle; t < positions.length / 9; t += 1) {
    const vertices: Array<[number, number, number]> = []
    for (let k = 0; k < 3; k += 1) {
      const i = t * 9 + k * 3
      vertices.push([positions[i], positions[i + 1], positions[i + 2]])
    }
    for (let e = 0; e < 3; e += 1) {
      const a = vertices[e].map((n) => n.toFixed(4)).join(',')
      const b = vertices[(e + 1) % 3].map((n) => n.toFixed(4)).join(',')
      if (a === b) continue
      const key = a < b ? `${a}|${b}` : `${b}|${a}`
      edges.set(key, (edges.get(key) ?? 0) + 1)
    }
  }
  for (const count of edges.values()) if (count === 1) return true
  return false
}

export function selectSubjectBuildings(
  buildings: BuildingFeature[],
  subject: ModelSettings['subject'],
  warnings: string[]
): BuildingFeature[] {
  if (!subject || subject.mode !== 'building') return buildings
  // A relation outline can itself carry building:part (Toronto City Hall does);
  // keep any feature that has a parent building tag as a focus candidate.
  const candidates = buildings.filter((building) => !building.tags['building:part'] || Boolean(building.tags.building))
  const pool = candidates.length ? candidates : buildings
  if (!pool.length) return buildings
  const selected = subject.buildingId ? buildings.find((building) => building.id === subject.buildingId) : undefined
  if (subject.buildingId && !selected) warnings.push('The selected building footprint was not found in the current map data; using the nearest footprint instead.')
  let focus: BuildingFeature | null = selected ?? null
  if (!focus) {
    let focusDistance = Infinity
    for (const building of pool) {
      const centroid = ringCentroid(building.rings[0])
      const distance = Math.hypot(centroid[0], centroid[1])
      if (distance < focusDistance) {
        focusDistance = distance
        focus = building
      }
    }
  }
  if (!focus) return buildings
  const containsPart = (part: BuildingFeature) => {
    if (part.id === focus!.id || !part.tags['building:part']) return false
    if (part.parentId && part.parentId === focus!.id) return true
    const outer = focus!.rings[0]
    if (!outer || outer.length < 3) return false
    return pointInRing(ringCentroid(part.rings[0]), outer)
  }
  if (subject.scope === 'building') {
    return [focus, ...buildings.filter(containsPart)]
  }
  if (subject.scope === 'block') return buildings
  const bounds = ringBounds(focus.rings[0])
  const focusRadius = Math.max(4, Math.hypot(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY) / 2)
  const limit = focusRadius + Math.max(0, subject.marginM)
  const filtered = buildings.filter((building) => {
    const centroid = ringCentroid(building.rings[0])
    return Math.hypot(centroid[0], centroid[1]) <= limit
  })
  if (!filtered.length) return [focus]
  return filtered
}

export function generateModel(input: GenerateInput, report: ProgressReporter = () => {}): GenerateResult {
  const started = performance.now()
  const { area, settings, palette } = input
  const scale = settings.scaleMmPerM
  const warnings: string[] = []
  report('Reading map data', 4, 'Sorting buildings, roads and waterways')

  const areaMeters = areaRingMeters(area)
  const areaRing = areaMeters.map(([x, y]) => [x * scale, y * scale] as Pt)
  if (ringArea(areaRing) < 0) areaRing.reverse()
  const areaBounds = ringBounds(areaRing)

  const parsed = parseOsm(input.elements, area, scale)
  const subjectBuildings = selectSubjectBuildings(parsed.buildings, settings.subject, warnings)
  parsed.buildings = subjectBuildings
  const massingBuildings = input.lidar ? 0 : applyMassingHeights(parsed.buildings, input.massing ?? [], area, scale)
  const lidarBuildings = input.lidar ? applyLidarHeights(parsed.buildings, input.lidar, area, scale) : 0
  if (input.massing?.length && massingBuildings === 0) warnings.push('Building height data was downloaded, but no footprints matched. OSM heights are being used.')
  if (input.lidar && lidarBuildings === 0) warnings.push('HRDEM LiDAR was read, but no roof samples matched the building footprints. OSM heights are being used.')
  report('Sampling elevation', 12, parsed.buildings.length ? `${parsed.buildings.length.toLocaleString()} building footprints` : 'No building footprints yet')
  const heightField = new HeightField(settings.terrain.enabled ? input.terrain : null, area, scale, settings.terrain.smoothing)
  if (settings.terrain.enabled && !heightField.available) warnings.push('Elevation data was unavailable, so the ground is flat.')

  const terrainPoints: Pt[] = []
  const terrainHeightsRaw: number[] = []
  const baseThickness = settings.base.thicknessMm
  const relief = { min: 0, max: 0 }
  let terrainZ = (x: number, y: number) => baseThickness
  let maxTerrainZ = baseThickness
  let terrainMesh = new MeshBuilder()

  if (settings.terrain.enabled && heightField.available) {
    report('Draping terrain', 20, `${settings.terrain.resolution} samples across`)
    const resolution = Math.round(clamp(settings.terrain.resolution, 64, 400))
    const span = Math.max(areaBounds.maxX - areaBounds.minX, areaBounds.maxY - areaBounds.minY)
    const step = span / resolution
    const boundary = areaRing
    const seen = new Set<string>()
    const addPoint = (p: Pt) => {
      const key = `${p[0].toFixed(3)}:${p[1].toFixed(3)}`
      if (seen.has(key)) return
      seen.add(key)
      terrainPoints.push(p)
    }
    for (const point of boundary) addPoint(point)
    for (let y = areaBounds.minY + step * 0.5; y < areaBounds.maxY; y += step) {
      for (let x = areaBounds.minX + step * 0.5; x < areaBounds.maxX; x += step) {
        const p: Pt = [x, y]
        if (pointInRing(p, boundary)) addPoint(p)
      }
    }
    let minElevation = Infinity
    let maxElevation = -Infinity
    for (const point of terrainPoints) {
      const elevation = heightField.atMm(point[0], point[1])
      terrainHeightsRaw.push(elevation)
      if (elevation < minElevation) minElevation = elevation
      if (elevation > maxElevation) maxElevation = elevation
    }
    relief.min = minElevation
    relief.max = maxElevation
    const heights = terrainHeightsRaw.map(
      (value) => baseThickness + (value - relief.min) * scale * settings.terrain.exaggeration
    )
    for (const height of heights) if (height > maxTerrainZ) maxTerrainZ = height
    terrainZ = (x, y) => {
      const raw = heightField.atMm(x, y)
      return baseThickness + (raw - relief.min) * scale * settings.terrain.exaggeration
    }

    const coords = new Float64Array(terrainPoints.length * 2)
    for (let i = 0; i < terrainPoints.length; i += 1) {
      coords[i * 2] = terrainPoints[i][0]
      coords[i * 2 + 1] = terrainPoints[i][1]
    }
    const delaunay = new Delaunator(coords)
    const triangles: number[] = []
    for (let i = 0; i < delaunay.triangles.length; i += 3) {
      const a = delaunay.triangles[i]
      const b = delaunay.triangles[i + 1]
      const c = delaunay.triangles[i + 2]
      const cx = (terrainPoints[a][0] + terrainPoints[b][0] + terrainPoints[c][0]) / 3
      const cy = (terrainPoints[a][1] + terrainPoints[b][1] + terrainPoints[c][1]) / 3
      if (pointInRing([cx, cy], areaRing)) triangles.push(a, b, c)
    }
    report('Building the base', 26, `${(triangles.length / 3).toLocaleString()} terrain triangles`)
    // The raw span above is intentionally kept as the true relief; the print
    // height applies the selected exaggeration and stays anchored to the bed.
    addTerrainSolid(terrainMesh, terrainPoints, heights, triangles, areaRing, areaRing.map((p) => terrainZ(p[0], p[1])), 0)
  } else {
    addExtrudedRings(terrainMesh, [areaRing], () => baseThickness, () => 0)
    relief.min = 0
    relief.max = 0
  }

  if (settings.base.rim) {
    const inner = offsetConvexRing(areaRing, settings.base.rimWidthMm)
    if (inner.length >= 3) {
      addRim(terrainMesh, areaRing, inner, maxTerrainZ + settings.base.rimHeightMm, 0)
    }
  }

  const buildings = new MeshBuilder()
  report('Raising buildings', 38)
  let buildingCount = 0
  let buildingPartCount = 0
  let massingBuildingCount = 0
  let lidarBuildingCount = 0
  let roofPlaneCount = 0
  let measuredRoofCount = 0
  const measuredBaseIds = new Set((input.measuredRoofs ?? []).map((roof) => roof.id.split('~')[0]))
  for (const feature of parsed.buildings) {
    if (measuredBaseIds.has(feature.id)) continue
    if (!settings.buildings.enabled) break
    const clipped = clipPolygonsToArea([feature.rings], areaRing)
    const simplifyMode = typeof process !== 'undefined' ? (process.env.CITYPRINT_RING_SIMPLIFY ?? 'full') : 'full'
    const minSegmentM = simplifyMode === 'none' ? 0 : Math.max(0.2, 0.25 / Math.max(0.02, scale))
    const collinear = simplifyMode !== 'dedupe'
    for (const ringsRaw of clipped) {
      const rings = ringsRaw
        .map((ring) => (minSegmentM > 0 ? simplifyRingForPrint(ring, minSegmentM, collinear) : ring.map(([x, y]) => [x, y] as Pt)))
        .filter((ring) => ring.length >= 3)
      if (process.env.CITYPRINT_DEBUG_RINGS && feature.id === 'way/1011072456') {
        console.log('[ring-points]', JSON.stringify(ringsRaw[0].slice(0, 6)))
      }
      if (process.env.CITYPRINT_DEBUG_RINGS && (!rings.length || totalPolygonArea(rings) < 0.03)) {
        console.log('[ring-drop]', feature.id, 'in', ringsRaw.map((r) => r.length).join(','), 'out', rings.map((r) => r.length).join(','), 'area', totalPolygonArea(rings).toFixed(3))
      }
      if (!rings.length || totalPolygonArea(rings) < 0.03) continue
      const [cx, cy] = ringCentroid(rings[0])
      const ground = terrainZ(cx, cy)
      // OSM `height` is the total height above ground and `min_height` is where an elevated part
      // starts, so a building:part of height 37 / min_height 29 is 8 m tall sitting at 29 m.
      // The old code added them and produced a 66 m tower from the ground.
      const partBaseM = Math.max(0, feature.minHeightM)
      const partHeightM = Math.max(0.6, feature.heightM - partBaseM)
      const partBase = partBaseM * scale * settings.buildings.heightScale
      const heightPrint = Math.max(settings.buildings.minHeightMm, partHeightM * scale * settings.buildings.heightScale)
      const top = ground + partBase + heightPrint
      const bottom = partBaseM > 0.5 ? ground + partBase : ground - 0.45
      const roofShape = feature.roofShape
      const lidarStyle = input.lidar && settings.buildings.roofs ? feature.lidarRoofStyle : undefined
      const lidarPitched = Boolean(lidarStyle && lidarStyle !== 'flat')
      const roofWanted =
        !input.lidar &&
        settings.buildings.roofs &&
        roofShape !== 'flat' &&
        roofShape !== 'skillion' &&
        (roofShape === 'gabled' ||
          roofShape === 'hipped' ||
          roofShape === 'half-hipped' ||
          roofShape === 'pyramidal' ||
          (feature.kind === 'house' && (!roofShape || roofShape === 'gabled')))
      const corners = rings.length === 1 ? ensureWinding(rings[0], false) : null
      const footprintBounds = ringBounds(rings[0])
      const footprintMin = Math.min(
        footprintBounds.maxX - footprintBounds.minX,
        footprintBounds.maxY - footprintBounds.minY
      )
      const hasRoof =
        Boolean(corners) && (lidarPitched || (roofWanted && footprintMin > 0.45 && totalPolygonArea(rings) > 0.12))
      const solidRoof =
        Boolean(corners) &&
        lidarPitched &&
        (lidarStyle === 'gable' || lidarStyle === 'shed') &&
        (corners ? isNearRectangle(corners) : false) &&
        footprintMin > 0.45
      const buildingStart = buildings.positions.length / 9
      if (!addExtrudedRings(buildings, rings, () => top, () => bottom, { topCap: !hasRoof || solidRoof })) continue
      if (feature.tags['building:part']) buildingPartCount += 1
      else buildingCount += 1
      if (feature.massingMatched) massingBuildingCount += 1
      if (feature.lidarMatched) lidarBuildingCount += 1
      if (hasRoof && corners) {
        if (lidarPitched) {
          const rise = clamp((feature.lidarRoofRiseM ?? 2) * scale * settings.buildings.heightScale, 0.25, 20)
          let built = false
          if (solidRoof && lidarStyle === 'gable') {
            addRoofBottom(buildings, corners, top)
            built = addRidgedRoof(buildings, corners, top, rise, roofRidgeHalf(corners, true))
          } else if (solidRoof && lidarStyle === 'shed' && feature.lidarRoofDirection) {
            built = addShedRoofSolid(buildings, corners, top, rise, feature.lidarRoofDirection)
          } else {
            // The integrated apex shares the eave ring with the walls and is
            // robust on clipped/irregular footprints.
            addPyramidRoof(buildings, corners, top, rise)
            built = true
          }
          if (built && solidRoof && hasOpenBoundary(buildings, buildingStart)) {
            buildings.positions.length = buildingStart * 9
            addExtrudedRings(buildings, rings, () => top, () => bottom, { topCap: false })
            addPyramidRoof(buildings, corners, top, rise)
            built = true
          }
          if (built) roofPlaneCount += 1
        } else {
          const riseM = feature.roofHeightM ?? Math.min(3, Math.max(1.2, feature.heightM * 0.28))
          const rise = clamp(riseM * scale * settings.buildings.heightScale, 0.3, 1.5)
          // The apex roof is closed for any convex footprint and shares the
          // eave ring with the walls, so it prints as a watertight part.
          addPyramidRoof(buildings, corners, top, rise)
        }
      }
    }
  }
  if (input.measuredRoofs?.length) {
    const measuredBase = new Set<string>()
    for (const roof of input.measuredRoofs) {
      const [ax, ay] = roof.anchor
      const groundApp = terrainZ(ax, ay)
      let groundM = Number.isFinite(roof.ground) ? roof.ground : Infinity
      if (!Number.isFinite(groundM)) {
        for (const vertex of roof.vertices) groundM = Math.min(groundM, vertex[2])
      }
      if (!Number.isFinite(groundM)) groundM = 0
      const converted = roof.vertices.map((vertex) => [
        vertex[0] * scale,
        groundApp + (vertex[2] - groundM) * scale * settings.buildings.heightScale,
        -vertex[1] * scale
      ] as [number, number, number])
      for (const triangle of roof.triangles) {
        const a = converted[triangle[0]], b = converted[triangle[1]], c = converted[triangle[2]]
        if (!a || !b || !c) continue
        buildings.addTriangle(a, b, c)
      }
      measuredBase.add(roof.id.split('~')[0])
      measuredRoofCount += 1
      roofPlaneCount += roof.roofPlanes
    }
    buildingCount += measuredBase.size
  }
  if (!buildingCount) warnings.push('No building footprints were found in this area.')

  const roads = new MeshBuilder()
  const rails = new MeshBuilder()
  report('Drawing streets', 54)
  let roadCount = 0
  let railCount = 0
  if (settings.roads.enabled) {
    for (const feature of parsed.roads) {
      const isPath = ['footway', 'path', 'cycleway', 'steps', 'bridleway'].includes(feature.kind)
      if (isPath && !settings.roads.includePaths) continue
      const runs = clipLineRuns(feature.line, areaRing)
      const width = roadWidthMm(feature.kind, settings, scale)
      const step = Math.max(0.4, 7 * scale)
      for (const run of runs) {
        const line = resamplePolyline(run, step)
        if (polylineLength(line) < Math.max(0.25, width * 0.8)) continue
        addRibbon(roads, line, {
          widthMm: width,
          heightMm: settings.roads.heightMm,
          embedMm: 0.16,
          terrainZ: (x, y) => terrainZ(x, y)
        })
        roadCount += 1
      }
    }
  }
  if (settings.rail.enabled) {
    for (const feature of parsed.rail) {
      const runs = clipLineRuns(feature.line, areaRing)
      const step = Math.max(0.45, 7 * scale)
      for (const run of runs) {
        const line = resamplePolyline(run, step)
        if (polylineLength(line) < 0.35) continue
        addRibbon(rails, line, {
          widthMm: clamp(0.75, 0.65, 1.2),
          heightMm: 0.3,
          embedMm: 0.15,
          terrainZ: (x, y) => terrainZ(x, y)
        })
        railCount += 1
      }
    }
  }

  const parks = new MeshBuilder()
  report('Laying parks and land cover', 68)
  let parkCount = 0
  if (settings.parks.enabled) {
    const priority: Record<string, number> = {
      paved: 1,
      sport: 2,
      campus: 3,
      park: 4,
      forest: 5,
      farm: 6,
      scrub: 7,
      wetland: 8,
      sand: 9,
      rock: 10,
      snow: 11,
      rough: 12,
      cemetery: 13
    }
    const features = parsed.landPolygons
      .filter((feature) => settings.parks.includeFarmland || feature.kind !== 'farm')
      .sort((a, b) => (priority[a.kind] ?? 5) - (priority[b.kind] ?? 5))
    for (const feature of features) {
      const clipped = clipPolygonsToArea(feature.polygons, areaRing)
      const offset = 0.2 + (priority[feature.kind] ?? 5) * 0.006
      for (const rings of clipped) {
        if (!rings.length || totalPolygonArea(rings) < 0.02) continue
        const ok = addExtrudedRings(
          parks,
          rings,
          (p) => terrainZ(p[0], p[1]) + offset,
          (p) => terrainZ(p[0], p[1]) + offset - 0.42
        )
        if (ok) parkCount += 1
      }
    }
  }

  const water = new MeshBuilder()
  report('Pouring water', 80)
  let waterCount = 0
  if (settings.water.enabled) {
    for (const feature of parsed.waterPolygons) {
      const clipped = clipPolygonsToArea(feature.polygons, areaRing)
      for (const rings of clipped) {
        if (!rings.length || totalPolygonArea(rings) < 0.02) continue
        const samples: number[] = []
        for (const ring of rings) {
          for (const p of ring) samples.push(heightField.atMm(p[0], p[1]))
        }
        samples.sort((a, b) => a - b)
        const high = samples[Math.floor(samples.length * 0.9)] ?? 0
        const surfaceM = Math.max(0, high - 0.2)
        const top = Math.max(settings.base.thicknessMm + 0.1, baseThickness + (surfaceM - relief.min) * scale * settings.terrain.exaggeration)
        const ok = addExtrudedRings(
          water,
          rings,
          () => top,
          () => 0
        )
        if (ok) waterCount += 1
      }
    }
    if (settings.water.includeStreams) {
      for (const feature of parsed.waterLines) {
        const runs = clipLineRuns(feature.line, areaRing)
        const width = clamp(
          (feature.kind === 'river' ? 7 : feature.kind === 'canal' ? 4.5 : feature.kind === 'stream' ? 2.2 : 1.4) * scale,
          0.35,
          2.2
        )
        for (const run of runs) {
          const line = resamplePolyline(run, Math.max(0.45, 7 * scale))
          if (polylineLength(line) < 0.3) continue
          addRibbon(water, line, {
            widthMm: width,
            heightMm: 0.16,
            embedMm: 0.2,
            terrainZ: (x, y) => terrainZ(x, y)
          })
          waterCount += 1
        }
      }
    }
  }

  const trees = new MeshBuilder()
  report('Planting trees', 90)
  let treeCount = 0
  if (settings.trees.enabled && parsed.trees.length) {
    const inside = parsed.trees.filter((tree) => pointInRing(tree.point, areaRing))
    const maxTrees = Math.round(clamp(settings.trees.maxTrees, 0, 40_000))
    const ranked = inside
      .map((tree) => ({ tree, key: Math.abs(Math.sin(Number(tree.id.split('/').pop()) * 12.9898)) }))
      .sort((a, b) => a.key - b.key)
      .slice(0, maxTrees)
    for (const { tree } of ranked) {
      const z = terrainZ(tree.point[0], tree.point[1])
      const heightM = tree.heightM ?? 9.5
      makeTree(trees, tree, heightM * scale * 1.12, z)
      treeCount += 1
    }
    if (inside.length > maxTrees) warnings.push(`Tree count capped at ${maxTrees.toLocaleString()} for a manageable file size.`)
  }

  const layers: LayerMeshData[] = []
  const addLayer = (key: LayerKey, mesh: MeshBuilder) => {
    if (!mesh.triangleCount) return
    layers.push({
      key,
      name: LAYER_NAMES[key],
      color: palette.colors[key],
      positions: mesh.finish(),
      triangleCount: mesh.triangleCount
    })
  }
  addLayer('base', terrainMesh)
  addLayer('buildings', buildings)
  addLayer('roads', roads)
  addLayer('parks', parks)
  addLayer('water', water)
  addLayer('rail', rails)
  addLayer('trees', trees)

  const bounds: ModelBounds = { minX: Infinity, minY: Infinity, minZ: Infinity, maxX: -Infinity, maxY: -Infinity, maxZ: -Infinity }
  let triangles = 0
  for (const layer of layers) {
    triangles += layer.triangleCount
    const p = layer.positions
    for (let i = 0; i < p.length; i += 3) {
      if (p[i] < bounds.minX) bounds.minX = p[i]
      if (p[i] > bounds.maxX) bounds.maxX = p[i]
      if (p[i + 1] < bounds.minY) bounds.minY = p[i + 1]
      if (p[i + 1] > bounds.maxY) bounds.maxY = p[i + 1]
      if (p[i + 2] < bounds.minZ) bounds.minZ = p[i + 2]
      if (p[i + 2] > bounds.maxZ) bounds.maxZ = p[i + 2]
    }
  }
  if (!Number.isFinite(bounds.minX)) bounds.minX = bounds.maxX = bounds.minY = bounds.maxY = bounds.minZ = bounds.maxZ = 0

  const printWidth = bounds.maxX - bounds.minX
  const printDepth = bounds.maxY - bounds.minY
  const printHeight = bounds.maxZ - bounds.minZ
  const colors = new Set(layers.map((layer) => layer.color.toLowerCase())).size
  const areaM2 = Math.abs(ringArea(areaMeters))
  if (printWidth > 400 || printDepth > 400) warnings.push('This model is large for a desktop printer. Use a smaller area or lower scale, or print it in sections.')
  if (colors > 4) warnings.push(`${colors} filaments are used. A four-slot AMS can print this with pauses, but five or more colors need manual changes.`)
  if (settings.trees.enabled && parsed.trees.length === 0) warnings.push('The map has no individually mapped trees in this area.')

  const stats: ModelStats = {
    triangles,
    buildings: buildingCount,
    buildingParts: buildingPartCount,
    roads: roadCount,
    trees: treeCount,
    waterBodies: waterCount,
    parks: parkCount,
    railLines: railCount,
    areaM2,
    printWidthMm: printWidth,
    printDepthMm: printDepth,
    printHeightMm: printHeight,
    terrainReliefM: relief.max - relief.min,
    colors,
    generationMs: performance.now() - started,
    massingBuildings: massingBuildingCount,
    lidarBuildings: lidarBuildingCount,
    roofPlanes: roofPlaneCount,
    measuredRoofs: measuredRoofCount
  }

  report('Sharpening the last corners', 97)
  return {
    layers,
    stats,
    bounds,
    warnings,
    title: input.title,
    attribution: `Map data © OpenStreetMap contributors (ODbL). Terrain: ${input.lidar ? 'NRCan HRDEM (OGL-Canada)' : 'Mapzen Terrarium / AWS Open Data'}.${input.measuredRoofs?.length ? ' Measured roofs: Roofer/3DBAG (GPL, run separately).' : ''}${input.lidar ? ' Ground and building heights: Natural Resources Canada HRDEM (OGL-Canada).' : input.massing?.length ? ' ' + (input.massingAttribution ?? 'Building heights: City of Toronto 3D Massing (OGL-Toronto).') : ''}`,
    heightSource: input.lidar ? 'lidar' : input.massing?.length ? (input.massingSource ?? 'toronto-3d-massing') : 'osm'
  }
}
