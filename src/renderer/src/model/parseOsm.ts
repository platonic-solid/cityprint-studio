import type { AreaSelection, OsmElement, OsmTags } from '../../../shared/types'
import type { Frame, Pt } from './geo'
import { cleanRing, makeFrame, pointInPolygon, projectLonLat, ringCentroid } from './geo'

export type BuildingKind =
  | 'house'
  | 'apartments'
  | 'office'
  | 'commercial'
  | 'industrial'
  | 'civic'
  | 'religious'
  | 'default'

export interface BuildingFeature {
  id: string
  rings: Pt[][]
  heightM: number
  minHeightM: number
  kind: BuildingKind
  roofShape: string
  roofHeightM: number | null
  levels: number | null
  tags: OsmTags
  /** Parent `type=building` relation for a member part. */
  parentId?: string
  /** Set by the Toronto massing matcher; used for source stats only. */
  massingMatched?: boolean
  lidarMatched?: boolean
  lidarRoofStyle?: 'flat' | 'shed' | 'gable' | 'hip'
  lidarRoofRiseM?: number
  lidarRoofDirection?: [number, number]
}

export interface LineFeature {
  id: string
  line: Pt[]
  kind: string
  tags: OsmTags
}

export interface PolygonFeature {
  id: string
  polygons: Pt[][][]
  kind: string
  tags: OsmTags
}

export type TreeKind = 'deciduous' | 'evergreen' | 'palm'

export interface TreeFeature {
  id: string
  point: Pt
  heightM: number | null
  crownM: number | null
  kind: TreeKind
}

export interface ParsedOsm {
  buildings: BuildingFeature[]
  roads: LineFeature[]
  rail: LineFeature[]
  waterPolygons: PolygonFeature[]
  waterLines: LineFeature[]
  landPolygons: PolygonFeature[]
  trees: TreeFeature[]
}

interface RingSet {
  outer: Pt[][]
  inner: Pt[][]
}

const BUILDING_KIND_BY_TAG: Record<string, BuildingKind> = {
  house: 'house',
  detached: 'house',
  semidetached_house: 'house',
  bungalow: 'house',
  cabin: 'house',
  farm: 'house',
  terrace: 'house',
  apartments: 'apartments',
  residential: 'apartments',
  dormitory: 'apartments',
  office: 'office',
  commercial: 'commercial',
  retail: 'commercial',
  supermarket: 'commercial',
  hotel: 'commercial',
  industrial: 'industrial',
  warehouse: 'industrial',
  factory: 'industrial',
  church: 'religious',
  cathedral: 'religious',
  chapel: 'religious',
  mosque: 'religious',
  temple: 'religious',
  synagogue: 'religious',
  school: 'civic',
  university: 'civic',
  college: 'civic',
  hospital: 'civic',
  civic: 'civic',
  government: 'civic',
  stadium: 'civic',
  train_station: 'civic',
  transportation: 'civic'
}

const DEFAULT_HEIGHT_BY_KIND: Record<BuildingKind, number> = {
  house: 6.5,
  apartments: 13,
  office: 16,
  commercial: 11,
  industrial: 9,
  civic: 12,
  religious: 13,
  default: 9
}

const ROAD_WIDTH: Record<string, number> = {
  motorway: 14,
  motorway_link: 8,
  trunk: 12,
  trunk_link: 8,
  primary: 11,
  primary_link: 8,
  secondary: 9.5,
  secondary_link: 7,
  tertiary: 8,
  tertiary_link: 6.5,
  residential: 6.5,
  living_street: 5.5,
  service: 4,
  pedestrian: 4.5,
  footway: 1.8,
  cycleway: 2.2,
  path: 1.5,
  steps: 1.8,
  track: 3,
  bridleway: 1.8,
  runway: 45,
  taxiway: 18,
  apron: 60
}

const ROAD_IMPORTANCE: Record<string, number> = {
  motorway: 10,
  trunk: 9,
  primary: 8,
  secondary: 7,
  tertiary: 6,
  residential: 5,
  living_street: 4,
  service: 3,
  pedestrian: 2,
  footway: 1,
  cycleway: 1,
  path: 1,
  steps: 1,
  track: 1
}

export function roadRealWidth(kind: string): number {
  return ROAD_WIDTH[kind] ?? (kind.startsWith('aeroway') ? 25 : 4)
}

export function roadImportance(kind: string): number {
  return ROAD_IMPORTANCE[kind] ?? 2
}

