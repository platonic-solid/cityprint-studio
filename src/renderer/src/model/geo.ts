import type { AreaSelection } from '../../../shared/types'

export type Pt = [number, number]

export interface Frame {
  lat0: number
  lon0: number
  mPerDegLat: number
  mPerDegLon: number
}

export interface LonLat {
  lon: number
  lat: number
}

const DEG = Math.PI / 180

export function makeFrame(lat: number, lon: number): Frame {
  const mPerDegLat = 111132.92 - 559.82 * Math.cos(2 * lat * DEG) + 1.175 * Math.cos(4 * lat * DEG)
  const mPerDegLon = 111412.84 * Math.cos(lat * DEG) - 93.5 * Math.cos(3 * lat * DEG)
  return { lat0: lat, lon0: lon, mPerDegLat: Math.abs(mPerDegLat), mPerDegLon: Math.abs(mPerDegLon) }
}

export function projectLonLat(lon: number, lat: number, frame: Frame): Pt {
  return [(lon - frame.lon0) * frame.mPerDegLon, (lat - frame.lat0) * frame.mPerDegLat]
}

export function unprojectPt(p: Pt, frame: Frame): LonLat {
  return { lon: frame.lon0 + p[0] / frame.mPerDegLon, lat: frame.lat0 + p[1] / frame.mPerDegLat }
}

/** Positive degrees turn the box clockwise on the map (north towards east). */
export function rotateClockwise(p: Pt, degrees: number): Pt {
  const rad = degrees * DEG
  const c = Math.cos(rad)
  const s = Math.sin(rad)
  return [p[0] * c + p[1] * s, -p[0] * s + p[1] * c]
}

export function rotateRing(ring: Pt[], degrees: number): Pt[] {
  if (Math.abs(degrees % 360) < 1e-9) return ring.map((p) => [p[0], p[1]])
  return ring.map((p) => rotateClockwise(p, degrees))
}

function arcPoints(cx: number, cy: number, r: number, fromDeg: number, toDeg: number, steps: number): Pt[] {
  const out: Pt[] = []
  for (let i = 0; i <= steps; i += 1) {
    const a = (fromDeg + ((toDeg - fromDeg) * i) / steps) * DEG
    out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r])
  }
  return out
}

/** The selected area in local metres, x east and y north, centred on 0,0. */
export function areaRingMeters(area: AreaSelection): Pt[] {
  const w = Math.max(20, area.widthM)
  const d = Math.max(20, area.depthM)
  let ring: Pt[]
  if (area.shape === 'circle') {
    const n = 160
    ring = []
    for (let i = 0; i < n; i += 1) {
      const a = (i / n) * Math.PI * 2
      ring.push([Math.cos(a) * (w / 2), Math.sin(a) * (d / 2)])
    }
  } else if (area.shape === 'hexagon') {
    ring = []
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2
      ring.push([Math.cos(a) * (w / 2), Math.sin(a) * (d / 2)])
    }
  } else if (area.shape === 'rounded') {
    const r = Math.max(0.01, (Math.min(w, d) / 2) * Math.min(1, Math.max(0.02, area.cornerRadiusPct / 100)))
    const steps = 7
    ring = []
    ring.push([-w / 2 + r, -d / 2])
    ring.push([w / 2 - r, -d / 2])
    ring.push(...arcPoints(w / 2 - r, -d / 2 + r, r, -90, 0, steps))
    ring.push([w / 2, d / 2 - r])
    ring.push(...arcPoints(w / 2 - r, d / 2 - r, r, 0, 90, steps))
    ring.push([-w / 2 + r, d / 2])
    ring.push(...arcPoints(-w / 2 + r, d / 2 - r, r, 90, 180, steps))
    ring.push([-w / 2, -d / 2 + r])
    ring.push(...arcPoints(-w / 2 + r, -d / 2 + r, r, 180, 270, steps))
  } else {
    ring = [
      [-w / 2, -d / 2],
      [w / 2, -d / 2],
      [w / 2, d / 2],
      [-w / 2, d / 2]
    ]
  }
  ring = cleanRing(ring)
  return rotateRing(ring, area.rotationDeg)
}

