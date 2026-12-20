import { useCallback, useEffect, useRef } from 'react'
import { TopBar } from './components/TopBar'
import { Sidebar } from './components/Sidebar'
import { MapView } from './components/MapView'
import { Preview3D } from './components/Preview3D'
import { ExportDialog } from './components/ExportDialog'
import { AboutDialog } from './components/AboutDialog'
import { GenerationOverlay } from './components/GenerationOverlay'
import { Toasts } from './components/Toasts'
import { api } from './env'
import { areaBounds, expandBounds } from './model/geo'
import { heightProviderFor, massingSourceLabel } from './lib/heights'
import { generateInWorker } from './model/workerClient'
import { buildRooferRequest } from './model/rooferPoints'
import type { MeasuredRoof } from './model/generate'
import { useApp } from './state'

export default function App() {
  const generatingRef = useRef(false)
  const generateRef = useRef<() => Promise<void>>(async () => {})

  const generate = useCallback(async () => {
    if (generatingRef.current) return
    const state = useApp.getState()
    generatingRef.current = true
    state.setGenerating(true)
    state.setProgress({ percent: 2, step: 'Preparing the area', detail: 'Reading your selection', steps: [] })
    state.setError(null)

    try {
      const margin = Math.max(80, Math.min(400, Math.max(state.area.widthM, state.area.depthM) * 0.06))
      const bounds = areaBounds(state.area)
      const osmBounds = expandBounds(bounds, margin, state.area.lat)
      const terrainBounds = expandBounds(bounds, 45, state.area.lat)

      state.setProgress({
        percent: 5,
        step: 'Downloading map data',
        detail: `${(state.area.widthM / 1000).toFixed(2)} km across · OpenStreetMap`
      })

      const heightSource = state.settings.heightSource ?? 'auto'
      const preferRoofDetail = state.settings.subject?.mode === 'building' && state.settings.buildings.roofs
      const provider = heightProviderFor(heightSource, bounds, preferRoofDetail)
      const providerName = provider === 'microsoft' ? 'Microsoft' : provider === 'lidar' ? 'HRDEM LiDAR' : 'Toronto'
      const osmPromise = api().fetchOsm(osmBounds, false)
      const massingPromise =
        provider === 'toronto'
          ? api().fetchTorontoMassing(bounds)
              .then((result) => ({ ok: true as const, result }))
              .catch((error) => ({ ok: false as const, error: error instanceof Error ? error : new Error(`${providerName} height data failed.`) }))
          : provider === 'microsoft'
            ? api().fetchMicrosoftMassing(bounds)
                .then((result) => ({ ok: true as const, result }))
                .catch((error) => ({ ok: false as const, error: error instanceof Error ? error : new Error(`${providerName} height data failed.`) }))
            : Promise.resolve(null)
      const lidarPromise =
        provider === 'lidar'
          ? api().fetchLidarGrid(bounds)
              .then((result) => ({ ok: true as const, result }))
              .catch((error) => ({ ok: false as const, error: error instanceof Error ? error : new Error('HRDEM LiDAR read failed.') }))
          : Promise.resolve(null)
      const terrainPromise = api()
        .fetchTerrain(terrainBounds, 320, false)
        .then((data) => ({ data, error: null as Error | null }))
        .catch((error) => ({ data: null, error: error instanceof Error ? error : new Error('Elevation data failed.') }))
      const [osm, terrainResult, massingOutcome, lidarOutcome] = await Promise.all([osmPromise, terrainPromise, massingPromise, lidarPromise])
      let massing = null
      let lidar = null
      if (massingOutcome) {
        if (massingOutcome.ok) {
          massing = massingOutcome.result
          if (!massing.skipped && massing.count === 0) {
            state.pushToast({ kind: 'info', title: `No ${providerName} heights here`, message: `${providerName} height data does not cover this area; OpenStreetMap heights will be used.` })
          }
        } else {
          state.pushToast({ kind: 'info', title: 'Using OpenStreetMap heights', message: massingOutcome.error.message })
        }
      }
      if (lidarOutcome) {
        if (lidarOutcome.ok) {
          lidar = lidarOutcome.result
          if (lidar.skipped || !lidar.grid) {
            state.pushToast({ kind: 'info', title: 'HRDEM LiDAR unavailable here', message: 'This prototype covers the TRCA/GTA 2023 dataset; OpenStreetMap heights and Terrarium ground will be used.' })
          }
        } else {
          state.pushToast({ kind: 'info', title: 'Using OSM heights and Terrarium ground', message: lidarOutcome.error.message })
        }
      }
      let terrain = terrainResult.data
      let terrainError = terrainResult.error
      if (lidar?.grid) {
        const grid = lidar.grid
        terrain = {
          west: grid.west,
          south: grid.south,
          east: grid.east,
          north: grid.north,
          cols: grid.cols,
          rows: grid.rows,
          elevations: grid.dtm,
          zoom: 0,
          source: grid.source.replace('DSM/DTM', 'DTM'),
          cached: grid.cached
        }
        terrainError = null
      }

      state.setSourceMeta({
        osmSource: osm.source,
        osmCached: osm.cached,
        osmCount: osm.elements.length,
        terrainSource: terrain?.source,
        terrainCached: terrain?.cached,
        fetchedAt: osm.fetchedAt,
        massingSource: massingSourceLabel(massing?.source),
        massingCount: massing?.count,
        massingCached: massing?.cached,
        lidarSource: lidar?.grid?.source,
        lidarCached: lidar?.grid?.cached
      })

      state.setProgress({
        percent: 18,
        step: 'Reading elevation',
        detail: terrainError
          ? 'Elevation unavailable — building a flat base'
          : `${terrain?.source ?? 'Terrain tiles'}`
      })

      if (terrainError) {
        state.pushToast({
          kind: 'info',
          title: 'Building on a flat base',
          message: terrainError.message
        })
      }

      let measuredRoofs: MeasuredRoof[] = []
      if (state.settings.buildings.roofSource === 'roofer') {
        if (!lidar?.grid) {
          state.pushToast({ kind: 'info', title: 'Roofer needs HRDEM', message: 'Measured roofs require HRDEM LiDAR coverage. Using simple roof forms.' })
        } else {
          state.setProgress({ percent: 19, step: 'Reconstructing roofs', detail: 'Sending footprints and HRDEM points to Roofer' })
          try {
            const rooferInput = buildRooferRequest(state.area, state.settings, osm.elements, lidar.grid, state.settings.scaleMmPerM)
            if (!rooferInput) {
              state.pushToast({ kind: 'info', title: 'Roofer input too large', message: 'This area has too many buildings or too little LiDAR for a measured roof pass. Using simple forms.' })
            } else {
              const accept = (building: NonNullable<Awaited<ReturnType<typeof api>>['reconstructRoof']> extends never ? never : any): MeasuredRoof | null => {
                const anchor = rooferInput.anchors[building.id]
                if (!anchor) return null
                const stats = building.stats
                if (stats?.success === false) return null
                if ((stats?.rmse ?? 0) > (stats?.rmse === undefined || stats?.rmse === null ? 0 : 1.5)) return null
                if ((stats?.roofPlanes ?? building.roofPlanes) > 30) return null
                const maxHeight = rooferInput.maxHeights[building.id]
                const zs = building.vertices.map((vertex: [number, number, number]) => vertex[2])
                const actualMin = Math.min(...zs)
                const actualMax = Math.max(...zs)
                const ground = stats?.ground ?? actualMin
                if (actualMin < ground - 1) return null
                if (maxHeight && actualMax - ground > maxHeight * 1.25) return null
                return {
                  id: building.id,
                  vertices: building.vertices,
                  triangles: building.triangles,
                  anchor,
                  ground,
                  roofPlanes: building.roofPlanes
                }
              }
              const collect = (response: Awaited<ReturnType<typeof api>> extends never ? never : any) => {
                const accepted: MeasuredRoof[] = []
                const rejected: string[] = []
                for (const building of response.buildings ?? []) {
                  const mesh = accept(building)
                  if (mesh) accepted.push(mesh)
                  else rejected.push(building.id)
                }
                return { accepted, rejected }
              }
              const primaryLod = state.settings.subject?.mode === 'area' ? '13' : '22'
              const first = await api().reconstructRoof({ ...rooferInput.request, lod: primaryLod })
              if (first.ok) {
                const firstPass = collect(first)
                measuredRoofs = firstPass.accepted
                if (firstPass.rejected.length && primaryLod === '22') {
                  state.setProgress({ percent: 20, step: 'Reconstructing roofs', detail: `LoD1.3 fallback for ${firstPass.rejected.length} buildings` })
                  const retryFootprints = rooferInput.request.footprints.filter((footprint) => firstPass.rejected.includes(footprint.id))
                  const retry = await api().reconstructRoof({ ...rooferInput.request, footprints: retryFootprints, lod: '13' })
                  if (retry.ok) {
                    const secondPass = collect(retry)
                    const seen = new Set(measuredRoofs.map((mesh) => mesh.id))
                    for (const mesh of secondPass.accepted) if (!seen.has(mesh.id)) measuredRoofs.push(mesh)
                  }
                }
                if (measuredRoofs.length) {
                  const planes = measuredRoofs.reduce((sum, mesh) => sum + mesh.roofPlanes, 0)
                  state.pushToast({ kind: 'success', title: 'Measured roofs ready', message: `${measuredRoofs.length.toLocaleString()} Roofer roofs · ${planes.toLocaleString()} roof planes` })
                } else {
                  state.pushToast({ kind: 'info', title: 'Roofer roofs rejected', message: 'No measured roof passed the quality gate. Using simple forms.' })
                }
              } else {
                state.pushToast({ kind: 'info', title: 'Roofer unavailable', message: `${first.error ?? 'No measured roofs returned.'} Using simple roof forms.` })
              }
            }
          } catch (error) {
            state.pushToast({ kind: 'info', title: 'Roofer failed', message: `${error instanceof Error ? error.message : 'The roof service failed.'} Using simple roof forms.` })
          }
        }
      }

      const result = await generateInWorker(
        {
          area: state.area,
          settings: state.settings,
          palette: useApp.getState().palette,
          elements: osm.elements,
          terrain,
          title: state.title,
          terrainSource: terrain?.source,
          massing: massing?.points,
          massingSource: massing?.source === 'microsoft-buildings' ? 'microsoft-buildings' : massing?.source === 'toronto-3d-massing' ? 'toronto-3d-massing' : undefined,
          massingAttribution: massing?.attribution,
          lidar: lidar?.grid ?? undefined,
          lidarAttribution: lidar?.attribution,
          measuredRoofs
        },
        (progress) => {
          useApp.getState().setProgress({
            percent: 22 + Math.min(100, progress.percent) * 0.76,
            step: progress.step,
            detail: progress.detail
          })
        }
      )

      const current = useApp.getState()
      current.setResult(result)
      current.setSourceMeta({ ...current.sourceMeta, massingMatched: result.stats.massingBuildings, lidarMatched: result.stats.lidarBuildings })
      current.setProgress({ percent: 100, step: 'Done', detail: 'Your model is ready' })
      current.pushToast({
        kind: 'success',
        title: 'City built',
        message: `${result.stats.buildings.toLocaleString()} ${result.stats.buildings === 1 ? 'building' : 'buildings'}${result.stats.buildingParts ? ` · ${result.stats.buildingParts.toLocaleString()} parts` : ''} · ${result.stats.lidarBuildings ? `${result.stats.lidarBuildings.toLocaleString()} LiDAR roofs · ` : result.stats.massingBuildings ? `${result.stats.massingBuildings.toLocaleString()} measured heights · ` : ''}${result.stats.measuredRoofs ? `${result.stats.measuredRoofs.toLocaleString()} Roofer roofs · ` : ''}${result.stats.roofPlanes ? `${result.stats.roofPlanes.toLocaleString()} roof planes · ` : ''}${result.stats.triangles.toLocaleString()} triangles`
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'The model could not be built.'
      const current = useApp.getState()
      current.setError(message.split('\n')[0])
      current.pushToast({ kind: 'error', title: 'Generation failed', message })
    } finally {
      generatingRef.current = false
      useApp.getState().setGenerating(false)
    }
  }, [])

  generateRef.current = generate

  useEffect(() => {
    return api().onMassingProgress((progress) => {
      const current = useApp.getState()
      if (!current.isGenerating) return
      const label = progress.provider === 'microsoft' ? 'Microsoft heights' : progress.provider === 'lidar' ? 'HRDEM LiDAR' : 'Toronto heights'
      if (progress.phase === 'download') {
        current.setProgress({
          percent: 8,
          step: `Downloading ${label}`,
          detail: progress.message ?? 'One-time building height download'
        })
      } else if (progress.phase === 'index') {
        current.setProgress({ percent: 12, step: `Reading ${label}`, detail: progress.message ?? 'Building the local height index' })
      } else {
        current.setProgress({ percent: 14, step: `${label} ready`, detail: progress.message ?? 'Measured building heights loaded' })
      }
    })
  }, [])

  useEffect(() => {
    document.documentElement.dataset.started = 'true'
    const app = useApp.getState()
    if (app.title === 'The Annex, Toronto, Ontario') {
      api()
        .reverseGeocode(app.area.lat, app.area.lon)
        .then((label) => {
          if (label && useApp.getState().title === 'The Annex, Toronto, Ontario') useApp.getState().setTitle(label)
        })
        .catch(() => {})
    }

    const onGenerate = () => {
      void generateRef.current()
    }
    window.addEventListener('cityprint:generate', onGenerate)
    window.__cityprintCapture = async () => {
      if (!useApp.getState().result) await generateRef.current()
      return true
    }
    window.__cityprintExportTest = async () => {
      const current = useApp.getState()
      if (!current.result) return 'no result'
      const [{ build3mf }, { buildStlBundle }, { buildGlb }] = await Promise.all([
        import('./exporters/threeMf'),
        import('./exporters/stl'),
        import('./exporters/glb')
      ])
      const mf = build3mf(current.result)
      const zip = buildStlBundle(current.result)
      const glb = await buildGlb(current.result)
      return JSON.stringify({ mf: mf.length, zip: zip.length, glb: glb.length, magic: String.fromCharCode(...glb.slice(0, 4)) })
    }

    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const typing = target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
        event.preventDefault()
        void generateRef.current()
        return
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'e') {
        const current = useApp.getState()
        if (current.result) {
          event.preventDefault()
          current.setExportOpen(true)
        }
        return
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        window.dispatchEvent(new CustomEvent('cityprint:save-project'))
        return
      }
      if (typing || event.metaKey || event.ctrlKey || event.altKey) return
      if (event.key.toLowerCase() === 'm') useApp.getState().setView('map')
      if (event.key === '3') useApp.getState().setView('model')
      if (event.key === '/') {
        event.preventDefault()
        document.getElementById('place-search-input')?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('cityprint:generate', onGenerate)
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  const title = useApp((state) => state.title)
  useEffect(() => {
    document.title = title ? `${title} — Cityprint Studio` : 'Cityprint Studio'
  }, [title])

  return (
    <div className="app-shell">
      <TopBar />
      <div className="app-body">
        <Sidebar />
        <main className="stage">
          <MapView />
          <Preview3D />
          <GenerationOverlay />
        </main>
      </div>
      <ExportDialog />
      <AboutDialog />
      <Toasts />
    </div>
  )
}
