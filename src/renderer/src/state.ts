import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { solveScanAlignment, type Point2 } from './lib/scanAlignment'
import {
  DEFAULT_AREA,
  DEFAULT_SETTINGS,
  PALETTES,
  type AreaSelection,
  type GenerateResult,
  type LayerKey,
  type ModelSettings,
  type Palette
} from '@shared/types'

export type MapStyle = 'streets' | 'satellite'
export type AppView = 'map' | 'model'
export type ToastKind = 'info' | 'success' | 'error'

export interface ProgressState {
  percent: number
  step: string
  detail: string
  steps: string[]
}

export interface ScanAsset {
  name: string
  path: string
  format: 'glb' | 'gltf' | 'obj' | 'ply' | 'stl'
  data: Uint8Array
  dimensions?: { x: number; y: number; z: number }
  scale: number
  rotationDeg: number
  offsetX: number
  offsetY: number
  offsetZ: number
  opacity: number
  visible: boolean
}

export interface ScanAlignmentState {
  step: 'scan' | 'map'
  scanPoints: Point2[]
  mapPoints: Point2[]
}

export interface Toast {
  id: number
  kind: ToastKind
  title: string
  message?: string
}

export interface SourceMeta {
  osmSource?: string
  osmCached?: boolean
  osmCount?: number
  terrainSource?: string
  terrainCached?: boolean
  fetchedAt?: string
  massingSource?: string
  massingCount?: number
  massingCached?: boolean
  massingMatched?: number
  lidarSource?: string
  lidarCached?: boolean
  lidarMatched?: number
}

interface AppState {
  title: string
  area: AreaSelection
  settings: ModelSettings
  palette: Palette
  mapStyle: MapStyle
  view: AppView
  focusRequest: number
  result: GenerateResult | null
  stale: boolean
  isGenerating: boolean
  progress: ProgressState
  error: string | null
  sourceMeta: SourceMeta
  scan: ScanAsset | null
  alignment: ScanAlignmentState | null
  layerVisibility: Record<LayerKey, boolean>
  exportOpen: boolean
  aboutOpen: boolean
  toasts: Toast[]
  setTitle: (title: string) => void
  setArea: (patch: Partial<AreaSelection>, invalidate?: boolean) => void
  setSettings: (settings: ModelSettings, invalidate?: boolean) => void
  setPalette: (palette: Palette) => void
  setLayerColor: (key: LayerKey, color: string) => void
  setMapStyle: (style: MapStyle) => void
  setView: (view: AppView) => void
  requestFocus: () => void
  setGenerating: (value: boolean) => void
  setProgress: (progress: Partial<ProgressState>) => void
  setError: (error: string | null) => void
  setSourceMeta: (meta: SourceMeta) => void
  setScan: (scan: ScanAsset | null) => void
  updateScan: (patch: Partial<ScanAsset>) => void
  startScanAlignment: () => void
  cancelScanAlignment: () => void
  addScanAlignmentPoint: (point: Point2) => void
  addMapAlignmentPoint: (point: Point2) => void
  setResult: (result: GenerateResult | null, stale?: boolean) => void
  toggleLayer: (key: LayerKey) => void
  setAllLayers: (visible: boolean) => void
  setExportOpen: (open: boolean) => void
  setAboutOpen: (open: boolean) => void
  pushToast: (toast: Omit<Toast, 'id'>) => void
  dismissToast: (id: number) => void
}

const defaultVisibility: Record<LayerKey, boolean> = {
  base: true,
  buildings: true,
  roads: true,
  water: true,
  parks: true,
  trees: true,
  rail: true
}

let toastId = 0

function normalizeResultColors(result: GenerateResult, palette: Palette): GenerateResult {
  return {
    ...result,
    layers: result.layers.map((layer) => ({ ...layer, color: palette.colors[layer.key] ?? layer.color }))
  }
}

