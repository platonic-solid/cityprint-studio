import type { PlaceResult } from '../../shared/types'
import { requestJson } from './http'
import { keyFor, readCacheJson, writeCacheJson } from './runtime'

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] }
  properties?: {
    osm_id?: number
    osm_type?: string
    osm_key?: string
    osm_value?: string
    name?: string
    street?: string
    housenumber?: string
    postcode?: string
    city?: string
    district?: string
    county?: string
    state?: string
    country?: string
    countrycode?: string
    type?: string
  }
}

interface PhotonResponse {
  features?: PhotonFeature[]
}

interface NominatimResult {
  place_id: number
  licence: string
  display_name: string
  lat: string
  lon: string
  category?: string
  type?: string
  address?: Record<string, string>
}

const SEARCH_CACHE_MS = 30 * 24 * 3600 * 1000
let lastNominatimAt = 0

function cleanJoin(parts: Array<string | undefined>, separator = ', '): string {
  const seen = new Set<string>()
  return parts
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part))
    .filter((part) => {
      const key = part.toLocaleLowerCase()
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .join(separator)
}

function photonToPlace(feature: PhotonFeature): PlaceResult | null {
  const p = feature.properties ?? {}
  const coordinates = feature.geometry?.coordinates
  if (!coordinates || coordinates.length < 2) return null
  const [lon, lat] = coordinates
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
  const street = cleanJoin([p.street, p.housenumber], ' ')
  const name = p.name || street || p.city || p.district || p.county || 'Unnamed place'
  const detail = cleanJoin([p.city, p.state, p.country])
  const label = cleanJoin([name, detail])
  return {
    id: `${p.osm_type ?? 'photon'}-${p.osm_id ?? `${lat},${lon}`}`,
    label,
    name,
    detail,
    lat,
    lon,
    kind: p.osm_value || p.type || 'place'
  }
}

function nominatimToPlace(result: NominatimResult): PlaceResult | null {
  const lat = Number(result.lat)
  const lon = Number(result.lon)
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
  const address = result.address ?? {}
  const name =
    address.attraction ||
    address.building ||
    address.road ||
    address.neighbourhood ||
    address.suburb ||
    address.city ||
    result.display_name.split(',')[0]
  const detail = cleanJoin([address.city, address.state, address.country])
  const label = cleanJoin([name, detail]) || result.display_name
  return {
    id: `nominatim-${result.place_id}`,
    label,
    name,
    detail,
    lat,
    lon,
    kind: result.type || result.category || 'place'
  }
}

async function searchPhoton(query: string): Promise<PlaceResult[]> {
  const url = new URL('https://photon.komoot.io/api/')
  url.searchParams.set('q', query)
  url.searchParams.set('limit', '7')
  url.searchParams.set('lang', 'en')
  const data = await requestJson<PhotonResponse>(url.toString(), { timeoutMs: 12_000 })
  return (data.features ?? []).map(photonToPlace).filter((result): result is PlaceResult => Boolean(result))
}

async function searchNominatim(query: string): Promise<PlaceResult[]> {
  const wait = Math.max(0, 1100 - (Date.now() - lastNominatimAt))
  if (wait) await new Promise((resolve) => setTimeout(resolve, wait))
  lastNominatimAt = Date.now()
  const url = new URL('https://nominatim.openstreetmap.org/search')
  url.searchParams.set('q', query)
  url.searchParams.set('format', 'jsonv2')
  url.searchParams.set('addressdetails', '1')
  url.searchParams.set('limit', '7')
  url.searchParams.set('accept-language', 'en')
  const data = await requestJson<NominatimResult[]>(url.toString(), { timeoutMs: 15_000 })
  return (data ?? []).map(nominatimToPlace).filter((result): result is PlaceResult => Boolean(result))
}

export async function searchPlaces(query: string): Promise<PlaceResult[]> {
  const trimmed = query.trim()
  if (trimmed.length < 2) return []
  const cacheKey = `geocode/search-${keyFor(trimmed.toLowerCase())}`
  const cached = await readCacheJson<PlaceResult[]>(cacheKey, SEARCH_CACHE_MS)
  if (cached) return cached.value

  let results: PlaceResult[] = []
  try {
    results = await searchPhoton(trimmed)
  } catch {
    // Photon is a courtesy service. Nominatim is the fallback.
  }
  if (!results.length) {
    try {
      results = await searchNominatim(trimmed)
    } catch {
      results = []
    }
  }
  results = results.filter(
    (result, index, all) =>
      all.findIndex((other) => Math.abs(other.lat - result.lat) < 1e-5 && Math.abs(other.lon - result.lon) < 1e-5) === index
  )
  await writeCacheJson(cacheKey, results)
  return results
}

interface PhotonReverseResponse extends PhotonResponse {}

export async function reverseGeocode(lat: number, lon: number): Promise<string | null> {
  const cacheKey = `geocode/reverse-${lat.toFixed(5)}-${lon.toFixed(5)}`
  const cached = await readCacheJson<string>(cacheKey, SEARCH_CACHE_MS)
  if (cached) return cached.value

  try {
    const url = new URL('https://photon.komoot.io/reverse')
    url.searchParams.set('lat', String(lat))
    url.searchParams.set('lon', String(lon))
    url.searchParams.set('lang', 'en')
    const data = await requestJson<PhotonReverseResponse>(url.toString(), { timeoutMs: 10_000 })
    const feature = data.features?.[0]
    if (feature) {
      const p = feature.properties ?? {}
      const locality = (p as { locality?: string }).locality || (p as { neighbourhood?: string }).neighbourhood || p.district
      const primary = locality || p.city || p.name || p.street || p.county
      const detail = cleanJoin([p.city !== primary ? p.city : undefined, p.state])
      const label = cleanJoin([primary, detail]) || null
      if (label) {
        await writeCacheJson(cacheKey, label)
        return label
      }
    }
  } catch {
    // Try the reverse endpoint below.
  }

  const wait = Math.max(0, 1100 - (Date.now() - lastNominatimAt))
  if (wait) await new Promise((resolve) => setTimeout(resolve, wait))
  lastNominatimAt = Date.now()
  try {
    const url = new URL('https://nominatim.openstreetmap.org/reverse')
    url.searchParams.set('lat', String(lat))
    url.searchParams.set('lon', String(lon))
    url.searchParams.set('format', 'jsonv2')
    url.searchParams.set('zoom', '14')
    url.searchParams.set('accept-language', 'en')
    const data = await requestJson<{ display_name?: string; address?: Record<string, string> }>(url.toString(), {
      timeoutMs: 12_000
    })
    const address = data.address ?? {}
    const label =
      cleanJoin([address.suburb || address.neighbourhood || address.city, address.city, address.state, address.country]) ||
      data.display_name?.split(',').slice(0, 3).join(', ') ||
      null
    if (label) await writeCacheJson(cacheKey, label)
    return label
  } catch {
    return null
  }
}
