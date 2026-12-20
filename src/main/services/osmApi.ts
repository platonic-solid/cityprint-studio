import { XMLParser } from 'fast-xml-parser'
import type { Bounds, OsmElement, OsmFetchResult, OsmMember, OsmTags } from '../../shared/types'
import { request } from './http'

interface XmlNode {
  '@_id': string | number
  '@_lat': string | number
  '@_lon': string | number
  tag?: XmlTag | XmlTag[]
}

interface XmlTag {
  '@_k': string
  '@_v': string
}

interface XmlNd {
  '@_ref': string | number
}

interface XmlWay {
  '@_id': string | number
  nd?: XmlNd | XmlNd[]
  tag?: XmlTag | XmlTag[]
}

interface XmlMember {
  '@_type': string
  '@_ref': string | number
  '@_role'?: string
}

interface XmlRelation {
  '@_id': string | number
  member?: XmlMember | XmlMember[]
  tag?: XmlTag | XmlTag[]
}

interface XmlOsm {
  osm?: {
    node?: XmlNode | XmlNode[]
    way?: XmlWay | XmlWay[]
    relation?: XmlRelation | XmlRelation[]
    error?: { '@_message'?: string } | string
  }
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseAttributeValue: false,
  parseTagValue: false,
  trimValues: true,
  isArray: (name) => ['node', 'way', 'relation', 'tag', 'nd', 'member'].includes(name)
})

function asArray<T>(value: T | T[] | undefined): T[] {
  if (value === undefined) return []
  return Array.isArray(value) ? value : [value]
}

function parseTags(tags: XmlTag | XmlTag[] | undefined): OsmTags {
  const result: OsmTags = {}
  for (const tag of asArray(tags)) {
    const key = tag['@_k']
    const value = tag['@_v']
    if (key) result[key] = value ?? ''
  }
  return result
}

export function bboxAreaSqDegrees(bounds: Bounds): number {
  return Math.abs((bounds.north - bounds.south) * (bounds.east - bounds.west))
}

/**
 * The main OSM API returns a complete, consistent slice of the map for small
 * areas and is much steadier than the public Overpass queue. Its limit is
 * 0.25 square degrees, so larger selections still fall back to Overpass.
 */
export async function fetchOsmApi(bounds: Bounds): Promise<OsmElement[]> {
  const url = new URL('https://api.openstreetmap.org/api/0.6/map')
  url.searchParams.set(
    'bbox',
    [bounds.west, bounds.south, bounds.east, bounds.north].map((value) => value.toFixed(6)).join(',')
  )
  const response = await request(url.toString(), {
    timeoutMs: 120_000,
    retries: 2,
    headers: { Accept: 'application/xml' }
  })
  const text = await response.text()
  let parsed: XmlOsm
  try {
    parsed = parser.parse(text) as XmlOsm
  } catch {
    throw new Error('OpenStreetMap returned a response that could not be read.')
  }
  const root = parsed.osm
  if (!root) throw new Error('OpenStreetMap returned an empty response.')
  if (root.error) {
    const message = typeof root.error === 'string' ? root.error : root.error['@_message'] ?? 'unknown error'
    throw new Error(`OpenStreetMap refused the area: ${message}`)
  }

  const nodes = asArray(root.node)
  const ways = asArray(root.way)
  const relations = asArray(root.relation)
  const nodeMap = new Map<string, XmlNode>()
  for (const node of nodes) nodeMap.set(String(node['@_id']), node)

  const relationWayIds = new Set<string>()
  for (const relation of relations) {
    for (const member of asArray(relation.member)) {
      if (member['@_type'] === 'way') relationWayIds.add(String(member['@_ref']))
    }
  }

  const wayMap = new Map<string, { element: OsmElement; tags: OsmTags }>()
  const elements: OsmElement[] = []
  for (const way of ways) {
    const id = String(way['@_id'])
    const tags = parseTags(way.tag)
    const hasTags = Object.keys(tags).length > 0
    if (!hasTags && !relationWayIds.has(id)) continue
    const geometry = []
    for (const nd of asArray(way.nd)) {
      const node = nodeMap.get(String(nd['@_ref']))
      if (!node) continue
      geometry.push({ lat: Number(node['@_lat']), lon: Number(node['@_lon']) })
    }
    if (geometry.length < 2) continue
    const element: OsmElement = { type: 'way', id: Number(id), tags, geometry }
    wayMap.set(id, { element, tags })
    elements.push(element)
  }

  for (const node of nodes) {
    const tags = parseTags(node.tag)
    if (!Object.keys(tags).length) continue
    elements.push({
      type: 'node',
      id: Number(node['@_id']),
      lat: Number(node['@_lat']),
      lon: Number(node['@_lon']),
      tags
    })
  }

  for (const relation of relations) {
    const tags = parseTags(relation.tag)
    if (!Object.keys(tags).length) continue
    const members: OsmMember[] = []
    for (const member of asArray(relation.member)) {
      const memberType = member['@_type']
      if (memberType !== 'way' && memberType !== 'node') continue
      const ref = Number(member['@_ref'])
      const role = member['@_role'] ?? ''
      if (memberType === 'way') {
        const way = wayMap.get(String(ref))
        members.push({ type: 'way', ref, role, geometry: way?.element.geometry ?? [] })
      } else {
        const node = nodeMap.get(String(ref))
        members.push({
          type: 'node',
          ref,
          role,
          lat: node ? Number(node['@_lat']) : undefined,
          lon: node ? Number(node['@_lon']) : undefined
        })
      }
    }
    elements.push({ type: 'relation', id: Number(relation['@_id']), tags, members })
  }

  if (!elements.length) throw new Error('The map returned no features for this area.')
  return elements
}

export async function fetchOsmApiResult(bounds: Bounds): Promise<OsmFetchResult> {
  const elements = await fetchOsmApi(bounds)
  return {
    elements,
    source: 'api.openstreetmap.org',
    fetchedAt: new Date().toISOString(),
    cached: false,
    copyright: '© OpenStreetMap contributors, ODbL'
  }
}