function parseLength(value: string | undefined): number | null {
  if (!value) return null
  const normalized = value.trim().toLowerCase().replace(',', '.')
  const match = normalized.match(/^(-?\d+(?:\.\d+)?)\s*(m|metres?|meters?|ft|feet|'|′|")?/)
  if (!match) return null
  let number = Number(match[1])
  if (!Number.isFinite(number)) return null
  if (normalized.includes("'") || normalized.includes('′') || /\bft\b|\bfeet\b/.test(normalized)) number *= 0.3048
  if (number <= 0) return null
  return number
}

function deterministicVariation(id: number): number {
  const x = Math.sin(id * 12.9898) * 43758.5453
  return x - Math.floor(x)
}

export function buildingHeight(tags: OsmTags, id: number, kind: BuildingKind): number {
  const height = parseLength(tags.height)
  const levels = Number(tags['building:levels'])
  const roofHeight = parseLength(tags['roof:height']) ?? 0
  if (height) return height + roofHeight * 0.4
  if (Number.isFinite(levels) && levels > 0) return levels * 3.15 + roofHeight
  const base = DEFAULT_HEIGHT_BY_KIND[kind]
  return base * (0.84 + deterministicVariation(id) * 0.32)
}

export function buildingMinHeight(tags: OsmTags): number {
  return parseLength(tags.min_height) ?? parseLength(tags['building:min_height']) ?? 0
}

function kindForBuilding(tags: OsmTags): BuildingKind {
  const value = tags.building ?? tags['building:part'] ?? ''
  return BUILDING_KIND_BY_TAG[value] ?? 'default'
}

function isBuilding(tags: OsmTags): boolean {
  return Boolean(tags.building || tags['building:part'])
}

function isExcluded(tags: OsmTags): boolean {
  if (tags.location === 'underground' || tags.underground === 'yes') return true
  if (tags.building === 'no') return true
  return false
}

function isClosed(points: Pt[]): boolean {
  return points.length >= 4 && distance(points[0], points[points.length - 1]) <= 0.25
}

function distance(a: Pt, b: Pt): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1])
}

function samePoint(a: Pt, b: Pt, tolerance = 0.2): boolean {
  return distance(a, b) <= tolerance
}

/** Join relation member ways into closed rings. */
function assembleRings(paths: Pt[][], tolerance = 0.3): Pt[][] {
  const queue = paths
    .map((path) => cleanRing(path, 1e-4))
    .filter((path) => path.length >= 2)
    .map((path) => [...path])
  const rings: Pt[][] = []
  let guard = 0
  while (queue.length && guard < 5000) {
    guard += 1
    let current = queue.shift()!
    if (current.length < 2) continue
    let closed = current.length >= 4 && samePoint(current[0], current[current.length - 1], tolerance)
    if (!closed) {
      for (let pass = 0; pass < queue.length + 1; pass += 1) {
        const end = current[current.length - 1]
        let found = -1
        let reverse = false
        for (let i = 0; i < queue.length; i += 1) {
          const candidate = queue[i]
          if (samePoint(candidate[0], end, tolerance)) {
            found = i
            break
          }
          if (samePoint(candidate[candidate.length - 1], end, tolerance)) {
            found = i
            reverse = true
            break
          }
        }
        if (found < 0) break
        const next = queue.splice(found, 1)[0]
        if (reverse) next.reverse()
        current = current.concat(next.slice(1))
        if (samePoint(current[0], current[current.length - 1], tolerance)) {
          closed = true
          break
        }
      }
    }
    if (closed) {
      const ring = cleanRing(current, 1e-4)
      if (ring.length >= 3) rings.push(ring)
    }
  }
  return rings
}

function ringsFromGeometry(paths: Pt[][]): RingSet | null {
  const outer = assembleRings(paths)
  if (!outer.length) return null
  return { outer, inner: [] }
}

function relationToPolygons(element: OsmElement, frame: Frame, scale: number): Pt[][][] {
  if (!element.members?.length) return []
  const outerPaths: Pt[][] = []
  const innerPaths: Pt[][] = []
  for (const member of element.members) {
    if (member.type !== 'way' || !member.geometry?.length) continue
    const points = member.geometry.map((point) => {
      const [x, y] = projectLonLat(point.lon, point.lat, frame)
      return [x * scale, y * scale] as Pt
    })
    if (member.role === 'inner') innerPaths.push(points)
    else outerPaths.push(points)
  }
  let outers = assembleRings(outerPaths)
  if (!outers.length && innerPaths.length) {
    outers = assembleRings(innerPaths)
    innerPaths.length = 0
  }
  const inners = assembleRings(innerPaths)
  if (!outers.length) return []
  const polygons: Pt[][][] = []
  for (const outer of outers) {
    const rings: Pt[][] = [outer]
    for (const inner of inners) {
      const [cx, cy] = ringCentroid(inner)
      if (pointInPolygon([cx, cy], [outer])) rings.push(inner)
    }
    polygons.push(rings)
  }
  return polygons
}

