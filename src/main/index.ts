import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, shell } from 'electron'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { unzipSync } from 'fflate'
import { configureRuntime, getCacheRoot } from './services/runtime'
import { registerTileScheme, handleTileProtocol } from './services/tiles'
import { fetchOsm } from './services/overpass'
import { fetchTerrain } from './services/terrain'
import { fetchTorontoMassing } from './services/torontoMassing'
import { fetchMicrosoftMassing } from './services/microsoftMassing'
import { fetchLidarGrid } from './services/lidar'
import { reverseGeocode, searchPlaces } from './services/geocode'
import type { Bounds, RooferRequest, RooferResponse, SaveFileRequest, ScanFile, ScanFormat } from '../shared/types'

const isDev = !app.isPackaged
// Automated captures can run the real app without ever putting a window on
// screen or stealing focus. This is testing-only; normal launches show it.
const headless = process.env.CITYPRINT_HIDDEN === '1' || process.argv.includes('--hidden')
if (headless) {
  // Keep the hidden capture renderer awake; a normal minimized app keeps
  // Chromium's default background throttling and stays cheap.
  app.commandLine.appendSwitch('disable-renderer-backgrounding')
  app.commandLine.appendSwitch('disable-background-timer-throttling')
}
const captureDir = process.env.CITYPRINT_CAPTURE_DIR
let mainWindow: BrowserWindow | null = null

const userDataOverride = process.env.CITYPRINT_USER_DATA
if (userDataOverride) {
  app.setPath('userData', userDataOverride)
}
configureRuntime({ cacheDir: join(app.getPath('userData'), 'cache'), version: app.getVersion() })
registerTileScheme()

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: 1120,
    minHeight: 720,
    show: false,
    title: 'Cityprint Studio',
    backgroundColor: '#f3efe6',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 18, y: 20 },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: !headless
    }
  })

  window.once('ready-to-show', () => {
    if (!headless) window.show()
  })

  if (isDev && process.env.ELECTRON_RENDERER_URL) {
    void window.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'))
  }

  window.webContents.on('did-fail-load', (_event, code, description) => {
    console.error(`Renderer failed to load (${code}): ${description}`)
  })

  if (isDev) {
    window.webContents.on('console-message', (_event, level, message, line, sourceId) => {
      if (level >= 1) console.log(`[renderer] ${message} (${sourceId}:${line})`)
    })
  }

  // A first paint can be slow when the GPU is initialising MapLibre. Do not
  // leave the only window hidden indefinitely; show it as soon as it exists.
  if (!headless) {
    setTimeout(() => {
      if (!window.isDestroyed() && !window.isVisible()) window.show()
    }, 700)
  } else {
    app.dock?.hide()
  }

  if (captureDir) scheduleCapture(window)
  return window
}

function createApplicationMenu(): void {
  const isMac = process.platform === 'darwin'
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' as const },
              { type: 'separator' as const },
              { role: 'services' as const },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              { role: 'quit' as const }
            ]
          }
        ]
      : []),
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' }
      ]
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        ...(isDev ? [{ role: 'toggleDevTools' as const }] : []),
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    },
    {
      label: 'Window',
      submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'front' }]
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'OpenStreetMap attribution',
          click: () => shell.openExternal('https://www.openstreetmap.org/copyright')
        },
        {
          label: 'Terrain data (AWS Open Data)',
          click: () => shell.openExternal('https://registry.opendata.aws/terrain-tiles/')
        },
        {
          label: 'Cityprint Studio help',
          click: () => shell.openExternal('https://github.com/platonic-solid/cityprint-studio#readme')
        }
      ]
    }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

async function readScanPath(file: string): Promise<ScanFile | null> {
  const lower = file.toLowerCase()
  if (lower.endsWith('.zip')) {
    const buffer = await readFile(file)
    if (buffer.length > 250 * 1024 * 1024) throw new Error('The scan archive is larger than 250 MB.')
    const entries = unzipSync(new Uint8Array(buffer))
    const names = Object.keys(entries).filter((name) => /\.(obj|glb|gltf|ply|stl)$/i.test(name))
    if (!names.length) throw new Error('The ZIP does not contain a supported mesh.')
    const preferred = names.find((name) => name.toLowerCase().endsWith('.obj')) ?? names.sort((a, b) => entries[b].length - entries[a].length)[0]
    const extension = extname(preferred).slice(1).toLowerCase() as ScanFormat
    return {
      name: `${basename(file)} → ${basename(preferred)}`,
      path: file,
      format: extension,
      data: entries[preferred]
    }
  }
  const extension = extname(file).slice(1).toLowerCase()
  if (!['glb', 'gltf', 'obj', 'ply', 'stl'].includes(extension)) return null
  const buffer = await readFile(file)
  if (buffer.length > 250 * 1024 * 1024) throw new Error('The scan is larger than 250 MB.')
  return { name: basename(file), path: file, format: extension as ScanFormat, data: new Uint8Array(buffer) }
}

