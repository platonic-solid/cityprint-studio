export interface ParsedMapLink {
  lat: number
  lon: number
  label?: string
  source: 'apple' | 'google' | 'osm'
}

/** Parse the share links people actually paste, without fetching anything. */
export function parseMapLink(input: string): ParsedMapLink | null {
  const text = input.trim()
  if (!text) return null
  const lower = text.toLowerCase()

  const apple = lower.includes('maps.apple.com') || lower.startsWith('maps://')
  if (apple) {
    try {
      const url = new URL(text.startsWith('maps://') ? text.replace('maps://', 'https://maps.apple.com/') : text)
      const ll = url.searchParams.get('ll') || url.searchParams.get('sll') || url.searchParams.get('coordinate')
      const coord = ll?.match(/(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/)
      if (coord) return { lat: Number(coord[1]), lon: Number(coord[2]), source: 'apple', label: url.searchParams.get('q') ?? undefined }
      const address = url.searchParams.get('address')
      if (address) {
        const addressCoord = address.match(/(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/)
        if (addressCoord) return { lat: Number(addressCoord[1]), lon: Number(addressCoord[2]), source: 'apple' }
      }
    } catch {
      // Fall through to loose coordinate discovery.
    }
  }

  const google = lower.includes('google.') && (lower.includes('maps') || lower.includes('maps.app'))
  if (google) {
    try {
      const url = new URL(text)
      const q = url.searchParams.get('q') || url.searchParams.get('query')
      const coord = q?.match(/(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/)
      if (coord) return { lat: Number(coord[1]), lon: Number(coord[2]), source: 'google' }
      const at = text.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/)
      if (at) return { lat: Number(at[1]), lon: Number(at[2]), source: 'google' }
    } catch {
      // Ignore malformed links.
    }
  }

  const osm = lower.includes('openstreetmap.org') || lower.includes('osm.org')
  if (osm) {
    const mlat = text.match(/[?&]mlat=(-?\d+(?:\.\d+)?)/)
    const mlon = text.match(/[?&]mlon=(-?\d+(?:\.\d+)?)/)
    if (mlat && mlon) return { lat: Number(mlat[1]), lon: Number(mlon[1]), source: 'osm' }
    const hash = text.match(/#map=\d+(?:\.\d+)?\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)/)
    if (hash) return { lat: Number(hash[1]), lon: Number(hash[2]), source: 'osm' }
  }

  const coord = text.match(/^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/)
  if (coord) {
    const lat = Number(coord[1])
    const lon = Number(coord[2])
    if (Math.abs(lat) <= 85 && Math.abs(lon) <= 180) return { lat, lon, source: 'osm' }
  }
  return null
}

export function appleMapsUrl(lat: number, lon: number, label?: string): string {
  const params = new URLSearchParams({ ll: `${lat.toFixed(6)},${lon.toFixed(6)}`, z: '15', t: 'k' })
  if (label) params.set('q', label)
  return `https://maps.apple.com/?${params.toString()}`
}
