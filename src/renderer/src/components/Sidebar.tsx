import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Building2,
  Check,
  Circle as CircleIcon,
  Crosshair,
  Download,
  Hexagon,
  Layers3,
  Loader2,
  MapPin,
  Palette as PaletteIcon,
  Printer,
  RotateCcw,
  Ruler,
  ScanLine,
  Search,
  Sparkles,
  Square,
  Squircle,
  Trees,
  Trash2,
  TriangleAlert,
  Upload,
  Waves,
  Waypoints,
  X,
  ArrowUpRight
} from 'lucide-react'
import {
  DEFAULT_SETTINGS,
  LAYER_NAMES,
  PALETTES,
  PRINTERS,
  type AreaShape,
  type BuildingPreset,
  type BuildingScope,
  type LayerKey,
  type PlaceResult,
  type PrinterPreset
} from '@shared/types'
import { api } from '@/env'
import { parseMapLink } from '@/lib/mapLinks'
import { makeFrame, projectLonLat } from '@/model/geo'
import {
  fitsBed,
  fitScale,
  formatMeters,
  formatMm,
  latLonLabel,
  printerFor,
  printSize,
  ratioFor
} from '@/lib/format'
import { useApp } from '@/state'
import { InfoTip, NumberField, Section, Segmented, SliderRow, Toggle, Kbd } from './ui'

const SHAPES: Array<{ value: AreaShape; label: string; icon: ReactNode }> = [
  { value: 'rectangle', label: 'Rectangle', icon: <Square size={14} /> },
  { value: 'rounded', label: 'Rounded', icon: <Squircle size={14} /> },
  { value: 'circle', label: 'Circle', icon: <CircleIcon size={14} /> },
  { value: 'hexagon', label: 'Hexagon', icon: <Hexagon size={14} /> }
]

const BUILDING_PRESETS: Array<{ value: BuildingPreset; label: string; note: string }> = [
  { value: 'house', label: 'House', note: 'Building only · 80 m' },
  { value: 'apartment', label: 'Apartment', note: 'Building + lot · 220 m' },
  { value: 'civic', label: 'Civic', note: 'Whole block · 400 m' },
  { value: 'custom', label: 'Custom', note: 'Keep my current ground size' }
]

const BUILDING_SCOPES: Array<{ value: BuildingScope; label: string }> = [
  { value: 'building', label: 'Building only' },
  { value: 'lot', label: 'Building + lot' },
  { value: 'block', label: 'Whole block' }
]

const PLACE_PRESETS = [
  { name: 'Toronto', lat: 43.6479, lon: -79.3817, width: 1800, shape: 'circle' as AreaShape },
  { name: 'Mississauga', lat: 43.589, lon: -79.6441, width: 1800, shape: 'circle' as AreaShape },
  { name: 'Hamilton', lat: 43.2557, lon: -79.8711, width: 1800, shape: 'circle' as AreaShape },
  { name: 'Ottawa', lat: 45.4215, lon: -75.6972, width: 1800, shape: 'circle' as AreaShape },
  { name: 'Montréal', lat: 45.5019, lon: -73.5674, width: 1800, shape: 'circle' as AreaShape }
]

const GTA_LANDMARKS = [
  { name: 'CN Tower', lat: 43.6426, lon: -79.3871, width: 320 },
  { name: 'Toronto City Hall', lat: 43.6535, lon: -79.3839, width: 350 },
  { name: 'Casa Loma', lat: 43.678, lon: -79.4094, width: 300 },
  { name: 'Royal Ontario Museum', lat: 43.6677, lon: -79.3948, width: 260 },
  { name: 'Distillery District', lat: 43.6503, lon: -79.3596, width: 400 },
  { name: 'Union Station', lat: 43.6453, lon: -79.3806, width: 300 },
  { name: 'St. Lawrence Market', lat: 43.6487, lon: -79.3716, width: 260 },
  { name: 'Flatiron Building', lat: 43.6486, lon: -79.3776, width: 180 }
]

