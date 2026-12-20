import type { AppInfo, AreaSelection, CityprintApi, GenerateResult, LayerKey, ModelSettings, Palette, PlaceResult } from '@shared/types'

declare global {
  interface Window {
    cityprint?: CityprintApi
    __cityprintCapture?: () => Promise<unknown>
    __cityprintExportTest?: () => Promise<string>
    __cityprintInfo?: AppInfo
  }
}

export const api = (): CityprintApi => {
  if (!window.cityprint) {
    throw new Error('Cityprint Studio must run inside its desktop window.')
  }
  return window.cityprint
}

export type { AreaSelection, GenerateResult, LayerKey, ModelSettings, Palette, PlaceResult }
