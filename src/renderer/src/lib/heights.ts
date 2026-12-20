import type { Bounds, HeightSource } from '@shared/types'

export type HeightProvider = 'osm' | 'toronto' | 'microsoft' | 'lidar'

export const TORONTO_HEIGHT_BOUNDS = { west: -79.64, south: 43.58, east: -79.12, north: 43.86 }
export const GTA_HEIGHT_BOUNDS = { west: -80.1, south: 43.3, east: -78.85, north: 44.1 }

function intersects(bounds: Bounds, region: { west: number; south: number; east: number; north: number }): boolean {
  return (
    bounds.west < region.east &&
    bounds.east > region.west &&
    bounds.south < region.north &&
    bounds.north > region.south
  )
}

export function heightProviderFor(
  source: HeightSource | undefined,
  bounds: Bounds,
  preferRoofDetail = false
): HeightProvider {
  if (source === 'osm') return 'osm'
  if (source === 'toronto') return 'toronto'
  if (source === 'microsoft') return 'microsoft'
  if (source === 'lidar') return 'lidar'
  // Building subjects need roof shape, which Toronto massing doesn't carry.
  // Prefer measured HRDEM roofs for hero buildings; keep massing for area views.
  if (preferRoofDetail && intersects(bounds, GTA_HEIGHT_BOUNDS)) return 'lidar'
  // Microsoft's height coverage and per-tile size vary too much to download
  // silently for every non-Toronto area. It stays an explicit choice.
  if (intersects(bounds, TORONTO_HEIGHT_BOUNDS)) return 'toronto'
  if (intersects(bounds, GTA_HEIGHT_BOUNDS)) return 'lidar'
  return 'osm'
}

export function massingSourceLabel(source: string | undefined): string | undefined {
  if (source === 'toronto-3d-massing') return 'Toronto 3D Massing 2025'
  if (source === 'microsoft-buildings') return 'Microsoft building heights'
  return undefined
}