export function areaRingLonLat(area: AreaSelection): LonLat[] {
  const frame = makeFrame(area.lat, area.lon)
  return areaRingMeters(area).map((p) => unprojectPt(p, frame))
}

export function areaBounds(area: AreaSelection): { west: number; south: number; east: number; north: number } {
  const ring = areaRingLonLat(area)
  const lons = ring.map((p) => p.lon)
  const lats = ring.map((p) => p.lat)
  return {
    west: Math.min(...lons),
    south: Math.min(...lats),
    east: Math.max(...lons),
    north: Math.max(...lats)
  }
}

export function expandBounds(
  bounds: { west: number; south: number; east: number; north: number },
  marginM: number,
  lat: number
): { west: number; south: number; east: number; north: number } {
  const dLat = marginM / 111320
  const dLon = marginM / (111320 * Math.max(0.05, Math.cos(lat * DEG)))
  return {
    west: bounds.west - dLon,
    south: bounds.south - dLat,
    east: bounds.east + dLon,
    north: bounds.north + dLat
  }
}

export function cleanRing(points: Pt[], tolerance = 1e-4): Pt[] {
  const out: Pt[] = []
  for (const point of points) {
    if (!Number.isFinite(point[0]) || !Number.isFinite(point[1])) continue
    const last = out[out.length - 1]
    if (!last || Math.hypot(point[0] - last[0], point[1] - last[1]) > tolerance) out.push([point[0], point[1]])
  }
  if (out.length > 1) {
    const first = out[0]
    const last = out[out.length - 1]
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) <= tolerance) out.pop()
  }
  return out
}

export function ringBounds(ring: Pt[]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const [x, y] of ring) {
    if (x < minX) minX = x
    if (y < minY) minY = y
    if (x > maxX) maxX = x
    if (y > maxY) maxY = y
  }
  return { minX, minY, maxX, maxY }
}

export function ringArea(ring: Pt[]): number {
  let sum = 0
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i]
    const b = ring[(i + 1) % ring.length]
    sum += a[0] * b[1] - b[0] * a[1]
  }
  return sum / 2
}

export function ensureWinding(ring: Pt[], clockwise: boolean): Pt[] {
  const area = ringArea(ring)
  if (clockwise && area > 0) return [...ring].reverse()
  if (!clockwise && area < 0) return [...ring].reverse()
  return ring
}

export function ringCentroid(ring: Pt[]): Pt {
  const area = ringArea(ring)
  if (Math.abs(area) < 1e-9) {
    const sum = ring.reduce((acc, p) => [acc[0] + p[0], acc[1] + p[1]] as Pt, [0, 0] as Pt)
    return [sum[0] / ring.length, sum[1] / ring.length]
  }
  let cx = 0
  let cy = 0
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i]
    const b = ring[(i + 1) % ring.length]
    const cross = a[0] * b[1] - b[0] * a[1]
    cx += (a[0] + b[0]) * cross
    cy += (a[1] + b[1]) * cross
  }
  return [cx / (6 * area), cy / (6 * area)]
}

export function pointInRing(point: Pt, ring: Pt[]): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const xi = ring[i][0]
    const yi = ring[i][1]
    const xj = ring[j][0]
    const yj = ring[j][1]
    const intersects = yi > point[1] !== yj > point[1] && point[0] < ((xj - xi) * (point[1] - yi)) / (yj - yi) + xi
    if (intersects) inside = !inside
  }
  return inside
}

export function pointInPolygon(point: Pt, rings: Pt[][]): boolean {
  if (!rings.length || !pointInRing(point, rings[0])) return false
  for (let i = 1; i < rings.length; i += 1) if (pointInRing(point, rings[i])) return false
  return true
}

