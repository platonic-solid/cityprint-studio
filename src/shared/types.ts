/** Shared contracts between the Electron main process, preload, renderer and CLI. */

export type AreaShape = 'rectangle' | 'rounded' | 'circle' | 'hexagon'

export interface AreaSelection {
  lat: number
  lon: number
  widthM: number
  depthM: number
  rotationDeg: number
  shape: AreaShape
  cornerRadiusPct: number
}

export type LayerKey =
  | 'base'
  | 'buildings'
  | 'roads'
  | 'water'
  | 'parks'
  | 'trees'
  | 'rail'

export type SubjectMode = 'area' | 'building'
export type BuildingPreset = 'house' | 'apartment' | 'civic' | 'custom'
export type BuildingScope = 'building' | 'lot' | 'block'

export interface SubjectSettings {
  mode: SubjectMode
  preset: BuildingPreset
  scope: BuildingScope
  /** Context margin around the selected building for the lot scope. */
  marginM: number
  /** Exact OSM building chosen with the map picker. */
  buildingId?: string
  buildingLabel?: string
  buildingKind?: string
  /** Footprint rings in lon/lat for map feedback and project persistence. */
  buildingRings?: Array<Array<[number, number]>>
}

export type HeightSource = 'auto' | 'osm' | 'toronto' | 'microsoft' | 'lidar'

export type PaletteId = 'terracotta' | 'blueprint' | 'porcelain' | 'studio-white' | 'fieldnotes'

export interface Palette {
  id: PaletteId
  name: string
  note: string
  colors: Record<LayerKey, string>
}

export interface ModelSettings {
  subject?: SubjectSettings
  /** Where building heights come from. Auto uses Toronto in Toronto and OSM elsewhere. */
  heightSource?: HeightSource
  /** Printed millimetres per real-world metre. 0.1 means 1:10,000. */
  scaleMmPerM: number
  printerId: string
  terrain: {
    enabled: boolean
    /** Points across the longest side of the area. */
    resolution: number
    exaggeration: number
    smoothing: number
  }
  base: {
    thicknessMm: number
    rim: boolean
    rimHeightMm: number
    rimWidthMm: number
  }
  buildings: {
    enabled: boolean
    heightScale: number
    minHeightMm: number
    varyMissing: boolean
    roofs: boolean
    roofSource: 'simple' | 'roofer'
  }
  roads: {
    enabled: boolean
    heightMm: number
    minWidthMm: number
    toScale: boolean
    includePaths: boolean
  }
  water: {
    enabled: boolean
    includeStreams: boolean
  }
  parks: {
    enabled: boolean
    includeFarmland: boolean
  }
  trees: {
    enabled: boolean
    maxTrees: number
  }
  rail: {
    enabled: boolean
  }
}

export interface PrinterPreset {
  id: string
  name: string
  maker: string
  bedX: number
  bedY: number
  bedZ: number
  colors: number
}

export type ExportFormat = '3mf' | 'stl-zip' | 'stl-single' | 'glb'

export type ScanFormat = 'glb' | 'gltf' | 'obj' | 'ply' | 'stl'

export interface RooferFootprint {
  id: string
  ring: Array<[number, number]>
}

export interface RooferRequest {
  lod?: '22' | '13'
  footprints: RooferFootprint[]
  points: {
    roof: Array<[number, number, number]>
    ground: Array<[number, number, number]>
  }
}

export interface RooferBuildingMesh {
  id: string
  vertices: Array<[number, number, number]>
  triangles: Array<[number, number, number]>
  roofPlanes: number
  stats?: {
    roofPlanes?: number
    roofType?: string
    ridgeLines?: number
    rmse?: number
    success?: boolean
    roofMin?: number
    roofMax?: number
    ground?: number
  }
}

export interface RooferResponse {
  ok: boolean
  error?: string
  source?: string
  seconds?: number
  buildingCount?: number
  roofPlanes?: number
  buildings?: RooferBuildingMesh[]
}

export interface ScanFile {
  name: string
  path: string
  format: ScanFormat
  data: Uint8Array
}

export interface PlaceResult {
  id: string
  label: string
  name: string
  detail: string
  lat: number
  lon: number
  kind: string
}

export interface Bounds {
  west: number
  south: number
  east: number
  north: number
}

export interface OsmTags {
  [key: string]: string | undefined
}

export interface OsmNodeGeometry {
  lat: number
  lon: number
}

export interface OsmMember {
  type: 'node' | 'way' | 'relation'
  ref: number
  role: string
  geometry?: OsmNodeGeometry[]
  lat?: number
  lon?: number
}

export interface OsmElement {
  type: 'node' | 'way' | 'relation'
  id: number
  tags?: OsmTags
  lat?: number
  lon?: number
  geometry?: OsmNodeGeometry[]
  members?: OsmMember[]
}