function wayPolygon(element: OsmElement, frame: Frame, scale: number): Pt[][][] | null {
  if (!element.geometry?.length) return null
  const points = element.geometry.map((point) => {
    const [x, y] = projectLonLat(point.lon, point.lat, frame)
    return [x * scale, y * scale] as Pt
  })
  const ring = cleanRing(points, 1e-4)
  if (ring.length < 3) return null
  return [[ring]]
}

function wayLine(element: OsmElement, frame: Frame, scale: number): Pt[] | null {
  if (!element.geometry || element.geometry.length < 2) return null
  return element.geometry.map((point) => {
    const [x, y] = projectLonLat(point.lon, point.lat, frame)
    return [x * scale, y * scale] as Pt
  })
}

function addBuilding(out: BuildingFeature[], element: OsmElement, polygons: Pt[][][], tags: OsmTags, parentId?: string): void {
  if (!isBuilding(tags) || isExcluded(tags)) return
  for (const rings of polygons) {
    const outer = cleanRing(rings[0], 1e-4)
    if (outer.length < 3) continue
    const kind = kindForBuilding(tags)
    const id = `${element.type}/${element.id}`
    out.push({
      id,
      rings,
      heightM: buildingHeight(tags, element.id, kind),
      minHeightM: buildingMinHeight(tags),
      kind,
      roofShape: tags['roof:shape'] ?? '',
      roofHeightM: parseLength(tags['roof:height']),
      levels: Number.isFinite(Number(tags['building:levels'])) ? Number(tags['building:levels']) : null,
      tags,
      parentId
    })
  }
}

function addPolygon(
  out: PolygonFeature[],
  element: OsmElement,
  polygons: Pt[][][],
  kind: string,
  tags: OsmTags
): void {
  for (const rings of polygons) {
    if (!rings[0] || rings[0].length < 3) continue
    out.push({ id: `${element.type}/${element.id}`, polygons: [rings], kind, tags })
  }
}

function addLine(out: LineFeature[], element: OsmElement, line: Pt[] | null, kind: string, tags: OsmTags): void {
  if (!line || line.length < 2) return
  out.push({ id: `${element.type}/${element.id}`, line, kind, tags })
}

function classifyLand(tags: OsmTags): string | null {
  const natural = tags.natural
  if (natural === 'wood') return 'forest'
  if (natural === 'scrub' || natural === 'heath' || natural === 'grassland') return 'scrub'
  if (natural === 'sand' || natural === 'beach' || natural === 'shingle') return 'sand'
  if (natural === 'rock' || natural === 'bare_rock' || natural === 'scree') return 'rock'
  if (natural === 'glacier' || natural === 'snow') return 'snow'
  if (natural === 'wetland') return 'wetland'
  if (tags.landuse === 'forest') return 'forest'
  if (tags.landuse === 'meadow' || tags.landuse === 'grass') return 'park'
  if (tags.landuse === 'farmland' || tags.landuse === 'orchard' || tags.landuse === 'vineyard' || tags.landuse === 'plant_nursery')
    return 'farm'
  if (tags.landuse === 'cemetery') return 'cemetery'
  if (tags.amenity === 'grave_yard') return 'cemetery'
  if (tags.landuse === 'recreation_ground' || tags.landuse === 'village_green') return 'park'
  if (tags.landuse === 'railway' || tags.landuse === 'quarry' || tags.landuse === 'landfill' || tags.landuse === 'brownfield')
    return 'rough'
  if (tags.landuse === 'greenfield' || tags.landuse === 'flowerbed') return 'park'
  if (tags.landuse === 'basin' || tags.landuse === 'reservoir') return null
  if (tags.leisure === 'park' || tags.leisure === 'garden' || tags.leisure === 'common' || tags.leisure === 'nature_reserve')
    return 'park'
  if (tags.leisure === 'playground' || tags.leisure === 'pitch' || tags.leisure === 'stadium' || tags.leisure === 'track')
    return 'sport'
  if (tags.leisure === 'golf_course') return 'park'
  if (tags.amenity === 'parking') return 'paved'
  if (tags.amenity === 'school' || tags.amenity === 'university' || tags.amenity === 'hospital') return 'campus'
  return null
}

