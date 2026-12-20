import { useEffect, useMemo, useRef, useState } from 'react'
import maplibregl, { type Map as MapLibreMap, type GeoJSONSource } from 'maplibre-gl'
import { Crosshair, LocateFixed, Map as MapIcon, Move, RotateCw, Satellite, Maximize2 } from 'lucide-react'
import type { AreaSelection } from '@shared/types'
import { areaRingLonLat, areaRingMeters, makeFrame, pointInPolygon, projectLonLat, ringCentroid, rotateClockwise, unprojectPt } from '@/model/geo'
import { parseOsm, type BuildingFeature } from '@/model/parseOsm'
import { api } from '@/env'
import { formatMeters, printSize } from '@/lib/format'
import { mapStyle } from '@/lib/mapStyle'
import { useApp } from '@/state'

interface Handle {
  id: 'nw' | 'ne' | 'se' | 'sw' | 'rotate' | 'move'
  x: number
  y: number
  sx: number
  sy: number
}

interface DragState {
  kind: 'corner' | 'rotate' | 'move'
  startArea: AreaSelection
  startX: number
  startY: number
  sx: number
  sy: number
  mpp: number
  centerScreen: { x: number; y: number }
  startAngle: number
  rect: { left: number; top: number }
}

interface AreaFeature {
  type: 'Feature'
  properties: Record<string, never>
  geometry: { type: 'Polygon'; coordinates: number[][][] }
}

function areaFeature(area: AreaSelection): AreaFeature {
  const ring = areaRingLonLat(area).map((point) => [point.lon, point.lat])
  ring.push(ring[0])
  return {
    type: 'Feature',
    properties: {},
    geometry: { type: 'Polygon', coordinates: [ring] }
  }
}

function subjectFeature(rings: Array<Array<[number, number]>> | undefined) {
  if (!rings?.length) return { type: 'FeatureCollection' as const, features: [] }
  const coordinates = rings.map((ring) => {
    const points = ring.map(([lon, lat]) => [lon, lat])
    if (points.length && (points[0][0] !== points[points.length - 1][0] || points[0][1] !== points[points.length - 1][1])) {
      points.push([points[0][0], points[0][1]])
    }
    return points
  })
  return {
    type: 'Feature' as const,
    properties: {},
    geometry: { type: 'Polygon' as const, coordinates }
  }
}

function fitArea(map: MapLibreMap, area: AreaSelection) {
  const ring = areaRingLonLat(area)
  const lons = ring.map((p) => p.lon)
  const lats = ring.map((p) => p.lat)
  map.fitBounds(
    [
      [Math.min(...lons), Math.min(...lats)],
      [Math.max(...lons), Math.max(...lats)]
    ],
    { padding: { top: 100, bottom: 100, left: 100, right: 100 }, duration: 800, maxZoom: 16.5 }
  )
}