export interface OsmFetchResult {
  elements: OsmElement[]
  source: string
  fetchedAt: string
  cached: boolean
  copyright: string
}

export interface TerrainGrid {
  west: number
  south: number
  east: number
  north: number
  cols: number
  rows: number
  elevations: Float32Array
  zoom: number
  source: string
  cached: boolean
}

export interface LayerMeshData {
  key: LayerKey
  name: string
  color: string
  positions: Float32Array
  triangleCount: number
}

export interface ModelStats {
  massingBuildings: number
  lidarBuildings: number
  roofPlanes: number
  measuredRoofs: number
  triangles: number
  buildings: number
  buildingParts: number
  roads: number
  trees: number
  waterBodies: number
  parks: number
  railLines: number
  areaM2: number
  printWidthMm: number
  printDepthMm: number
  printHeightMm: number
  terrainReliefM: number
  colors: number
  generationMs: number
}

export interface ModelBounds {
  minX: number
  maxX: number
  minY: number
  maxY: number
  minZ: number
  maxZ: number
}

export interface MassingPoint {
  lon: number
  lat: number
  maxHeightM: number
  avgHeightM: number
  minHeightM: number
  source: string
}

export interface MassingProgress {
  phase: 'download' | 'index' | 'ready'
  provider?: 'toronto' | 'microsoft' | 'lidar'
  loaded: number
  total: number
  message?: string
}

export interface LidarGrid {
  west: number
  south: number
  east: number
  north: number
  cols: number
  rows: number
  resolutionM: number
  /** DSM metres, row 0 = south. NaN means no data. */
  dsm: Float32Array
  /** DTM metres, row 0 = south. */
  dtm: Float32Array
  source: string
  cached: boolean
}

export interface LidarResult {
  grid: LidarGrid | null
  source: string
  attribution: string
  cached: boolean
  skipped: boolean
}

export interface MassingResult {
  points: MassingPoint[]
  source: 'toronto-3d-massing' | 'microsoft-buildings' | 'none'
  attribution: string
  cached: boolean
  downloaded: boolean
  skipped: boolean
  count: number
}

export interface GenerateResult {
  layers: LayerMeshData[]
  stats: ModelStats
  bounds: ModelBounds
  warnings: string[]
  title: string
  attribution: string
  heightSource?: string
}

export interface SaveFileRequest {
  defaultName: string
  data: Uint8Array
  filters: Array<{ name: string; extensions: string[] }>
}

export interface SaveFileResult {
  saved: boolean
  path?: string
}

export interface OpenProjectResult {
  path: string
  contents: string
}

export interface AppInfo {
  version: string
  platform: string
  cacheDir: string
  electron: string
  chrome: string
}

export interface CityprintApi {
  searchPlaces(query: string): Promise<PlaceResult[]>
  reverseGeocode(lat: number, lon: number): Promise<string | null>
  fetchOsm(bounds: Bounds, refresh?: boolean): Promise<OsmFetchResult>
  fetchTerrain(bounds: Bounds, gridSize?: number, refresh?: boolean): Promise<TerrainGrid>
  fetchTorontoMassing(bounds: Bounds): Promise<MassingResult>
  fetchMicrosoftMassing(bounds: Bounds): Promise<MassingResult>
  fetchLidarGrid(bounds: Bounds): Promise<LidarResult>
  onMassingProgress(callback: (progress: MassingProgress) => void): () => void
  saveFile(request: SaveFileRequest): Promise<SaveFileResult>
  saveProject(contents: string, suggestedName: string): Promise<SaveFileResult>
  openProject(): Promise<OpenProjectResult | null>
  openExternal(url: string): Promise<void>
  openInMaps(lat: number, lon: number, label?: string): Promise<void>
  openScanFile(): Promise<ScanFile | null>
  loadScanFile(path: string): Promise<ScanFile | null>
  reconstructRoof(request: RooferRequest): Promise<RooferResponse>
  appInfo(): Promise<AppInfo>
}