function registerIpc(): void {
  ipcMain.handle('places:search', async (_event, query: string) => searchPlaces(query))
  ipcMain.handle('places:reverse', async (_event, lat: number, lon: number) => reverseGeocode(lat, lon))
  ipcMain.handle('data:osm', async (_event, bounds: Bounds, refresh = false) => fetchOsm(bounds, { refresh }))
  ipcMain.handle('data:terrain', async (_event, bounds: Bounds, gridSize = 320, refresh = false) =>
    fetchTerrain(bounds, gridSize, refresh)
  )
  ipcMain.handle('data:massing-toronto', async (event, bounds: Bounds) =>
    fetchTorontoMassing(bounds, {
      onProgress: (progress) => event.sender.send('data:massing-progress', progress)
    })
  )
  ipcMain.handle('data:massing-microsoft', async (event, bounds: Bounds) =>
    fetchMicrosoftMassing(bounds, {
      onProgress: (progress) => event.sender.send('data:massing-progress', progress)
    })
  )
  ipcMain.handle('data:lidar', async (event, bounds: Bounds) =>
    fetchLidarGrid(bounds, {
      onProgress: (progress) => event.sender.send('data:massing-progress', progress)
    })
  )
  ipcMain.handle('file:save', async (_event, request: SaveFileRequest) => {
    const options = {
      title: 'Export model',
      defaultPath: join(app.getPath('downloads'), request.defaultName),
      filters: request.filters
    }
    const result = mainWindow ? await dialog.showSaveDialog(mainWindow, options) : await dialog.showSaveDialog(options)
    if (result.canceled || !result.filePath) return { saved: false }
    await writeFile(result.filePath, Buffer.from(request.data))
    return { saved: true, path: result.filePath }
  })
  ipcMain.handle('file:save-project', async (_event, contents: string, suggestedName: string) => {
    const options = {
      title: 'Save Cityprint project',
      defaultPath: join(app.getPath('documents'), suggestedName),
      filters: [{ name: 'Cityprint project', extensions: ['cityprint'] }]
    }
    const result = mainWindow ? await dialog.showSaveDialog(mainWindow, options) : await dialog.showSaveDialog(options)
    if (result.canceled || !result.filePath) return { saved: false }
    await writeFile(result.filePath, contents, 'utf8')
    return { saved: true, path: result.filePath }
  })
  ipcMain.handle('file:open-project', async () => {
    const options: Electron.OpenDialogOptions = {
      title: 'Open Cityprint project',
      filters: [{ name: 'Cityprint project', extensions: ['cityprint'] }],
      properties: ['openFile']
    }
    const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options)
    if (result.canceled || !result.filePaths[0]) return null
    const file = result.filePaths[0]
    return { path: file, contents: await readFile(file, 'utf8') }
  })
  ipcMain.handle('scan:open', async (): Promise<ScanFile | null> => {
    const configured = process.env.CITYPRINT_SCAN_FILE
    let file = configured || ''
    if (!file) {
      const options = {
        title: 'Import a local scan',
        properties: ['openFile' as const],
        filters: [
          { name: '3D meshes', extensions: ['glb', 'gltf', 'obj', 'ply', 'stl', 'zip'] },
          { name: 'glTF', extensions: ['glb', 'gltf'] },
          { name: 'Wavefront OBJ', extensions: ['obj'] },
          { name: 'Polycam ZIP', extensions: ['zip'] },
          { name: 'PLY', extensions: ['ply'] },
          { name: 'STL', extensions: ['stl'] }
        ]
      }
      const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options)
      if (result.canceled || !result.filePaths[0]) return null
      file = result.filePaths[0]
    }
    return readScanPath(file)
  })
  ipcMain.handle('scan:load', async (_event, filePath: string): Promise<ScanFile | null> => {
    if (!filePath) return null
    return readScanPath(filePath)
  })
  ipcMain.handle('roof:reconstruct', async (_event, request: RooferRequest): Promise<RooferResponse> => {
    const url = process.env.CITYPRINT_ROOFER_URL ?? 'http://127.0.0.1:8765/reconstruct'
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
        signal: AbortSignal.timeout(300_000)
      })
      const payload = (await response.json()) as RooferResponse
      if (!response.ok) throw new Error(payload?.error ?? `Roofer service returned HTTP ${response.status}.`)
      return payload
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Roofer service could not be reached.'
      }
    }
  })

  ipcMain.handle('app:info', async () => ({
    version: app.getVersion(),
    platform: process.platform,
    cacheDir: getCacheRoot(),
    electron: process.versions.electron,
    chrome: process.versions.chrome
  }))
  ipcMain.handle('app:open-external', async (_event, url: string) => {
    if (/^https:\/\//i.test(url)) await shell.openExternal(url)
  })
  ipcMain.handle('app:open-maps', async (_event, lat: number, lon: number, label?: string) => {
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 85 || Math.abs(lon) > 180) return
    const query = label ? `&q=${encodeURIComponent(label)}` : ''
    const nativeUrl = `maps://?ll=${lat.toFixed(6)},${lon.toFixed(6)}&z=14${query}`
    const webUrl = `https://maps.apple.com/?ll=${lat.toFixed(6)},${lon.toFixed(6)}&z=14${query}`
    try {
      await shell.openExternal(nativeUrl)
    } catch {
      await shell.openExternal(webUrl)
    }
  })
}

async function scheduleCapture(window: BrowserWindow): Promise<void> {
  const dir = captureDir
  if (!dir) return
  await mkdir(dir, { recursive: true })
  await new Promise((resolve) => setTimeout(resolve, 2200))
  try {
    const first = await window.webContents.capturePage()
    await writeFile(join(dir, 'map.png'), first.toPNG())
    await window.webContents.executeJavaScript('window.__cityprintCapture ? window.__cityprintCapture() : null')
    await new Promise((resolve) => setTimeout(resolve, 9000))
    const second = await window.webContents.capturePage()
    await writeFile(join(dir, 'model.png'), second.toPNG())
    console.log(`Screenshots written to ${dir}`)
  } catch (error) {
    console.error('Capture failed', error)
  } finally {
    app.quit()
  }
}

app.whenReady().then(() => {
  handleTileProtocol()
  registerIpc()
  createApplicationMenu()
  mainWindow = createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) mainWindow = createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  protocol.unhandle('cityprint')
})
