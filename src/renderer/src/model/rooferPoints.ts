import type { AreaSelection, LidarGrid, ModelSettings, OsmElement, RooferFootprint, RooferRequest } from '@shared/types'
import { areaRingMeters, makeFrame, pointInRing, ringBounds, ringCentroid, unprojectPt } from './geo'
import { parseOsm } from './parseOsm'
import { selectSubjectBuildings } from './generate'

export interface RooferInput {
  request: RooferRequest
  anchors: Record<string, [number, number]>
  maxHeights: Record<string, number>
  buildings: number
  roofPoints: number
  groundPoints: number
}

const MAX_POINTS = 220_000
const MAX_FOOTPRINTS = 2_500

function sampleGrid(grid: LidarGrid, values: Float32Array, lon: number, lat: number): number | null {
  if (lon < grid.west || lon > grid.east || lat < grid.south || lat > grid.north) return null
  const fx = ((lon - grid.west) / Math.max(1e-12, grid.east - grid.west)) * (grid.cols - 1)
  const fy = ((lat - grid.south) / Math.max(1e-12, grid.north - grid.south)) * (grid.rows - 1)
  const x0 = Math.max(0, Math.min(grid.cols - 1, Math.floor(fx)))
  const y0 = Math.max(0, Math.min(grid.rows - 1, Math.floor(fy)))
  const x1 = Math.min(grid.cols - 1, x0 + 1)
  const y1 = Math.min(grid.rows - 1, y0 + 1)
  const tx = fx - x0
  const ty = fy - y0
  const v00 = values[y0 * grid.cols + x0]
  const v10 = values[y0 * grid.cols + x1]
  const v01 = values[y1 * grid.cols + x0]
  const v11 = values[y1 * grid.cols + x1]
  const value = (v00 * (1 - tx) + v10 * tx) * (1 - ty) + (v01 * (1 - tx) + v11 * tx) * ty
  return Number.isFinite(value) ? value : null
}

/**
 * Build a local metric point cloud and footprints for Roofer. Coordinates are
 * east/north metres around the area centre; z is absolute elevation in metres.
 * Returns null when the request would be too large or has too little LiDAR.
 */
export function buildRooferRequest(
  area: AreaSelection,
  settings: ModelSettings,
  elements: OsmElement[],
  lidar: LidarGrid,
  scaleMmPerM: number,
  stepMeters = 0.3
): RooferInput | null {
  const parsed = parseOsm(elements, area, scaleMmPerM)
  const selected = selectSubjectBuildings(parsed.buildings, settings.subject, [])
  // Relations/parts are not a single rooflike footprint. Keep City Hall and
  // similar civic buildings on the simple grouped massing instead of sending
  // fragments to Roofer.
  if (settings.subject?.mode === 'building' && selected.some((building) => building.tags['building:part'] || building.parentId)) return null
  const areaRing = areaRingMeters(area).map(([x, y]) => [x * scaleMmPerM, y * scaleMmPerM] as [number, number])
  const frame = makeFrame(area.lat, area.lon)
  const footprints: RooferFootprint[] = []
  const anchors: Record<string, [number, number]> = {}
  const maxHeights: Record<string, number> = {}
  const roof: Array<[number, number, number]> = []
  const ground: Array<[number, number, number]> = []
  const stepMm = Math.max(0.25, stepMeters) * scaleMmPerM

  for (const building of selected) {
    const outer = building.rings[0]
    if (!outer || outer.length < 3) continue
    // Area-mode parts would duplicate roof area; Roofer gets the parent roofprint.
    if (settings.subject?.mode !== 'building' && building.tags['building:part']) continue
    const expectedHeight = Math.max(3, building.heightM + building.minHeightM)
    const maxRoofHeight = Math.max(4, expectedHeight * 1.35 + 1.5)
    const centroid = ringCentroid(outer)
    if (!pointInRing(centroid, areaRing)) continue
    for (let ringIndex = 0; ringIndex < building.rings.length; ringIndex += 1) {
      const ring = building.rings[ringIndex]
      if (ringIndex > 0 || !ring || ring.length < 3) continue
      const bb = ringBounds(ring)
      if (bb.maxX - bb.minX < 0.6 * scaleMmPerM || bb.maxY - bb.minY < 0.6 * scaleMmPerM) continue
      if (footprints.length >= MAX_FOOTPRINTS) return null
      const id = `${building.id}~${ringIndex}`
      const ringMeters = ring.map(([x, y]) => [x / scaleMmPerM, y / scaleMmPerM] as [number, number])
      const anchor = ringCentroid(ring)
      if (!Number.isFinite(anchor[0]) || !Number.isFinite(anchor[1])) continue
      anchors[id] = anchor
      maxHeights[id] = maxRoofHeight
      footprints.push({ id, ring: ringMeters })
      for (let x = bb.minX; x <= bb.maxX; x += stepMm) {
        for (let y = bb.minY; y <= bb.maxY; y += stepMm) {
          if (!pointInRing([x, y], ring)) continue
          const local = unprojectPt([x / scaleMmPerM, y / scaleMmPerM], frame)
          const dsm = sampleGrid(lidar, lidar.dsm, local.lon, local.lat)
          const dtm = sampleGrid(lidar, lidar.dtm, local.lon, local.lat)
          if (dsm === null || dtm === null) continue
          const height = dsm - dtm
          if (height < 1.5 || height > maxRoofHeight) continue
          roof.push([x / scaleMmPerM, y / scaleMmPerM, dsm])
          if (roof.length + ground.length > MAX_POINTS) return null
        }
      }
      // A narrow ground ring around each footprint gives Roofer a floor level.
      for (let x = bb.minX - 3 * scaleMmPerM; x <= bb.maxX + 3 * scaleMmPerM; x += stepMm) {
        for (const y of [bb.minY - 2.5 * scaleMmPerM, bb.maxY + 2.5 * scaleMmPerM]) {
          const local = unprojectPt([x / scaleMmPerM, y / scaleMmPerM], frame)
          const dtm = sampleGrid(lidar, lidar.dtm, local.lon, local.lat)
          if (dtm !== null) ground.push([x / scaleMmPerM, y / scaleMmPerM, dtm])
        }
      }
      for (let y = bb.minY - 2.5 * scaleMmPerM; y <= bb.maxY + 2.5 * scaleMmPerM; y += stepMm) {
        for (const x of [bb.minX - 2.5 * scaleMmPerM, bb.maxX + 2.5 * scaleMmPerM]) {
          const local = unprojectPt([x / scaleMmPerM, y / scaleMmPerM], frame)
          const dtm = sampleGrid(lidar, lidar.dtm, local.lon, local.lat)
          if (dtm !== null) ground.push([x / scaleMmPerM, y / scaleMmPerM, dtm])
        }
      }
      if (roof.length + ground.length > MAX_POINTS) return null
    }
  }
  if (!footprints.length || roof.length < 20 || ground.length < 10) return null
  return {
    request: { footprints, points: { roof, ground } },
    anchors,
    maxHeights,
    buildings: footprints.length,
    roofPoints: roof.length,
    groundPoints: ground.length
  }
}