export function parseOsm(elements: OsmElement[], area: AreaSelection, scaleMmPerM: number): ParsedOsm {
  const frame = makeFrame(area.lat, area.lon)
  const scale = scaleMmPerM
  const parsed: ParsedOsm = {
    buildings: [],
    roads: [],
    rail: [],
    waterPolygons: [],
    waterLines: [],
    landPolygons: [],
    trees: []
  }

  const elementById = new Map(elements.map((element) => [`${element.type}/${element.id}`, element]))
  const parentParts = new Map<string, string>()
  for (const element of elements) {
    if (element.type !== 'relation' || element.tags?.type !== 'building') continue
    const parentId = `relation/${element.id}`
    for (const member of element.members ?? []) {
      if (member.type !== 'way' || member.role === 'outline') continue
      const way = elementById.get(`way/${member.ref}`)
      if (way?.tags?.['building:part']) parentParts.set(`way/${member.ref}`, parentId)
    }
  }

  for (const element of elements) {
    const tags = element.tags ?? {}
    if (element.type === 'node') {
      if (tags.natural === 'tree' && element.lat !== undefined && element.lon !== undefined) {
        const [x, y] = projectLonLat(element.lon, element.lat, frame)
        const species = `${tags.genus ?? ''} ${tags.species ?? ''}`
        const kind: TreeKind =
          tags.leaf_type === 'palm' || /palm|areca/i.test(species)
            ? 'palm'
            : tags.leaf_type === 'needleleaved' || /pine|fir|spruce|cedar|cypress|juniper|yew|thuja/i.test(species)
              ? 'evergreen'
              : 'deciduous'
        parsed.trees.push({
          id: `node/${element.id}`,
          point: [x * scale, y * scale],
          heightM: parseLength(tags.height),
          crownM: parseLength(tags['diameter_crown'] ?? tags['crown:diameter']),
          kind
        })
      }
      continue
    }

    if (element.type === 'way') {
      if (isBuilding(tags) && !isExcluded(tags)) {
        const poly = wayPolygon(element, frame, scale)
        if (poly) addBuilding(parsed.buildings, element, poly, tags, parentParts.get(`way/${element.id}`))
        continue
      }
      const isArea = Boolean(tags.natural || tags.landuse || tags.leisure || tags.waterway === 'riverbank' || tags.amenity === 'parking')
      if (tags.highway || tags.aeroway) {
        const kind = tags.aeroway || tags.highway || 'service'
        addLine(parsed.roads, element, wayLine(element, frame, scale), kind, tags)
        continue
      }
      if (tags.railway && ['rail', 'light_rail', 'subway', 'tram', 'narrow_gauge'].includes(tags.railway)) {
        addLine(parsed.rail, element, wayLine(element, frame, scale), tags.railway, tags)
        continue
      }
      if (tags.waterway && ['river', 'stream', 'canal', 'ditch', 'drain'].includes(tags.waterway)) {
        addLine(parsed.waterLines, element, wayLine(element, frame, scale), tags.waterway, tags)
        continue
      }
      if (!isArea) continue
      if (tags.natural === 'water' || tags.waterway === 'riverbank' || tags.landuse === 'reservoir' || tags.landuse === 'basin') {
        const poly = wayPolygon(element, frame, scale)
        if (poly) {
          addPolygon(parsed.waterPolygons, element, poly, 'water', tags)
          continue
        }
      }
      const landKind = classifyLand(tags)
      if (landKind) {
        const poly = wayPolygon(element, frame, scale)
        if (poly) addPolygon(parsed.landPolygons, element, poly, landKind, tags)
      }
      continue
    }

    if (element.type === 'relation') {
      if (!element.members?.length) continue
      if (isBuilding(tags) && !isExcluded(tags)) {
        const polygons = relationToPolygons(element, frame, scale)
        addBuilding(parsed.buildings, element, polygons, tags)
        continue
      }
      if (tags.type === 'multipolygon' || tags.natural || tags.landuse || tags.leisure) {
        const polygons = relationToPolygons(element, frame, scale)
        if (!polygons.length) continue
        if (tags.natural === 'water' || tags.waterway === 'riverbank' || tags.landuse === 'reservoir' || tags.landuse === 'basin') {
          addPolygon(parsed.waterPolygons, element, polygons, 'water', tags)
          continue
        }
        const landKind = classifyLand(tags)
        if (landKind) addPolygon(parsed.landPolygons, element, polygons, landKind, tags)
      }
    }
  }

  return parsed
}