export function distanceToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const lengthSq = dx * dx + dy * dy
  if (lengthSq < 1e-12) return Math.hypot(p[0] - a[0], p[1] - a[1])
  let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lengthSq
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dy * t))
}

/** Inward offset of a convex CCW ring, by metres. */
export function offsetConvexRing(ring: Pt[], distance: number): Pt[] {
  if (ring.length < 3 || distance <= 0) return ring.map((p) => [p[0], p[1]])
  const ccw = ensureWinding(ring, false)
  const out: Pt[] = []
  const n = ccw.length
  for (let i = 0; i < n; i += 1) {
    const prev = ccw[(i - 1 + n) % n]
    const cur = ccw[i]
    const next = ccw[(i + 1) % n]
    const e1x = cur[0] - prev[0]
    const e1y = cur[1] - prev[1]
    const e2x = next[0] - cur[0]
    const e2y = next[1] - cur[1]
    const l1 = Math.hypot(e1x, e1y) || 1
    const l2 = Math.hypot(e2x, e2y) || 1
    const n1: Pt = [-e1y / l1, e1x / l1]
    const n2: Pt = [-e2y / l2, e2x / l2]
    const denom = Math.max(0.25, 1 + n1[0] * n2[0] + n1[1] * n2[1])
    out.push([cur[0] + (distance * (n1[0] + n2[0])) / denom, cur[1] + (distance * (n1[1] + n2[1])) / denom])
  }
  return distance > 0 && Math.abs(ringArea(out)) < 1e-6 ? [] : out
}

export function signedDistanceToConvex(p: Pt, a: Pt, b: Pt): number {
  const ex = b[0] - a[0]
  const ey = b[1] - a[1]
  return (ex * (p[1] - a[1]) - ey * (p[0] - a[0])) / (Math.hypot(ex, ey) || 1)
}

/** Liang–Barsky against a convex CCW ring. Returns null when the segment misses. */
export function clipSegmentToConvexRing(a: Pt, b: Pt, ring: Pt[]): [Pt, Pt] | null {
  let t0 = 0
  let t1 = 1
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  for (let i = 0; i < ring.length; i += 1) {
    const e0 = ring[i]
    const e1 = ring[(i + 1) % ring.length]
    const ex = e1[0] - e0[0]
    const ey = e1[1] - e0[1]
    const c = ex * (a[1] - e0[1]) - ey * (a[0] - e0[0])
    const denom = ex * dy - ey * dx
    if (Math.abs(denom) < 1e-10) {
      if (c < 0) return null
      continue
    }
    const t = -c / denom
    if (denom > 0) {
      if (t > t0) t0 = t
    } else if (t < t1) t1 = t
    if (t0 > t1) return null
  }
  return [
    [a[0] + dx * t0, a[1] + dy * t0],
    [a[0] + dx * t1, a[1] + dy * t1]
  ]
}

export function resamplePolyline(points: Pt[], maxStep: number): Pt[] {
  if (points.length < 2) return points
  const out: Pt[] = [points[0]]
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1]
    const b = points[i]
    const distance = Math.hypot(b[0] - a[0], b[1] - a[1])
    const steps = Math.max(1, Math.ceil(distance / maxStep))
    for (let s = 1; s <= steps; s += 1) {
      out.push([a[0] + ((b[0] - a[0]) * s) / steps, a[1] + ((b[1] - a[1]) * s) / steps])
    }
  }
  return out
}

export function polylineLength(points: Pt[]): number {
  let length = 0
  for (let i = 1; i < points.length; i += 1) length += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1])
  return length
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1)
  return t * t * (3 - 2 * t)
}

export function formatDistance(m: number): string {
  if (m >= 1000) return `${(m / 1000).toFixed(m >= 10_000 ? 0 : 2)} km`
  return `${Math.round(m)} m`
}