export function MapView() {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const [ready, setReady] = useState(false)
  const [handles, setHandles] = useState<Handle[]>([])
  const [hovered, setHovered] = useState<string | null>(null)
  const area = useApp((state) => state.area)
  const mapStyleId = useApp((state) => state.mapStyle)
  const setMapStyle = useApp((state) => state.setMapStyle)
  const setArea = useApp((state) => state.setArea)
  const requestFocus = useApp((state) => state.requestFocus)
  const buildingRings = useApp((state) => state.settings.subject?.buildingRings)
  const alignment = useApp((state) => state.alignment)
  const addMapAlignmentPoint = useApp((state) => state.addMapAlignmentPoint)
  const cancelScanAlignment = useApp((state) => state.cancelScanAlignment)

  useEffect(() => {
    const pick = () => {
      const map = mapRef.current
      if (!map) return
      map.getCanvas().style.cursor = 'crosshair'
      map.once('click', async (event) => {
        map.getCanvas().style.cursor = ''
        const lat = event.lngLat.lat
        const lon = event.lngLat.lng
        const dLat = 45 / 111320
        const dLon = 45 / (111320 * Math.max(0.05, Math.cos((lat * Math.PI) / 180)))
        const state = useApp.getState()
        state.pushToast({ kind: 'info', title: 'Finding building footprint…', message: 'Checking OpenStreetMap at the picked point' })
        try {
          const osm = await api().fetchOsm(
            { west: lon - dLon, south: lat - dLat, east: lon + dLon, north: lat + dLat },
            false
          )
          const miniArea: AreaSelection = {
            lat,
            lon,
            widthM: 100,
            depthM: 100,
            shape: 'rectangle',
            rotationDeg: 0,
            cornerRadiusPct: 0
          }
          const parsed = parseOsm(osm.elements, miniArea, 1)
          const pool = parsed.buildings.filter((building) => !building.tags['building:part'])
          const containing = pool.filter((building) => pointInPolygon([0, 0], building.rings))
          let building: BuildingFeature | undefined = containing[0]
          if (!building) {
            let bestDistance = Infinity
            for (const candidate of pool) {
              const centroid = ringCentroid(candidate.rings[0])
              const distance = Math.hypot(centroid[0], centroid[1])
              if (distance < bestDistance) {
                bestDistance = distance
                building = candidate
              }
            }
            if (!building || bestDistance > 15) building = undefined
          }
          if (!building) {
            state.pushToast({ kind: 'info', title: 'No building found', message: 'Click inside a mapped building footprint.' })
            return
          }
          const frame = makeFrame(lat, lon)
          const centroid = ringCentroid(building.rings[0])
          const center = unprojectPt(centroid, frame)
          const rings = building.rings.map((ring) =>
            ring.map(([x, y]) => {
              const point = unprojectPt([x, y], frame)
              return [point.lon, point.lat] as [number, number]
            })
          )
          const address = [building.tags['addr:housenumber'], building.tags['addr:street']].filter(Boolean).join(' ')
          const label = building.tags.name || address || `${building.kind} footprint`
          state.setArea({ lat: center.lat, lon: center.lon })
          const fresh = useApp.getState()
          const subject = fresh.settings.subject ?? {
            mode: 'building' as const,
            preset: 'house' as const,
            scope: 'lot' as const,
            marginM: 12
          }
          fresh.setSettings(
            {
              ...fresh.settings,
              subject: {
                ...subject,
                mode: 'building',
                buildingId: building.id,
                buildingLabel: label,
                buildingKind: building.kind,
                buildingRings: rings
              }
            },
            true
          )
          fresh.requestFocus()
          fresh.pushToast({ kind: 'success', title: 'Building selected', message: label })
        } catch (error) {
          state.pushToast({
            kind: 'error',
            title: 'Could not select building',
            message: error instanceof Error ? error.message : 'OpenStreetMap lookup failed.'
          })
        }
      })
    }
    window.addEventListener('cityprint:pick-building', pick)
    return () => window.removeEventListener('cityprint:pick-building', pick)
  }, [setArea])
  useEffect(() => {
    if (alignment?.step !== 'map' || !ready) return
    const map = mapRef.current
    if (!map) return
    const onClick = (event: maplibregl.MapMouseEvent) => {
      const state = useApp.getState()
      const frame = makeFrame(state.area.lat, state.area.lon)
      const [x, y] = projectLonLat(event.lngLat.lng, event.lngLat.lat, frame)
      addMapAlignmentPoint({ x: x * state.settings.scaleMmPerM, z: -y * state.settings.scaleMmPerM })
    }
    map.on('click', onClick)
    return () => { map.off('click', onClick) }
  }, [alignment?.step, ready, addMapAlignmentPoint])

  const focusRequest = useApp((state) => state.focusRequest)
  const view = useApp((state) => state.view)
  const scaleMmPerM = useApp((state) => state.settings.scaleMmPerM)
  const size = printSize(area, scaleMmPerM)
  const areaRef = useRef(area)
  const dragRef = useRef<DragState | null>(null)
  const frameRef = useRef<number | null>(null)
  const initialStyleRef = useRef(mapStyleId)
  const initialStyle = useMemo(() => mapStyle(mapStyleId), [])
  areaRef.current = area

  const scheduleHandles = () => {
    if (frameRef.current !== null) return
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = null
      computeHandles()
    })
  }

  const computeHandles = () => {
    const map = mapRef.current
    if (!map) return
    const current = areaRef.current
    const frame = makeFrame(current.lat, current.lon)
    const [lon, lat] = [current.lon, current.lat]
    const center = map.project([lon, lat])
    const points: Array<{ id: Handle['id']; x: number; y: number; sx: number; sy: number }> = []
    let corners: Array<{ id: Handle['id']; lx: number; ly: number; sx: number; sy: number }>
    if (current.shape === 'circle') {
      const r = current.widthM / 2 / Math.SQRT2
      corners = [
        { id: 'nw', lx: -r, ly: r, sx: -1, sy: 1 },
        { id: 'ne', lx: r, ly: r, sx: 1, sy: 1 },
        { id: 'se', lx: r, ly: -r, sx: 1, sy: -1 },
        { id: 'sw', lx: -r, ly: -r, sx: -1, sy: -1 }
      ]
    } else if (current.shape === 'hexagon') {
      const angle = (30 * Math.PI) / 180
      const hx = (current.widthM / 2) * Math.cos(angle)
      const hy = (current.depthM / 2) * Math.sin(angle)
      corners = [
        { id: 'nw', lx: -hx, ly: hy, sx: -1, sy: 1 },
        { id: 'ne', lx: hx, ly: hy, sx: 1, sy: 1 },
        { id: 'se', lx: hx, ly: -hy, sx: 1, sy: -1 },
        { id: 'sw', lx: -hx, ly: -hy, sx: -1, sy: -1 }
      ]
    } else {
      corners = [
        { id: 'nw', lx: -current.widthM / 2, ly: current.depthM / 2, sx: -1, sy: 1 },
        { id: 'ne', lx: current.widthM / 2, ly: current.depthM / 2, sx: 1, sy: 1 },
        { id: 'se', lx: current.widthM / 2, ly: -current.depthM / 2, sx: 1, sy: -1 },
        { id: 'sw', lx: -current.widthM / 2, ly: -current.depthM / 2, sx: -1, sy: -1 }
      ]
    }
    for (const corner of corners) {
      const rotated = rotateClockwise([corner.lx, corner.ly], current.rotationDeg)
      const point = unprojectPt([rotated[0], rotated[1]], frame)
      const projected = map.project([point.lon, point.lat])
      points.push({ id: corner.id, x: projected.x, y: projected.y, sx: corner.sx, sy: corner.sy })
    }
    const north = rotateClockwise([0, current.depthM / 2], current.rotationDeg)
    const northPoint = unprojectPt([north[0], north[1]], frame)
    const northProjected = map.project([northPoint.lon, northPoint.lat])
    const dx = northProjected.x - center.x
    const dy = northProjected.y - center.y
    const length = Math.hypot(dx, dy) || 1
    points.push({
      id: 'rotate',
      x: northProjected.x + (dx / length) * 30,
      y: northProjected.y + (dy / length) * 30,
      sx: 0,
      sy: 0
    })
    points.push({ id: 'move', x: center.x, y: center.y, sx: 0, sy: 0 })
    setHandles(points)
  }

  const ensureAreaLayers = () => {
    const map = mapRef.current
    if (!map) return
    if (!map.getSource('area')) {
      map.addSource('area', { type: 'geojson', data: areaFeature(areaRef.current) })
      map.addLayer({
        id: 'area-fill',
        type: 'fill',
        source: 'area',
        paint: { 'fill-color': '#e2542f', 'fill-opacity': 0.08 }
      })
      map.addLayer({
        id: 'area-halo',
        type: 'line',
        source: 'area',
        paint: { 'line-color': '#f7f3e9', 'line-width': 6, 'line-opacity': 0.85 }
      })
      map.addLayer({
        id: 'area-line',
        type: 'line',
        source: 'area',
        paint: { 'line-color': '#d64b28', 'line-width': 2 }
      })
    } else {
      ;(map.getSource('area') as GeoJSONSource).setData(areaFeature(areaRef.current))
    }
    if (!map.getSource('subject-building')) {
      map.addSource('subject-building', { type: 'geojson', data: subjectFeature(useApp.getState().settings.subject?.buildingRings) })
      map.addLayer({
        id: 'subject-building-fill',
        type: 'fill',
        source: 'subject-building',
        paint: { 'fill-color': '#2f7d61', 'fill-opacity': 0.18 }
      })
      map.addLayer({
        id: 'subject-building-line',
        type: 'line',
        source: 'subject-building',
        paint: { 'line-color': '#1f6b50', 'line-width': 2.5 }
      })
    } else {
      ;(map.getSource('subject-building') as GeoJSONSource).setData(subjectFeature(useApp.getState().settings.subject?.buildingRings))
    }
    scheduleHandles()
  }

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const source = map.getSource('subject-building') as GeoJSONSource | undefined
    if (source) source.setData(subjectFeature(buildingRings))
    else if (map.isStyleLoaded()) ensureAreaLayers()
  }, [buildingRings])

  useEffect(() => {
    if (!containerRef.current) return
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: initialStyle,
      center: [area.lon, area.lat],
      zoom: 14.2,
      minZoom: 2,
      maxZoom: 19,
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      doubleClickZoom: false
    })
    mapRef.current = map
    map.on('load', () => {
      setReady(true)
      ensureAreaLayers()
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
      map.addControl(new maplibregl.ScaleControl({ maxWidth: 110, unit: 'metric' }), 'bottom-left')
      map.addControl(
        new maplibregl.AttributionControl({
          compact: false,
          customAttribution: 'Map data © OpenStreetMap contributors'
        }),
        'bottom-right'
      )
      fitArea(map, areaRef.current)
    })
    map.on('style.load', ensureAreaLayers)
    map.on('move', scheduleHandles)
    map.on('resize', scheduleHandles)
    map.on('dblclick', (event) => {
      setArea({ lat: event.lngLat.lat, lon: event.lngLat.lng })
    })
    map.on('error', () => {
      // A single missing tile should not interrupt the studio.
    })
    return () => {
      map.remove()
      mapRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    const source = map.getSource('area') as GeoJSONSource | undefined
    source?.setData(areaFeature(area))
    computeHandles()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [area, ready])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    fitArea(map, area)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    if (initialStyleRef.current === mapStyleId) return
    map.setStyle(mapStyle(mapStyleId))
    // Style load will re-add the selection layers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapStyleId])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    map.resize()
  }, [view])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const onMove = (event: PointerEvent) => {
      const drag = dragRef.current
      if (!drag) return
      const dx = event.clientX - drag.startX
      const dy = event.clientY - drag.startY
      if (drag.kind === 'move') {
        const start = map.unproject([drag.centerScreen.x, drag.centerScreen.y])
        const now = map.unproject([drag.centerScreen.x + dx, drag.centerScreen.y + dy])
        setArea(
          {
            lat: drag.startArea.lat + (now.lat - start.lat),
            lon: drag.startArea.lon + (now.lng - start.lng)
          },
          true
        )
        return
      }
      if (drag.kind === 'rotate') {
        const angle = Math.atan2(event.clientY - drag.rect.top - drag.centerScreen.y, event.clientX - drag.rect.left - drag.centerScreen.x)
        let delta = ((angle - drag.startAngle) * 180) / Math.PI
        let next = drag.startArea.rotationDeg + delta
        if (event.shiftKey) next = Math.round(next / 15) * 15
        while (next > 180) next -= 360
        while (next < -180) next += 360
        setArea({ rotationDeg: Number(next.toFixed(2)) })
        return
      }
      const east = dx * drag.mpp
      const north = -dy * drag.mpp
      const [du, dv] = rotateClockwise([east, north], -drag.startArea.rotationDeg)
      const start = drag.startArea
      let newWidth = start.widthM + drag.sx * du
      let newDepth = start.depthM + drag.sy * dv
      newWidth = Math.max(50, Math.min(60000, newWidth))
      newDepth = Math.max(50, Math.min(60000, newDepth))
      if (start.shape === 'circle') {
        const average = (newWidth + newDepth) / 2
        newWidth = Math.max(50, Math.min(60000, average))
        newDepth = newWidth
      }
      const changeX = (newWidth - start.widthM) * drag.sx
      const changeY = (newDepth - start.depthM) * drag.sy
      const [centerEast, centerNorth] = rotateClockwise([changeX / 2, changeY / 2], start.rotationDeg)
      const frame = makeFrame(start.lat, start.lon)
      setArea({
        widthM: newWidth,
        depthM: newDepth,
        lat: start.lat + centerNorth / frame.mPerDegLat,
        lon: start.lon + centerEast / frame.mPerDegLon
      })
    }
    const onUp = () => {
      if (!dragRef.current) return
      dragRef.current = null
      document.body.classList.remove('is-dragging-area')
      map.dragPan.enable()
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const beginDrag = (event: React.PointerEvent, handle: Handle) => {
    const map = mapRef.current
    if (!map) return
    event.preventDefault()
    event.stopPropagation()
    const rect = containerRef.current!.getBoundingClientRect()
    const center = map.project([area.lon, area.lat])
    const pointerX = event.clientX - rect.left
    const pointerY = event.clientY - rect.top
    dragRef.current = {
      kind: handle.id === 'move' ? 'move' : handle.id === 'rotate' ? 'rotate' : 'corner',
      startArea: { ...area },
      startX: event.clientX,
      startY: event.clientY,
      sx: handle.sx,
      sy: handle.sy,
      mpp: (156543.03392 * Math.cos((area.lat * Math.PI) / 180)) / 2 ** map.getZoom(),
      centerScreen: { x: center.x, y: center.y },
      startAngle: Math.atan2(pointerY - center.y, pointerX - center.x),
      rect: { left: rect.left, top: rect.top }
    }
    map.dragPan.disable()
    document.body.classList.add('is-dragging-area')
  }

  return (
    <div className={`map-shell ${view === 'map' ? '' : 'is-hidden'}`}>
      <div ref={containerRef} className="map-canvas" />
      {alignment?.step === 'map' && (
        <div className="map-align-banner">
          <strong>Two-point align</strong>
          <span>Click the same two map points, in order · {alignment.mapPoints.length}/2</span>
          <button type="button" onClick={cancelScanAlignment}>Cancel</button>
        </div>
      )}
      {!ready && (
        <div className="map-loading">
          <span className="map-loading-mark">◎</span>
          Drawing the map…
        </div>
      )}
      <div className="map-top-left">
        <div className="map-style-switch">
          <button
            type="button"
            className={mapStyleId === 'streets' ? 'is-active' : ''}
            onClick={() => setMapStyle('streets')}
          >
            <MapIcon size={14} /> Streets
          </button>
          <button
            type="button"
            className={mapStyleId === 'satellite' ? 'is-active' : ''}
            onClick={() => setMapStyle('satellite')}
          >
            <Satellite size={14} /> Satellite
          </button>
        </div>
      </div>
      <div className="map-actions">
        <button type="button" className="map-action" title="Fit the selected area" onClick={() => mapRef.current && fitArea(mapRef.current, area)}>
          <Maximize2 size={16} />
        </button>
        <button type="button" className="map-action" title="Re-centre on the area" onClick={requestFocus}>
          <LocateFixed size={16} />
        </button>
      </div>
      <div className="map-tip">
        <Crosshair size={13} /> Drag a corner to resize · double-click the map to move the centre
      </div>
      <div className="map-readout">
        <span className="readout-dot" />
        <span>{formatMeters(area.widthM)} across</span>
        <span className="readout-divider" />
        <span>{size.width.toFixed(1)} mm print</span>
        <span className="readout-divider" />
        <span>{Math.round(area.rotationDeg)}°</span>
      </div>
      <div className="area-handles" aria-hidden={view !== 'map'}>
        {handles.map((handle) =>
          handle.id === 'rotate' ? (
            <button
              key={handle.id}
              type="button"
              className={`area-handle area-handle--rotate ${hovered === handle.id ? 'is-hover' : ''}`}
              style={{ left: handle.x, top: handle.y }}
              onPointerDown={(event) => beginDrag(event, handle)}
              onPointerEnter={() => setHovered(handle.id)}
              onPointerLeave={() => setHovered(null)}
              title="Rotate area"
            >
              <RotateCw size={13} />
            </button>
          ) : handle.id === 'move' ? (
            <button
              key={handle.id}
              type="button"
              className={`area-handle area-handle--move ${hovered === handle.id ? 'is-hover' : ''}`}
              style={{ left: handle.x, top: handle.y }}
              onPointerDown={(event) => beginDrag(event, handle)}
              onPointerEnter={() => setHovered(handle.id)}
              onPointerLeave={() => setHovered(null)}
              title="Move area"
            >
              <Move size={15} />
            </button>
          ) : (
            <button
              key={handle.id}
              type="button"
              className={`area-handle area-handle--corner ${hovered === handle.id ? 'is-hover' : ''}`}
              style={{ left: handle.x, top: handle.y }}
              onPointerDown={(event) => beginDrag(event, handle)}
              onPointerEnter={() => setHovered(handle.id)}
              onPointerLeave={() => setHovered(null)}
              aria-label={`Resize area from ${handle.id} corner`}
            />
          )
        )}
      </div>
    </div>
  )
}
