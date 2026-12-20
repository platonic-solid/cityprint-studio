import type { Bounds, OsmElement, OsmFetchResult } from '../../shared/types'
import { request } from './http'
import { keyFor, readCacheJson, writeCacheJson } from './runtime'
import { bboxAreaSqDegrees, fetchOsmApiResult } from './osmApi'

const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter'
]

const CACHE_MS = 24 * 3600 * 1000

interface OverpassPayload {
  elements?: OsmElement[]
  osm3s?: { copyright?: string; timestamp_osm_base?: string }
  remark?: string
}

function bboxString(bounds: Bounds): string {
  return [bounds.south, bounds.west, bounds.north, bounds.east]
    .map((value) => Number(value.toFixed(6)))
    .join(',')
}

export function buildOverpassQuery(bounds: Bounds): string {
  const bbox = bboxString(bounds)
  return `[out:json][timeout:120];
(
  way["building"](${bbox});
  way["building:part"](${bbox});
  way["highway"](${bbox});
  way["railway"~"^(rail|light_rail|subway|tram)$"](${bbox});
  way["waterway"~"^(river|stream|canal|ditch|drain)$"](${bbox});
  way["natural"="water"](${bbox});
  relation["natural"="water"](${bbox});
  way["waterway"="riverbank"](${bbox});
  way["landuse"~"^(reservoir|basin)$"](${bbox});
  way["natural"~"^(wood|scrub|grassland|sand|beach|rock|bare_rock|scree|glacier|snow|wetland|shingle)$"](${bbox});
  way["landuse"~"^(forest|meadow|grass|farmland|orchard|vineyard|cemetery|recreation_ground|village_green|greenfield|brownfield|railway|quarry|landfill|plant_nursery|flowerbed)$"](${bbox});
  way["leisure"~"^(park|garden|playground|pitch|golf_course|nature_reserve|common|dog_park|track|stadium)$"](${bbox});
  relation["leisure"~"^(park|garden|nature_reserve|golf_course)$"](${bbox});
  way["amenity"~"^(grave_yard|school|university|hospital|parking|fountain)$"](${bbox});
  way["man_made"="pier"](${bbox});
  way["aeroway"~"^(runway|taxiway|apron)$"](${bbox});
  node["natural"="tree"](${bbox});
);
out tags geom;`
}

export async function fetchOsm(bounds: Bounds, options: { refresh?: boolean } = {}): Promise<OsmFetchResult> {
  const query = buildOverpassQuery(bounds)
  const cacheKey = `osm/${keyFor({ bbox: bboxString(bounds), queryVersion: 5 })}`

  if (!options.refresh) {
    const cached = await readCacheJson<OsmFetchResult>(cacheKey, CACHE_MS)
    if (cached) return { ...cached.value, cached: true }
  }

  const errors: string[] = []

  // Prefer the main OSM API for small-to-medium selections. It returns a
  // complete map slice and does not sit behind the public Overpass queue.
  if (bboxAreaSqDegrees(bounds) <= 0.2) {
    try {
      const result = await fetchOsmApiResult(bounds)
      await writeCacheJson(cacheKey, result)
      return result
    } catch (error) {
      errors.push(`openstreetmap.org: ${error instanceof Error ? error.message : 'failed'}`)
    }
  }

  for (const endpoint of ENDPOINTS) {
    try {
      const response = await request(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          Accept: 'application/json'
        },
        body: `data=${encodeURIComponent(query)}`,
        timeoutMs: 190_000,
        retries: 0
      })
      const text = await response.text()
      let payload: OverpassPayload
      try {
        payload = JSON.parse(text) as OverpassPayload
      } catch {
        throw new Error('The map server returned an unreadable response.')
      }
      if (!Array.isArray(payload.elements)) {
        throw new Error(payload.remark || 'The map server returned no map data.')
      }
      if (payload.elements.length === 0) {
        throw new Error('No map data was found for this area.')
      }
      const result: OsmFetchResult = {
        elements: payload.elements,
        source: new URL(endpoint).hostname,
        fetchedAt: payload.osm3s?.timestamp_osm_base ?? new Date().toISOString(),
        cached: false,
        copyright: payload.osm3s?.copyright ?? '© OpenStreetMap contributors, ODbL'
      }
      await writeCacheJson(cacheKey, result)
      return result
    } catch (error) {
      errors.push(`${new URL(endpoint).hostname}: ${error instanceof Error ? error.message : 'failed'}`)
    }
  }

  throw new Error(
    `OpenStreetMap data could not be downloaded. This is usually temporary.\n${errors.join('\n')}`
  )
}