export const useApp = create<AppState>()(
  persist(
    (set, get) => ({
      title: 'The Annex, Toronto, Ontario',
      area: DEFAULT_AREA,
      settings: DEFAULT_SETTINGS,
      palette: PALETTES[0],
      mapStyle: 'streets',
      view: 'map',
      focusRequest: 0,
      result: null,
      stale: false,
      isGenerating: false,
      progress: { percent: 0, step: '', detail: '', steps: [] },
      error: null,
      sourceMeta: {},
      scan: null,
      alignment: null,
      layerVisibility: defaultVisibility,
      exportOpen: false,
      aboutOpen: false,
      toasts: [],
      setTitle: (title) => set({ title }),
      setArea: (patch, invalidate = true) =>
        set((state) => {
          const movesCenter = patch.lat !== undefined || patch.lon !== undefined
          const subject = state.settings.subject
          const settings =
            movesCenter && subject?.buildingId
              ? {
                  ...state.settings,
                  subject: {
                    ...subject,
                    buildingId: undefined,
                    buildingLabel: undefined,
                    buildingKind: undefined,
                    buildingRings: undefined
                  }
                }
              : state.settings
          return {
            area: { ...state.area, ...patch },
            settings,
            stale: invalidate && state.result ? true : state.stale,
            view: state.result ? state.view : 'map'
          }
        }),
      setSettings: (settings, invalidate = true) =>
        set((state) => ({ settings, stale: invalidate && state.result ? true : state.stale })),
      setPalette: (palette) =>
        set((state) => ({ palette, result: state.result ? normalizeResultColors(state.result, palette) : null })),
      setLayerColor: (key, color) =>
        set((state) => {
          const palette = { ...state.palette, colors: { ...state.palette.colors, [key]: color } }
          return { palette, result: state.result ? normalizeResultColors(state.result, palette) : null }
        }),
      setMapStyle: (mapStyle) => set({ mapStyle }),
      setView: (view) => set({ view }),
      requestFocus: () => set((state) => ({ focusRequest: state.focusRequest + 1 })),
      setGenerating: (isGenerating) =>
        set({
          isGenerating,
          error: isGenerating ? null : get().error,
          progress: isGenerating ? { percent: 0, step: 'Starting', detail: 'Opening the map', steps: [] } : get().progress
        }),
      setProgress: (progress) =>
        set((state) => {
          const step = progress.step ?? state.progress.step
          const steps =
            step && step !== state.progress.step
              ? [...state.progress.steps, step].slice(-7)
              : state.progress.steps
          return { progress: { ...state.progress, ...progress, steps } }
        }),
      setError: (error) => set({ error, isGenerating: false, view: 'map' }),
      setSourceMeta: (sourceMeta) => set({ sourceMeta }),
      setScan: (scan) => set({ scan }),
      updateScan: (patch) => set((state) => ({ scan: state.scan ? { ...state.scan, ...patch } : null })),
      startScanAlignment: () => {
        const state = get()
        if (!state.scan) return
        state.setView('model')
        state.updateScan({ visible: true })
        set({ alignment: { step: 'scan', scanPoints: [], mapPoints: [] } })
        state.pushToast({ kind: 'info', title: 'Two-point align', message: 'Click two matching points on the scan, in order.' })
      },
      cancelScanAlignment: () => set({ alignment: null }),
      addScanAlignmentPoint: (point) => {
        const state = get()
        if (!state.alignment || state.alignment.step !== 'scan') return
        const scanPoints = [...state.alignment.scanPoints, point]
        if (scanPoints.length < 2) {
          set({ alignment: { ...state.alignment, scanPoints } })
          return
        }
        set({ alignment: { step: 'map', scanPoints, mapPoints: [] } })
        state.setView('map')
        state.pushToast({ kind: 'info', title: 'Now the map', message: 'Click the same two points on the map, in the same order.' })
      },
      addMapAlignmentPoint: (point) => {
        const state = get()
        if (!state.alignment || state.alignment.step !== 'map') return
        const mapPoints = [...state.alignment.mapPoints, point]
        if (mapPoints.length < 2) {
          set({ alignment: { ...state.alignment, mapPoints } })
          return
        }
        const transform = solveScanAlignment(state.alignment.scanPoints, mapPoints)
        if (!transform) {
          state.pushToast({ kind: 'error', title: 'Alignment failed', message: 'Pick two points that are farther apart and try again.' })
          set({ alignment: { ...state.alignment, mapPoints: [] } })
          return
        }
        state.updateScan(transform)
        set({ alignment: null })
        state.setView('model')
        state.pushToast({ kind: 'success', title: 'Scan aligned', message: 'Scale, rotation and position updated from two points.' })
      },
      setResult: (result, stale = false) =>
        set((state) => ({
          result,
          stale,
          view: result ? 'model' : 'map',
          layerVisibility: result
            ? result.layers.reduce(
                (acc, layer) => ({ ...acc, [layer.key]: true }),
                { ...defaultVisibility }
              )
            : state.layerVisibility,
          progress: result ? { ...state.progress, percent: 100 } : state.progress
        })),
      toggleLayer: (key) =>
        set((state) => ({ layerVisibility: { ...state.layerVisibility, [key]: !state.layerVisibility[key] } })),
      setAllLayers: (visible) =>
        set({
          layerVisibility: {
            base: visible,
            buildings: visible,
            roads: visible,
            water: visible,
            parks: visible,
            trees: visible,
            rail: visible
          }
        }),
      setExportOpen: (exportOpen) => set({ exportOpen }),
      setAboutOpen: (aboutOpen) => set({ aboutOpen }),
      pushToast: (toast) => {
        toastId += 1
        const id = toastId
        set((state) => ({ toasts: [...state.toasts.slice(-3), { ...toast, id }] }))
        setTimeout(() => {
          set((state) => ({ toasts: state.toasts.filter((item) => item.id !== id) }))
        }, 6200)
      },
      dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((item) => item.id !== id) }))
    }),
    {
      name: 'cityprint-studio-project-v1',
      partialize: (state) => ({
        title: state.title,
        area: state.area,
        settings: state.settings,
        palette: state.palette,
        mapStyle: state.mapStyle,
        view: state.view,
        layerVisibility: state.layerVisibility
      }),
      merge: (persisted, current) => {
        const stored = persisted as Partial<AppState> | undefined
        return {
          ...current,
          ...stored,
          area: { ...DEFAULT_AREA, ...(stored?.area ?? {}) },
          settings: {
            ...DEFAULT_SETTINGS,
            ...(stored?.settings ?? {}),
            terrain: { ...DEFAULT_SETTINGS.terrain, ...(stored?.settings?.terrain ?? {}) },
            base: { ...DEFAULT_SETTINGS.base, ...(stored?.settings?.base ?? {}) },
            buildings: { ...DEFAULT_SETTINGS.buildings, ...(stored?.settings?.buildings ?? {}) },
            roads: { ...DEFAULT_SETTINGS.roads, ...(stored?.settings?.roads ?? {}) },
            water: { ...DEFAULT_SETTINGS.water, ...(stored?.settings?.water ?? {}) },
            parks: { ...DEFAULT_SETTINGS.parks, ...(stored?.settings?.parks ?? {}) },
            trees: { ...DEFAULT_SETTINGS.trees, ...(stored?.settings?.trees ?? {}) },
            rail: { ...DEFAULT_SETTINGS.rail, ...(stored?.settings?.rail ?? {}) }
          },
          palette: stored?.palette?.colors ? stored.palette : PALETTES[0],
          layerVisibility: { ...defaultVisibility, ...(stored?.layerVisibility ?? {}) }
        }
      }
    }
  )
)
