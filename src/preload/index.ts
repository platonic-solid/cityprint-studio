import { contextBridge, ipcRenderer } from 'electron'
import type { Bounds, CityprintApi, MassingProgress, SaveFileRequest } from '../shared/types'

const api: CityprintApi = {
  searchPlaces: (query) => ipcRenderer.invoke('places:search', query),
  reverseGeocode: (lat, lon) => ipcRenderer.invoke('places:reverse', lat, lon),
  fetchOsm: (bounds: Bounds, refresh = false) => ipcRenderer.invoke('data:osm', bounds, refresh),
  fetchTerrain: (bounds: Bounds, gridSize = 320, refresh = false) =>
    ipcRenderer.invoke('data:terrain', bounds, gridSize, refresh),
  fetchTorontoMassing: (bounds: Bounds) => ipcRenderer.invoke('data:massing-toronto', bounds),
  fetchMicrosoftMassing: (bounds: Bounds) => ipcRenderer.invoke('data:massing-microsoft', bounds),
  fetchLidarGrid: (bounds: Bounds) => ipcRenderer.invoke('data:lidar', bounds),
  onMassingProgress: (callback: (progress: MassingProgress) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, progress: MassingProgress) => callback(progress)
    ipcRenderer.on('data:massing-progress', listener)
    return () => ipcRenderer.removeListener('data:massing-progress', listener)
  },
  saveFile: (request: SaveFileRequest) => ipcRenderer.invoke('file:save', request),
  saveProject: (contents, suggestedName) => ipcRenderer.invoke('file:save-project', contents, suggestedName),
  openProject: () => ipcRenderer.invoke('file:open-project'),
  openExternal: (url) => ipcRenderer.invoke('app:open-external', url),
  openInMaps: (lat, lon, label) => ipcRenderer.invoke('app:open-maps', lat, lon, label),
  openScanFile: () => ipcRenderer.invoke('scan:open'),
  loadScanFile: (filePath: string) => ipcRenderer.invoke('scan:load', filePath),
  reconstructRoof: (request) => ipcRenderer.invoke('roof:reconstruct', request),
  appInfo: () => ipcRenderer.invoke('app:info')
}

contextBridge.exposeInMainWorld('cityprint', api)