function useDebouncedSearch(query: string) {
  const [results, setResults] = useState<PlaceResult[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed.length < 2) {
      setResults([])
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    setError(null)
    const timer = window.setTimeout(async () => {
      try {
        const found = await api().searchPlaces(trimmed)
        if (!cancelled) setResults(found)
      } catch (searchError) {
        if (!cancelled) {
          setResults([])
          setError(searchError instanceof Error ? searchError.message : 'Search is unavailable.')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }, 320)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [query])

  return { results, loading, error }
}

function PlaceSearch() {
  const { area, setArea, setTitle, requestFocus, pushToast, title, settings, setSettings } = useApp()
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const { results, loading, error } = useDebouncedSearch(query)
  const wrapper = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapper.current?.contains(event.target as Node)) setOpen(false)
    }
    window.addEventListener('pointerdown', onPointerDown)
    return () => window.removeEventListener('pointerdown', onPointerDown)
  }, [])

  const goTo = (lat: number, lon: number, name?: string) => {
    setArea({ lat, lon })
    if (name) setTitle(name)
    requestFocus()
    setOpen(false)
    setQuery('')
  }

  const submit = () => {
    const parsed = parseMapLink(query)
    if (parsed) {
      goTo(parsed.lat, parsed.lon, parsed.label || 'Shared location')
      return
    }
    if (results[0]) {
      goTo(results[0].lat, results[0].lon, results[0].name)
    } else if (query.trim().length > 1) {
      pushToast({ kind: 'info', title: 'No place found', message: 'Try a town, landmark, postcode, or “lat, lon”.' })
    }
  }

  return (
    <div className="place-search" ref={wrapper}>
      <div className="search-field">
        <Search size={15} />
        <input
          id="place-search-input"
          value={query}
          placeholder="Search a place or paste a map link…"
          aria-label="Search for a place"
          onChange={(event) => {
            setQuery(event.target.value)
            setOpen(true)
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              submit()
            }
            if (event.key === 'Escape') setOpen(false)
          }}
        />
        {loading && <Loader2 size={15} className="spin" />}
        {!loading && query && (
          <button type="button" className="icon-ghost" onClick={() => setQuery('')} aria-label="Clear search">
            <X size={14} />
          </button>
        )}
      </div>
      {open && query.trim().length >= 2 && (
        <div className="search-results" role="listbox">
          {error && <div className="search-empty">{error}</div>}
          {!error && !loading && results.length === 0 && (
            <div className="search-empty">
              No match. Try “lat, lon”, or add a region.
            </div>
          )}
          {results.map((result) => (
            <button
              key={result.id}
              type="button"
              className="search-result"
              onClick={() => goTo(result.lat, result.lon, result.name)}
            >
              <MapPin size={15} />
              <span>
                <strong>{result.name}</strong>
                <small>{result.detail || result.label}</small>
              </span>
            </button>
          ))}
          {query.trim().match(/^\s*-?\d/) && (
            <button type="button" className="search-result search-result--coords" onClick={submit}>
              <Crosshair size={15} />
              <span>
                <strong>Use coordinates</strong>
                <small>{query}</small>
              </span>
            </button>
          )}
        </div>
      )}
      <div className="place-current">
        <div className="place-title-row">
          <input
            className="place-title-input"
            value={title}
            aria-label="Project name"
            onChange={(event) => setTitle(event.target.value)}
          />
          <span className="place-local">LOCAL</span>
        </div>
        <div className="place-coords">
          <Crosshair size={12} />
          <span>{latLonLabel(area.lat, area.lon)}</span>
          <button
            type="button"
            className="apple-maps-link"
            title="Open this area in Apple Maps"
            onClick={() => api().openInMaps(area.lat, area.lon, title)}
          >
            Apple Maps <ArrowUpRight size={10} />
          </button>
        </div>
      </div>
      <div className="height-source">
        <div className="height-source-head">
          <span>BUILDING HEIGHTS</span>
          <span className="height-source-badge">LiDAR + global</span>
        </div>
        <select
          className="height-source-select"
          value={settings.heightSource ?? 'auto'}
          onChange={(event) => setSettings({ ...settings, heightSource: event.target.value as typeof settings.heightSource }, true)}
          aria-label="Building height source"
        >
          <option value="auto">Auto — roofs: LiDAR / area: massing</option>
          <option value="osm">OpenStreetMap only</option>
          <option value="toronto">Toronto 3D Massing</option>
          <option value="microsoft">Microsoft global heights (experimental)</option>
          <option value="lidar">HRDEM LiDAR — Canada (experimental)</option>
        </select>
        <p>
          {settings.heightSource === 'osm'
            ? 'Uses OSM height and building:levels tags.'
            : settings.heightSource === 'toronto'
              ? 'Toronto uses City of Toronto LiDAR massing. First build downloads 78 MB; later builds use the local index.'
              : settings.heightSource === 'microsoft'
                ? 'Microsoft global heights. Coverage and tile size vary by region; the first build in a tile downloads its data and later builds use the local index.'
                : settings.heightSource === 'lidar'
                  ? 'Reads NRCan HRDEM 1 m DSM/DTM where coverage is available. Ground and roof heights come from LiDAR; reads are cached.'
                  : 'Auto prefers HRDEM LiDAR when Building mode is on with roof planes, so GTA subjects get measured roof shape. Area views keep Toronto 3D Massing in Toronto and HRDEM across the GTA, with OSM fallback.'}
        </p>
      </div>
      <div className="preset-row" aria-label="Canadian city presets">
        {PLACE_PRESETS.map((preset) => (
          <button
            type="button"
            key={preset.name}
            className="preset-chip"
            onClick={() => {
              setArea({ lat: preset.lat, lon: preset.lon, widthM: preset.width, depthM: preset.width, shape: preset.shape })
              setTitle(preset.name)
              requestFocus()
            }}
          >
            {preset.name}
          </button>
        ))}
      </div>
      <label className="landmark-picker">
        <span>GTA LANDMARK</span>
        <select
          defaultValue=""
          aria-label="GTA landmark preset"
          onChange={(event) => {
            const landmark = GTA_LANDMARKS.find((item) => item.name === event.target.value)
            if (!landmark) return
            setArea({ lat: landmark.lat, lon: landmark.lon, widthM: landmark.width, depthM: landmark.width, shape: 'rectangle' })
            setTitle(landmark.name)
            requestFocus()
            event.target.value = ''
          }}
        >
          <option value="">Choose a landmark…</option>
          {GTA_LANDMARKS.map((landmark) => (
            <option key={landmark.name} value={landmark.name}>
              {landmark.name}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}

function BedCard() {
  const { area, settings, setSettings, result } = useApp()
  const printer = printerFor(settings)
  const size = printSize(area, settings.scaleMmPerM)
  const height = result?.stats.printHeightMm
  const fits = fitsBed(area, settings, height)
  const modelW = Math.min(100, (size.width / printer.bedX) * 100)
  const modelD = Math.min(100, (size.depth / printer.bedY) * 100)
  const over = size.width > printer.bedX || size.depth > printer.bedY
  const marginX = printer.bedX - size.width
  const marginY = printer.bedY - size.depth

  return (
    <div className={`bed-card ${fits ? 'bed-card--fit' : 'bed-card--over'}`}>
      <div className="bed-graphic" aria-hidden="true">
        <div className="bed-plate" style={{ aspectRatio: `${printer.bedX} / ${printer.bedY}` }}>
          <div className="bed-model" style={{ width: `${modelW}%`, height: `${modelD}%` }} />
          <span className="bed-corner bed-corner--tl" />
          <span className="bed-corner bed-corner--tr" />
          <span className="bed-corner bed-corner--bl" />
          <span className="bed-corner bed-corner--br" />
        </div>
      </div>
      <div className="bed-copy">
        <div className="bed-status">
          {fits ? <Check size={14} /> : <TriangleAlert size={14} />}
          <strong>{fits ? 'Fits the bed' : over ? 'Larger than the bed' : 'Too tall for the printer'}</strong>
        </div>
        <p>
          {printer.maker} {printer.name} · {printer.bedX} × {printer.bedY} × {printer.bedZ} mm
          {!over && isFinite(marginX) && isFinite(marginY) && (
            <> · {Math.max(0, Math.round(Math.min(marginX, marginY)))} mm spare</>
          )}
        </p>
      </div>
      <button
        type="button"
        className="bed-fit-button"
        disabled={!over && fits}
        onClick={() => {
          const scale = fitScale(area, printer)
          setSettings({ ...settings, scaleMmPerM: Number(scale.toFixed(3)) })
        }}
      >
        Fit bed
      </button>
    </div>
  )
}

function LayerRow({
  layer,
  enabled,
  onToggle,
  icon,
  color
}: {
  layer: LayerKey
  enabled: boolean
  onToggle: (value: boolean) => void
  icon: ReactNode
  color: string
}) {
  const { setLayerColor, result } = useApp()
  const count = result?.layers.find((item) => item.key === layer)?.triangleCount
  return (
    <div className={`layer-row ${enabled ? '' : 'is-off'}`}>
      <label className="layer-swatch" style={{ background: color }} title={`Colour for ${LAYER_NAMES[layer]}`}>
        <input type="color" value={color} onChange={(event) => setLayerColor(layer, event.target.value)} />
      </label>
      <span className="layer-icon">{icon}</span>
      <span className="layer-name">
        {LAYER_NAMES[layer]}
        {count !== undefined && <small>{count.toLocaleString()} tris</small>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        aria-label={`Include ${LAYER_NAMES[layer]}`}
        className={`mini-switch ${enabled ? 'is-on' : ''}`}
        onClick={() => onToggle(!enabled)}
      >
        <span />
      </button>
    </div>
  )
}

function LayersSection() {
  const { settings, setSettings, palette, area, result } = useApp()
  const update = (next: Partial<typeof settings>) => setSettings({ ...settings, ...next })
  const buildingCount = result?.stats.buildings
  const treeCount = result?.stats.trees
  const roadCount = result?.stats.roads

  return (
    <Section
      index="04"
      title="Layers"
      icon={<Layers3 size={16} />}
      summary={`${[settings.buildings.enabled, settings.roads.enabled, settings.water.enabled, settings.parks.enabled, settings.trees.enabled].filter(Boolean).length} on`}
    >
      <div className="layer-list">
        <LayerRow
          layer="base"
          enabled={settings.terrain.enabled}
          onToggle={(value) =>
            update({ terrain: { ...settings.terrain, enabled: value } })
          }
          icon={<Ruler size={15} />}
          color={palette.colors.base}
        />
        <LayerRow
          layer="buildings"
          enabled={settings.buildings.enabled}
          onToggle={(value) => update({ buildings: { ...settings.buildings, enabled: value } })}
          icon={<Building2 size={15} />}
          color={palette.colors.buildings}
        />
        <LayerRow
          layer="roads"
          enabled={settings.roads.enabled}
          onToggle={(value) => update({ roads: { ...settings.roads, enabled: value } })}
          icon={<Waypoints size={15} />}
          color={palette.colors.roads}
        />
        <LayerRow
          layer="water"
          enabled={settings.water.enabled}
          onToggle={(value) => update({ water: { ...settings.water, enabled: value } })}
          icon={<Waves size={15} />}
          color={palette.colors.water}
        />
        <LayerRow
          layer="parks"
          enabled={settings.parks.enabled}
          onToggle={(value) => update({ parks: { ...settings.parks, enabled: value } })}
          icon={<Trees size={15} />}
          color={palette.colors.parks}
        />
        <LayerRow
          layer="trees"
          enabled={settings.trees.enabled}
          onToggle={(value) => update({ trees: { ...settings.trees, enabled: value } })}
          icon={<Trees size={15} />}
          color={palette.colors.trees}
        />
        <LayerRow
          layer="rail"
          enabled={settings.rail.enabled}
          onToggle={(value) => update({ rail: { ...settings.rail, enabled: value } })}
          icon={<Waypoints size={15} />}
          color={palette.colors.rail}
        />
      </div>
      <div className="layer-counts">
        {buildingCount !== undefined && <span>{buildingCount.toLocaleString()} buildings</span>}
        {roadCount !== undefined && <span>{roadCount.toLocaleString()} road runs</span>}
        {treeCount !== undefined && <span>{treeCount.toLocaleString()} trees</span>}
      </div>
      <details className="fine-details">
        <summary>Fine detail</summary>
        <div className="fine-grid">
          <SliderRow
            label="Terrain relief"
            value={settings.terrain.exaggeration}
            min={0}
            max={3}
            step={0.05}
            onChange={(value) => update({ terrain: { ...settings.terrain, exaggeration: value } })}
            format={(value) => `${value.toFixed(2)}×`}
          />
          <div className="field-block">
            <span className="field-label">Terrain resolution</span>
            <Segmented
              value={String(settings.terrain.resolution)}
              ariaLabel="Terrain resolution"
              options={[
                { value: '120', label: 'Draft' },
                { value: '220', label: 'Good' },
                { value: '320', label: 'High' }
              ]}
              onChange={(value) => update({ terrain: { ...settings.terrain, resolution: Number(value) } })}
            />
          </div>
          <SliderRow
            label="Building height"
            value={settings.buildings.heightScale}
            min={0.5}
            max={2.5}
            step={0.05}
            onChange={(value) => update({ buildings: { ...settings.buildings, heightScale: value } })}
            format={(value) => `${value.toFixed(2)}×`}
          />
          <Toggle
            label="Roof planes"
            description="LiDAR gable/hip/shed where reliable; hipped fallback"
            checked={settings.buildings.roofs}
            onChange={(value) => update({ buildings: { ...settings.buildings, roofs: value } })}
          />
          <SliderRow
            label="Base thickness"
            value={settings.base.thicknessMm}
            min={0.8}
            max={5}
            step={0.1}
            onChange={(value) => update({ base: { ...settings.base, thicknessMm: value } })}
            format={(value) => formatMm(value)}
          />
          <Toggle
            label="Border rim"
            description="A raised frame around the model"
            checked={settings.base.rim}
            onChange={(value) => update({ base: { ...settings.base, rim: value } })}
          />
          {settings.base.rim && (
            <SliderRow
              label="Rim height"
              value={settings.base.rimHeightMm}
              min={0.3}
              max={5}
              step={0.1}
              onChange={(value) => update({ base: { ...settings.base, rimHeightMm: value } })}
              format={(value) => formatMm(value)}
            />
          )}
          <Toggle
            label="Roads at true width"
            description="Otherwise streets keep a print-friendly width"
            checked={settings.roads.toScale}
            onChange={(value) => update({ roads: { ...settings.roads, toScale: value } })}
          />
          <Toggle
            label="Include footpaths"
            description="Paths, steps and cycleways"
            checked={settings.roads.includePaths}
            onChange={(value) => update({ roads: { ...settings.roads, includePaths: value } })}
          />
          <SliderRow
            label="Tree limit"
            value={settings.trees.maxTrees}
            min={0}
            max={15000}
            step={250}
            onChange={(value) => update({ trees: { ...settings.trees, maxTrees: value } })}
            format={(value) => value.toLocaleString()}
          />
        </div>
      </details>
      {area.widthM > 25000 && (
        <p className="inline-warning">
          <TriangleAlert size={13} /> Very large areas can take a while. Try 1–4 km across for a first model.
        </p>
      )}
    </Section>
  )
}

function PaletteSection() {
  const { palette, setPalette, setLayerColor } = useApp()
  return (
    <Section index="05" title="Filaments" icon={<PaletteIcon size={16} />} summary={palette.name}>
      <div className="theme-grid">
        {PALETTES.map((theme) => (
          <button
            key={theme.id}
            type="button"
            className={`theme-card ${palette.id === theme.id ? 'is-active' : ''}`}
            onClick={() => setPalette(theme)}
          >
            <span className="theme-swatches">
              {(['base', 'buildings', 'roads', 'water', 'parks'] as LayerKey[]).map((key) => (
                <span key={key} style={{ background: theme.colors[key] }} />
              ))}
            </span>
            <span className="theme-name">{theme.name}</span>
            <span className="theme-note">{theme.note}</span>
            {palette.id === theme.id && <Check size={13} className="theme-check" />}
          </button>
        ))}
      </div>
      <div className="swatch-row">
        {(['base', 'buildings', 'roads', 'water', 'parks', 'trees', 'rail'] as LayerKey[]).map((key) => (
          <label key={key} className="swatch" title={LAYER_NAMES[key]}>
            <span style={{ background: palette.colors[key] }} />
            <input type="color" value={palette.colors[key]} onChange={(event) => setLayerColor(key, event.target.value)} />
            <small>{LAYER_NAMES[key].split(' ')[0]}</small>
          </label>
        ))}
      </div>
      <p className="section-footnote">
        Colours are stored on each part for multicolour printing. Recolouring never needs a rebuild.
      </p>
    </Section>
  )
}

function OutputSection() {
  const { area, settings, setSettings } = useApp()
  const printer = printerFor(settings)
  const size = printSize(area, settings.scaleMmPerM)
  return (
    <Section index="03" title="Print & scale" icon={<Printer size={16} />} summary={`${Math.round(size.width)} mm`}>
      <div className="field-block">
        <label className="field-label" htmlFor="printer-select">
          Printer
        </label>
        <select
          id="printer-select"
          className="select"
          value={settings.printerId}
          onChange={(event) => setSettings({ ...settings, printerId: event.target.value }, false)}
        >
          {PRINTERS.map((printer) => (
            <option key={printer.id} value={printer.id}>
              {printer.maker} {printer.name}
            </option>
          ))}
        </select>
      </div>
      <div className="two-col">
        <NumberField
          label="Scale"
          value={settings.scaleMmPerM}
          min={0.02}
          max={1.5}
          step={0.005}
          unit="mm/m"
          onChange={(value) => setSettings({ ...settings, scaleMmPerM: value })}
        />
        <div className="readout">
          <span className="field-label">Ratio</span>
          <strong>{ratioFor(settings.scaleMmPerM)}</strong>
        </div>
      </div>
      <div className="print-readout">
        <div>
          <span>Printed footprint</span>
          <strong>
            {size.width.toFixed(1)} × {size.depth.toFixed(1)} mm
          </strong>
        </div>
        <div>
          <span>Ground area</span>
          <strong>{formatMeters(Math.max(area.widthM, area.depthM))}</strong>
        </div>
      </div>
      <BedCard />
    </Section>
  )
}

function AreaSection() {
  const { area, setArea, settings, setSettings, setView, requestFocus, scan, setScan, updateScan, pushToast, startScanAlignment } = useApp()
  const size = printSize(area, settings.scaleMmPerM)
  const circle = area.shape === 'circle'
  const subject = settings.subject ?? DEFAULT_SETTINGS.subject!
  const setSubject = (patch: Partial<typeof subject>, invalidate = true) =>
    setSettings({ ...settings, subject: { ...subject, ...patch } }, invalidate)

  const applyPreset = (preset: BuildingPreset) => {
    const next =
      preset === 'house'
        ? { width: 80, depth: 80, scope: 'building' as BuildingScope, margin: 0, scale: 2 }
        : preset === 'apartment'
          ? { width: 220, depth: 220, scope: 'lot' as BuildingScope, margin: 24, scale: 0.8 }
          : preset === 'civic'
            ? { width: 400, depth: 400, scope: 'block' as BuildingScope, margin: 0, scale: 0.5 }
            : null
    setSettings(
      {
        ...settings,
        ...(next ? { scaleMmPerM: next.scale } : {}),
        subject: { ...subject, mode: 'building', preset, ...(next ? { scope: next.scope, marginM: next.margin } : {}) }
      },
      true
    )
    if (next) {
      setArea({ shape: 'rectangle', widthM: next.width, depthM: next.depth })
      requestFocus()
    }
  }

  const setMode = (mode: 'area' | 'building') => {
    if (mode === 'building') {
      applyPreset(subject.preset === 'custom' ? 'house' : subject.preset)
    } else {
      setSubject({ mode })
    }
  }

  return (
    <Section
      index="02"
      title={subject.mode === 'building' ? 'Building' : 'Area'}
      icon={subject.mode === 'building' ? <Building2 size={16} /> : <Crosshair size={16} />}
      summary={subject.mode === 'building' ? BUILDING_PRESETS.find((preset) => preset.value === subject.preset)?.label : formatMeters(area.widthM)}
    >
      <Segmented
        value={subject.mode}
        ariaLabel="Selection mode"
        options={[
          { value: 'area' as const, label: 'Area' },
          { value: 'building' as const, label: 'Building' }
        ]}
        onChange={setMode}
      />
      <label className="roof-source-row">
        <span>ROOF GEOMETRY</span>
        <select
          value={settings.buildings.roofSource}
          onChange={(event) => setSettings({ ...settings, buildings: { ...settings.buildings, roofSource: event.target.value as 'simple' | 'roofer' } }, true)}
        >
          <option value="simple">Simple forms (local)</option>
          <option value="roofer">Roofer measured (server)</option>
        </select>
      </label>
      <p className="building-hint">
        {settings.buildings.roofSource === 'roofer'
          ? 'Sends HRDEM points and footprints to the local Roofer service. Measured roofs replace the boxes; simple forms are the fallback. GPL Roofer stays server-side.'
          : 'Uses the local flat/gable/hip fallback. Switch to Roofer for measured complex roofs on the selected area.'}
      </p>
      {subject.mode === 'building' && (
        <div className="building-subject">
          <div className="building-preset-grid">
            {BUILDING_PRESETS.map((preset) => (
              <button
                type="button"
                key={preset.value}
                className={`building-preset ${subject.preset === preset.value ? 'is-active' : ''}`}
                onClick={() => applyPreset(preset.value)}
              >
                <strong>{preset.label}</strong>
                <span>{preset.note}</span>
              </button>
            ))}
          </div>
          <div className="building-scope">
            <span className="field-label">Print scope</span>
            <Segmented
              value={subject.scope}
              ariaLabel="Building print scope"
              options={BUILDING_SCOPES}
              onChange={(scope) => setSubject({ scope })}
            />
          </div>
          {subject.scope === 'lot' && (
            <SliderRow
              label="Lot context"
              value={subject.marginM}
              min={0}
              max={60}
              step={1}
              onChange={(value) => setSubject({ marginM: value })}
              format={(value) => `${Math.round(value)} m`}
            />
          )}
          <div className="building-pick-row">
            <button
              type="button"
              className="text-button"
              onClick={() => {
                setView('map')
                window.dispatchEvent(new CustomEvent('cityprint:pick-building'))
              }}
            >
              Pick building on map
            </button>
            <span>then Generate</span>
          </div>
          {subject.buildingId ? (
            <div className="selected-building">
              <div>
                <span>Selected footprint</span>
                <strong>{subject.buildingLabel || subject.buildingId}</strong>
                <small>{subject.buildingKind || 'building'}</small>
              </div>
              <button
                type="button"
                className="text-button"
                onClick={() =>
                  setSubject({
                    buildingId: undefined,
                    buildingLabel: undefined,
                    buildingKind: undefined,
                    buildingRings: undefined
                  })
                }
              >
                Clear
              </button>
            </div>
          ) : (
            <p className="building-hint">
              No exact footprint selected. Generate will use the OSM building nearest the map centre.
            </p>
          )}
          <p className="building-hint">
            Type presets set a starting ground size and scale, not a guarantee of the building class. Picking stores the exact OSM footprint.
          </p>
          <div className="scan-panel">
            <div className="scan-panel-head">
              <span>LOCAL SCAN</span>
              <span>REFERENCE</span>
            </div>
            {scan ? (
              <>
                <div className="scan-file">
                  <div>
                    <strong>{scan.name}</strong>
                    <small>{scan.format.toUpperCase()} · reference overlay{scan.dimensions ? ` · ${scan.dimensions.x.toFixed(1)} × ${scan.dimensions.z.toFixed(1)} × ${scan.dimensions.y.toFixed(1)} units` : ''}</small>
                  </div>
                  <button type="button" className="icon-ghost" title="Remove scan" onClick={() => setScan(null)}>
                    <Trash2 size={13} />
                  </button>
                </div>
                <div className="scan-actions">
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => updateScan({ scale: settings.scaleMmPerM, rotationDeg: 0, offsetX: 0, offsetY: 0, offsetZ: 0 })}
                  >
                    Use print scale
                  </button>
                  <button
                    type="button"
                    className="text-button scan-fit"
                    disabled={!subject.buildingRings?.length || !scan.dimensions}
                    onClick={() => {
                    if (!scan.dimensions || !subject.buildingRings?.length) return
                    const frame = makeFrame(area.lat, area.lon)
                    let minX = Infinity
                    let maxX = -Infinity
                    let minY = Infinity
                    let maxY = -Infinity
                    for (const ring of subject.buildingRings) {
                      for (const [lon, lat] of ring) {
                        const [x, y] = projectLonLat(lon, lat, frame)
                        minX = Math.min(minX, x * settings.scaleMmPerM)
                        maxX = Math.max(maxX, x * settings.scaleMmPerM)
                        minY = Math.min(minY, y * settings.scaleMmPerM)
                        maxY = Math.max(maxY, y * settings.scaleMmPerM)
                      }
                    }
                    const width = Math.max(1, maxX - minX)
                    const depth = Math.max(1, maxY - minY)
                    const next = Math.min(width / Math.max(0.001, scan.dimensions.x), depth / Math.max(0.001, scan.dimensions.z)) * 0.98
                    updateScan({ scale: Math.max(0.01, Math.min(20, next)), offsetX: 0, offsetZ: 0 })
                  }}
                >
                    Fit bbox to footprint
                  </button>
                </div>
                <p className="scan-warning">
                  For property scans, use print scale. “Fit bbox” is for building-only scans.
                </p>
                <button
                  type="button"
                  className="text-button scan-align-start"
                  disabled={!scan.dimensions}
                  onClick={startScanAlignment}
                >
                  Two-point align
                </button>
                <SliderRow
                  label="Scan scale"
                  value={scan.scale}
                  min={0.05}
                  max={20}
                  step={0.05}
                  onChange={(value) => updateScan({ scale: value })}
                  format={(value) => `${value.toFixed(2)} mm/unit`}
                />
                <SliderRow
                  label="Rotation"
                  value={scan.rotationDeg}
                  min={-180}
                  max={180}
                  step={1}
                  onChange={(value) => updateScan({ rotationDeg: value })}
                  format={(value) => `${Math.round(value)}°`}
                />
                <div className="two-col area-fields">
                  <NumberField label="Offset X" value={scan.offsetX} min={-500} max={500} step={1} unit="mm" onChange={(value) => updateScan({ offsetX: value })} />
                  <NumberField label="Offset Z" value={scan.offsetZ} min={-500} max={500} step={1} unit="mm" onChange={(value) => updateScan({ offsetZ: value })} />
                </div>
                <div className="two-col area-fields">
                  <NumberField label="Lift" value={scan.offsetY} min={-100} max={200} step={0.5} unit="mm" onChange={(value) => updateScan({ offsetY: value })} />
                  <SliderRow label="Opacity" value={scan.opacity} min={0.1} max={1} step={0.05} onChange={(value) => updateScan({ opacity: value })} format={(value) => `${Math.round(value * 100)}%`} />
                </div>
                <Toggle label="Show scan" checked={scan.visible} onChange={(value) => updateScan({ visible: value })} />
              </>
            ) : (
              <button
                type="button"
                className="scan-import"
                onClick={async () => {
                  try {
                    const file = await api().openScanFile()
                    if (!file) return
                    setScan({
                      name: file.name,
                      path: file.path,
                      format: file.format,
                      data: file.data,
                      scale: settings.scaleMmPerM,
                      rotationDeg: 0,
                      offsetX: 0,
                      offsetY: 0,
                      offsetZ: 0,
                      opacity: 0.45,
                      visible: true
                    })
                    pushToast({ kind: 'info', title: 'Scan loaded', message: `${file.name} is a reference overlay; it is not in the printable export yet.` })
                  } catch (error) {
                    pushToast({ kind: 'error', title: 'Could not import scan', message: error instanceof Error ? error.message : 'File could not be read.' })
                  }
                }}
              >
                <Upload size={13} /> Import Polycam scan
                <span>GLB · OBJ · ZIP · PLY · STL</span>
              </button>
            )}
            <p className="scan-note">
              Reference only. Scale it from a known dimension, align it to the selected footprint, and keep it out of the printable mesh until a manifold repair is added.
            </p>
          </div>
        </div>
      )}
      <div className="building-ground-label field-label">{subject.mode === 'building' ? 'Ground shape' : 'Area shape'}</div>
      <Segmented
        value={area.shape}
        ariaLabel="Area shape"
        options={SHAPES}
        onChange={(shape) => {
          if (shape === 'circle') {
            const width = Math.max(area.widthM, area.depthM)
            setArea({ shape, widthM: width, depthM: width })
          } else {
            setArea({ shape })
          }
        }}
      />
      <div className="two-col area-fields">
        <NumberField
          label={circle ? 'Diameter' : 'Width'}
          value={area.widthM}
          min={50}
          max={60000}
          step={10}
          unit="m"
          onChange={(value) =>
            setArea(circle ? { widthM: value, depthM: value } : { widthM: value })
          }
        />
        <NumberField
          label={circle ? 'Diameter' : 'Depth'}
          value={circle ? area.widthM : area.depthM}
          min={50}
          max={60000}
          step={10}
          unit="m"
          disabled={circle}
          onChange={(value) =>
            setArea(circle ? { widthM: value, depthM: value } : { depthM: value })
          }
        />
      </div>
      <div className="slider-row">
        <div className="slider-head">
          <span className="field-label">Rotation</span>
          <span className="slider-value">{area.rotationDeg.toFixed(0)}°</span>
        </div>
        <div className="rotation-row">
          <input
            type="range"
            min={-180}
            max={180}
            step={1}
            value={area.rotationDeg}
            aria-label="Area rotation"
            onChange={(event) => setArea({ rotationDeg: Number(event.target.value) })}
          />
          <button type="button" className="icon-button" title="Point north" onClick={() => setArea({ rotationDeg: 0 })}>
            <RotateCcw size={14} />
          </button>
        </div>
      </div>
      {area.shape === 'rounded' && (
        <SliderRow
          label="Corner roundness"
          value={area.cornerRadiusPct}
          min={2}
          max={50}
          step={1}
          onChange={(value) => setArea({ cornerRadiusPct: value })}
          format={(value) => `${Math.round(value)}%`}
        />
      )}
      <div className="area-footer">
        <div className="area-stat">
          <span>Ground</span>
          <strong>{formatMeters(area.widthM)}</strong>
        </div>
        <div className="area-stat">
          <span>Print</span>
          <strong>{size.width.toFixed(1)} mm</strong>
        </div>
        <button type="button" className="text-button" onClick={() => setArea({ widthM: 1000, depthM: 1000, rotationDeg: 0 })}>
          Reset size
        </button>
      </div>
      <div className="area-size-presets">
        {[500, 1000, 2000, 5000].map((meters) => (
          <button
            type="button"
            key={meters}
            className={Math.abs(area.widthM - meters) < 1 ? 'is-active' : ''}
            onClick={() =>
              setArea({
                widthM: meters,
                depthM: meters,
                ...(area.shape === 'circle' ? {} : {})
              })
            }
          >
            {meters >= 1000 ? `${meters / 1000} km` : `${meters} m`}
          </button>
        ))}
      </div>
    </Section>
  )
}

export function Sidebar() {
  const {
    area,
    settings,
    palette,
    isGenerating,
    result,
    stale,
    progress,
    error,
    sourceMeta,
    setExportOpen,
    setAboutOpen
  } = useApp()
  const size = printSize(area, settings.scaleMmPerM)
  const printer = printerFor(settings)
  const fits = fitsBed(area, settings, result?.stats.printHeightMm)
  const buildLabel = isGenerating
    ? 'Building…'
    : result
      ? stale
        ? 'Update model'
        : 'Generate again'
      : 'Generate model'

  return (
    <aside className="sidebar">
      <div className="sidebar-scroll">
        <div className="sidebar-intro">
          <p className="eyebrow">Local city model studio</p>
          <h1>
            Make a city
            <br />
            you can <em>hold.</em>
          </h1>
          <p className="sidebar-lede">
            Search a place, choose a print size, and build a multicolour model from open map and elevation data — all on this Mac.
          </p>
        </div>

        <Section index="01" title="Place" icon={<MapPin size={16} />} summary={area.lat.toFixed(3)}>
          <PlaceSearch />
        </Section>

        <AreaSection />
        <OutputSection />

        <LayersSection />

        <PaletteSection />

        <div className="source-note">
          <div className="source-title">
            <span className="live-dot" /> Data sources
          </div>
          <p>
            Buildings, streets and parks from OpenStreetMap. Toronto heights from City of Toronto 3D Massing. Ground from Mapzen Terrarium on AWS. Everything is processed locally and cached for offline rebuilds.
          </p>
          <div className="source-links">
            <button type="button" onClick={() => setAboutOpen(true)}>
              About & data
            </button>
            <button type="button" onClick={() => api().openExternal('https://www.openstreetmap.org/copyright')}>
              OSM licence
            </button>
          </div>
          {sourceMeta.osmSource && (
            <p className="cache-note">
              Last map read: {sourceMeta.osmSource} {sourceMeta.osmCached ? '· from local cache' : '· fresh'}
            </p>
          )}
          {sourceMeta.massingSource && (
            <p className="cache-note">
              Heights: {sourceMeta.massingSource} · {sourceMeta.massingCount?.toLocaleString() ?? 0} candidates
              {sourceMeta.massingMatched ? ` · ${sourceMeta.massingMatched.toLocaleString()} matched` : ''}
              {sourceMeta.massingCached ? ' · local index' : ''}
            </p>
          )}
          {sourceMeta.lidarSource && (
            <p className="cache-note">
              Ground & roofs: {sourceMeta.lidarSource}
              {sourceMeta.lidarMatched ? ` · ${sourceMeta.lidarMatched.toLocaleString()} LiDAR roofs` : ''}
              {sourceMeta.lidarCached ? ' · cached grid' : ''}
            </p>
          )}
        </div>
      </div>

      <div className="sidebar-footer">
        {error && (
          <div className="sidebar-error" role="alert">
            <TriangleAlert size={14} />
            <span>{error}</span>
          </div>
        )}
        <div className="footer-meta">
          <div>
            <Printer size={13} />
            {printer.maker} {printer.name}
          </div>
          <div className={fits ? 'fit-ok' : 'fit-bad'}>
            {fits ? <Check size={13} /> : <TriangleAlert size={13} />}
            {size.width.toFixed(0)} × {size.depth.toFixed(0)} mm
          </div>
        </div>
        <div className="footer-actions">
          <button
            type="button"
            className={`generate-button ${result && stale ? 'is-stale' : ''}`}
            onClick={() => window.dispatchEvent(new CustomEvent('cityprint:generate'))}
            disabled={isGenerating}
          >
            {isGenerating ? <Loader2 size={16} className="spin" /> : <Sparkles size={16} />}
            <span>{buildLabel}</span>
            {!isGenerating && <Kbd>⌘↵</Kbd>}
          </button>
          <button
            type="button"
            className="export-button"
            disabled={!result}
            onClick={() => setExportOpen(true)}
            title="Export model"
          >
            <Download size={16} />
            <span>Export</span>
          </button>
        </div>
        {isGenerating && (
          <div className="footer-progress">
            <div style={{ width: `${progress.percent}%` }} />
          </div>
        )}
      </div>
    </aside>
  )
}