export const PRINTERS: PrinterPreset[] = [
  { id: 'bambu-p1s', name: 'P1S / P1P', maker: 'Bambu Lab', bedX: 256, bedY: 256, bedZ: 256, colors: 4 },
  { id: 'bambu-x1c', name: 'X1 Carbon', maker: 'Bambu Lab', bedX: 256, bedY: 256, bedZ: 256, colors: 4 },
  { id: 'bambu-a1', name: 'A1', maker: 'Bambu Lab', bedX: 256, bedY: 256, bedZ: 256, colors: 4 },
  { id: 'bambu-h2d', name: 'H2D', maker: 'Bambu Lab', bedX: 350, bedY: 320, bedZ: 325, colors: 4 },
  { id: 'prusa-mk4', name: 'MK4S', maker: 'Prusa', bedX: 250, bedY: 210, bedZ: 220, colors: 1 },
  { id: 'prusa-core-one', name: 'CORE One', maker: 'Prusa', bedX: 250, bedY: 220, bedZ: 270, colors: 1 },
  { id: 'prusa-xl', name: 'XL', maker: 'Prusa', bedX: 360, bedY: 360, bedZ: 360, colors: 5 },
  { id: 'creality-k1', name: 'K1 / K1C', maker: 'Creality', bedX: 220, bedY: 220, bedZ: 250, colors: 1 },
  { id: 'elegoo-centauri', name: 'Centauri Carbon', maker: 'Elegoo', bedX: 256, bedY: 256, bedZ: 256, colors: 1 },
  { id: 'generic-220', name: 'Generic 220', maker: 'Other', bedX: 220, bedY: 220, bedZ: 220, colors: 1 }
]

export const PALETTES: Palette[] = [
  {
    id: 'terracotta',
    name: 'Terracotta',
    note: 'Warm clay, ink roads and a cool harbour',
    colors: {
      base: '#d8c6a4',
      buildings: '#bd5c3a',
      roads: '#3d3a34',
      water: '#5e8e98',
      parks: '#8b9d68',
      trees: '#596f43',
      rail: '#857b6d'
    }
  },
  {
    id: 'blueprint',
    name: 'Blueprint',
    note: 'Slate and paper with architectural blues',
    colors: {
      base: '#e5dfd0',
      buildings: '#526473',
      roads: '#26343f',
      water: '#7aa7b4',
      parks: '#a5b5a0',
      trees: '#708971',
      rail: '#8f989d'
    }
  },
  {
    id: 'porcelain',
    name: 'Porcelain',
    note: 'Quiet whites for a shelf, not a skyline',
    colors: {
      base: '#f1ede3',
      buildings: '#d8d0c0',
      roads: '#a8a195',
      water: '#a9c7cb',
      parks: '#c4cfb9',
      trees: '#aab9a0',
      rail: '#b6afa5'
    }
  },
  {
    id: 'studio-white',
    name: 'Studio White',
    note: 'One filament; form reads in light and shadow',
    colors: {
      base: '#f4f1e8',
      buildings: '#f4f1e8',
      roads: '#f4f1e8',
      water: '#f4f1e8',
      parks: '#f4f1e8',
      trees: '#f4f1e8',
      rail: '#f4f1e8'
    }
  },
  {
    id: 'fieldnotes',
    name: 'Field Notes',
    note: 'Moss, ochre and a coral accent',
    colors: {
      base: '#d6cbb0',
      buildings: '#a7633f',
      roads: '#45473b',
      water: '#6c9792',
      parks: '#9aa661',
      trees: '#66783f',
      rail: '#8d8068'
    }
  }
]

export const DEFAULT_SETTINGS: ModelSettings = {
  subject: { mode: 'area', preset: 'house', scope: 'lot', marginM: 12 },
  heightSource: 'auto',
  scaleMmPerM: 0.11,
  printerId: 'bambu-p1s',
  terrain: {
    enabled: true,
    resolution: 220,
    exaggeration: 1,
    smoothing: 0.25
  },
  base: {
    thicknessMm: 2,
    rim: false,
    rimHeightMm: 1.4,
    rimWidthMm: 1.6
  },
  buildings: {
    enabled: true,
    heightScale: 1.25,
    minHeightMm: 0.65,
    varyMissing: true,
    roofs: true,
    roofSource: 'simple'
  },
  roads: {
    enabled: true,
    heightMm: 0.42,
    minWidthMm: 0.48,
    toScale: false,
    includePaths: true
  },
  water: {
    enabled: true,
    includeStreams: true
  },
  parks: {
    enabled: true,
    includeFarmland: true
  },
  trees: {
    enabled: true,
    maxTrees: 3500
  },
  rail: {
    enabled: true
  }
}

export const DEFAULT_AREA: AreaSelection = {
  lat: 43.6686,
  lon: -79.404979,
  widthM: 1019.18,
  depthM: 1019.18,
  rotationDeg: 0,
  shape: 'circle',
  cornerRadiusPct: 12
}

export const LAYER_NAMES: Record<LayerKey, string> = {
  base: 'Terrain & base',
  buildings: 'Buildings',
  roads: 'Roads',
  water: 'Water',
  parks: 'Parks & land',
  trees: 'Trees',
  rail: 'Rail'
}

export const DATA_ATTRIBUTION =
  'Map data © OpenStreetMap contributors (ODbL). Elevation from Mapzen Terrarium terrain tiles, hosted by AWS Open Data.'
