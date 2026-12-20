import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js'
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import {
  ArrowLeft,
  Box,
  Download,
  Eye,
  EyeOff,
  Maximize2,
  MousePointer2,
  Rotate3D,
  Sparkles,
  Square,
  TriangleAlert
} from 'lucide-react'
import type { LayerKey } from '@shared/types'
import { useApp, type ScanAsset } from '@/state'
import { formatMm } from '@/lib/format'
import { Spinner } from './ui'

type ViewPreset = 'iso' | 'top' | 'front'

interface SceneHandles {
  fit: () => void
  preset: (preset: ViewPreset) => void
}

const LAYER_ORDER: LayerKey[] = ['base', 'buildings', 'roads', 'parks', 'water', 'rail', 'trees']

function toYUp(positions: Float32Array): Float32Array {
  const out = new Float32Array(positions.length)
  for (let i = 0; i < positions.length; i += 3) {
    out[i] = positions[i]
    out[i + 1] = positions[i + 2]
    out[i + 2] = -positions[i + 1]
  }
  return out
}

function disposeGroup(group: THREE.Group) {
  group.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.geometry.dispose()
      const material = child.material
      if (Array.isArray(material)) material.forEach((item) => item.dispose())
      else material.dispose()
    }
  })
  group.clear()
}

async function parseScan(scan: ScanAsset): Promise<THREE.Object3D> {
  const bytes = scan.data
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  if (scan.format === 'glb' || scan.format === 'gltf') {
    return new Promise((resolve, reject) => {
      new GLTFLoader().parse(buffer, '', (gltf) => resolve(gltf.scene), reject)
    })
  }
  if (scan.format === 'obj') {
    return new OBJLoader().parse(new TextDecoder().decode(bytes))
  }
  if (scan.format === 'ply') {
    return new THREE.Mesh(new PLYLoader().parse(buffer), new THREE.MeshStandardMaterial())
  }
  return new THREE.Mesh(new STLLoader().parse(buffer), new THREE.MeshStandardMaterial())
}

export function Preview3D() {
  const containerRef = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<THREE.Scene | null>(null)
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null)
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null)
  const controlsRef = useRef<OrbitControls | null>(null)
  const modelRef = useRef<THREE.Group | null>(null)
  const groundRef = useRef<THREE.Group | null>(null)
  const keyLightRef = useRef<THREE.DirectionalLight | null>(null)
  const actionsRef = useRef<SceneHandles | null>(null)
  const visibleRef = useRef(false)
  const loopRef = useRef<{ start: () => void; stop: () => void } | null>(null)
  const scanRef = useRef<THREE.Group | null>(null)
  const scanMaterialRef = useRef<THREE.MeshStandardMaterial | null>(null)
  const [webglError, setWebglError] = useState(false)
  const [azimuth, setAzimuth] = useState(0)
  const view = useApp((state) => state.view)
  const result = useApp((state) => state.result)
  const layerVisibility = useApp((state) => state.layerVisibility)
  const toggleLayer = useApp((state) => state.toggleLayer)
  const setAllLayers = useApp((state) => state.setAllLayers)
  const stale = useApp((state) => state.stale)
  const setView = useApp((state) => state.setView)
  const setExportOpen = useApp((state) => state.setExportOpen)
  const scan = useApp((state) => state.scan)
  const alignment = useApp((state) => state.alignment)
  const addScanAlignmentPoint = useApp((state) => state.addScanAlignmentPoint)
  const cancelScanAlignment = useApp((state) => state.cancelScanAlignment)

  const rebuildKey = result ? `${result.stats.generationMs}-${result.layers.length}-${result.stats.triangles}` : 'empty'
  const colorsKey = result ? result.layers.map((layer) => `${layer.key}:${layer.color}`).join('|') : ''

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
    } catch {
      setWebglError(true)
      return
    }
    renderer.setPixelRatio(Math.min(1.75, window.devicePixelRatio))
    renderer.setSize(container.clientWidth || 800, container.clientHeight || 600)
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.08
    renderer.outputColorSpace = THREE.SRGBColorSpace
    container.appendChild(renderer.domElement)
    rendererRef.current = renderer

    const scene = new THREE.Scene()
    sceneRef.current = scene
    scene.fog = new THREE.FogExp2('#191a17', 0.0012)

    const camera = new THREE.PerspectiveCamera(32, (container.clientWidth || 800) / (container.clientHeight || 600), 0.1, 6000)
    camera.position.set(160, 180, 220)
    cameraRef.current = camera

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.075
    controls.screenSpacePanning = true
    controls.maxPolarAngle = Math.PI / 2 - 0.015
    controls.minPolarAngle = 0.02
    controls.rotateSpeed = 0.7
    controls.zoomSpeed = 0.9
    controls.panSpeed = 0.7
    controls.addEventListener('change', () => {
      const azimuth = Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z)
      setAzimuth((azimuth * 180) / Math.PI)
    })
    controlsRef.current = controls

    const hemi = new THREE.HemisphereLight('#fff1d6', '#272a22', 1.15)
    scene.add(hemi)
    const key = new THREE.DirectionalLight('#ffd9b8', 2.5)
    key.position.set(160, 260, 180)
    key.castShadow = true
    key.shadow.mapSize.set(1024, 1024)
    key.shadow.camera.near = 1
    key.shadow.camera.far = 1400
    key.shadow.camera.left = -260
    key.shadow.camera.right = 260
    key.shadow.camera.top = 260
    key.shadow.camera.bottom = -260
    key.shadow.bias = -0.00011
    key.shadow.normalBias = 0.35
    scene.add(key)
    keyLightRef.current = key
    const fill = new THREE.DirectionalLight('#9dbcc8', 1.15)
    fill.position.set(-220, 110, -160)
    scene.add(fill)
    const rim = new THREE.DirectionalLight('#f4b07a', 0.85)
    rim.position.set(60, 90, -260)
    scene.add(rim)

    const ground = new THREE.Group()
    const bed = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshStandardMaterial({ color: '#181915', roughness: 0.98, metalness: 0.01 })
    )
    bed.rotation.x = -Math.PI / 2
    bed.receiveShadow = true
    bed.position.y = -0.08
    ground.add(bed)
    const bedEdge = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.PlaneGeometry(1, 1)),
      new THREE.LineBasicMaterial({ color: '#55584c', transparent: true, opacity: 0.45 })
    )
    bedEdge.rotation.x = -Math.PI / 2
    bedEdge.position.y = -0.06
    ground.add(bedEdge)
    scene.add(ground)
    groundRef.current = ground

    const model = new THREE.Group()
    scene.add(model)
    modelRef.current = model

    const clock = new THREE.Clock()
    let frame = 0
    const animate = () => {
      frame = 0
      if (!visibleRef.current) return
      const delta = clock.getDelta()
      if (controls.enableDamping) controls.update(delta)
      renderer.render(scene, camera)
      frame = requestAnimationFrame(animate)
    }
    const start = () => {
      clock.getDelta()
      if (!frame) frame = requestAnimationFrame(animate)
    }
    const stop = () => {
      if (frame) cancelAnimationFrame(frame)
      frame = 0
    }
    loopRef.current = { start, stop }
    if (visibleRef.current) start()

    const resize = () => {
      if (!container) return
      const width = container.clientWidth
      const height = container.clientHeight
      if (width < 2 || height < 2) return
      renderer.setSize(width, height)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
    }
    const observer = new ResizeObserver(resize)
    observer.observe(container)

    return () => {
      stop()
      loopRef.current = null
      observer.disconnect()
      controls.dispose()
      disposeGroup(model)
      ground.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose()
          ;(child.material as THREE.Material).dispose()
        }
      })
      renderer.dispose()
      renderer.domElement.remove()
      sceneRef.current = null
      rendererRef.current = null
      cameraRef.current = null
      controlsRef.current = null
    }
  }, [])

  useEffect(() => {
    visibleRef.current = view === 'model'
    if (view === 'model') {
      const controls = controlsRef.current
      controls?.update()
      loopRef.current?.start()
    } else {
      loopRef.current?.stop()
    }
  }, [view])

  useEffect(() => {
    const model = modelRef.current
    const scene = sceneRef.current
    const camera = cameraRef.current
    const controls = controlsRef.current
    const ground = groundRef.current
    const key = keyLightRef.current
    if (!model || !scene || !camera || !controls || !ground || !key) return
    disposeGroup(model)
    if (!result) {
      actionsRef.current = null
      return
    }

    const materials: THREE.MeshStandardMaterial[] = []
    const layers = result.layers
    for (const layer of layers) {
      if (!layer.positions.length) continue
      const geometry = new THREE.BufferGeometry()
      geometry.setAttribute('position', new THREE.BufferAttribute(toYUp(layer.positions), 3))
      geometry.computeVertexNormals()
      geometry.computeBoundingSphere()
      const material = new THREE.MeshStandardMaterial({
        color: new THREE.Color(layer.color),
        roughness: 0.82,
        metalness: 0.025,
        flatShading: true
      })
      material.name = layer.name
      materials.push(material)
      const mesh = new THREE.Mesh(geometry, material)
      mesh.name = layer.key
      mesh.castShadow = true
      mesh.receiveShadow = true
      mesh.visible = layerVisibility[layer.key] !== false
      model.add(mesh)
    }

    const min = new THREE.Vector3(result.bounds.minX, result.bounds.minZ, -result.bounds.maxY)
    const max = new THREE.Vector3(result.bounds.maxX, result.bounds.maxZ, -result.bounds.minY)
    const center = min.clone().add(max).multiplyScalar(0.5)
    const size = max.clone().sub(min)
    const radius = Math.max(20, Math.hypot(size.x, size.y, size.z) / 2)

    key.target.position.copy(center)
    key.target.updateMatrixWorld()
    const shadowExtent = Math.max(size.x, size.z) * 0.9 + 40
    const shadowCamera = key.shadow.camera as THREE.OrthographicCamera
    shadowCamera.left = -shadowExtent
    shadowCamera.right = shadowExtent
    shadowCamera.top = shadowExtent
    shadowCamera.bottom = -shadowExtent
    shadowCamera.near = 1
    shadowCamera.far = radius * 10
    key.position.set(center.x + radius * 1.2, center.y + radius * 1.9, center.z + radius * 1.4)
    shadowCamera.updateProjectionMatrix()

    const groundSize = Math.max(size.x, size.z) * 3.2 + 100
    const bed = ground.children[0] as THREE.Mesh
    bed.scale.set(groundSize, groundSize, 1)
    const edge = ground.children[1] as THREE.LineSegments
    edge.scale.set(groundSize, groundSize, 1)

    const oldGrid = ground.children.find((child) => child.name === 'print-grid')
    if (oldGrid) {
      ground.remove(oldGrid)
      oldGrid.traverse((child) => {
        if (child instanceof THREE.LineSegments) {
          child.geometry.dispose()
          ;(child.material as THREE.Material).dispose()
        }
      })
    }
    const gridSize = Math.ceil(groundSize / 20) * 20
    const grid = new THREE.GridHelper(gridSize, Math.max(4, Math.round(gridSize / 10)), '#777a69', '#3c3f35')
    grid.name = 'print-grid'
    grid.position.set(center.x, -0.02, center.z)
    const gridMaterial = grid.material as THREE.LineBasicMaterial
    gridMaterial.transparent = true
    gridMaterial.opacity = 0.22
    ground.add(grid)

    const distance = Math.max(70, Math.max(size.x, size.z) * 2.2)
    const isoDirection = new THREE.Vector3(0.72, 0.62, 1).normalize()
    const fitView = () => {
      controls.target.copy(center)
      camera.position.copy(center).addScaledVector(isoDirection, distance)
      controls.minDistance = radius * 0.35
      controls.maxDistance = radius * 8
      camera.near = Math.max(0.1, radius / 100)
      camera.far = radius * 40
      camera.updateProjectionMatrix()
      controls.update()
    }
    const preset = (presetView: ViewPreset) => {
      controls.target.copy(center)
      if (presetView === 'top') {
        camera.position.set(center.x, center.y + distance * 1.02, center.z + distance * 0.015)
      } else if (presetView === 'front') {
        camera.position.set(center.x, center.y + size.y * 0.4, center.z + distance)
      } else {
        camera.position.copy(center).addScaledVector(isoDirection, distance)
      }
      camera.updateProjectionMatrix()
      controls.update()
    }
    actionsRef.current = { fit: fitView, preset }
    fitView()

    return () => {
      materials.forEach((material) => material.dispose())
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rebuildKey])

  useEffect(() => {
    if (!result) return
    const model = modelRef.current
    if (!model) return
    for (const layer of result.layers) {
      const mesh = model.children.find((child) => child.name === layer.key) as THREE.Mesh | undefined
      if (mesh && mesh.material instanceof THREE.MeshStandardMaterial) mesh.material.color.set(layer.color)
    }
  }, [colorsKey])

  useEffect(() => {
    const model = modelRef.current
    if (!model) return
    for (const child of model.children) {
      if (child instanceof THREE.Mesh) child.visible = layerVisibility[child.name as LayerKey] !== false
    }
  }, [layerVisibility])

  const visibleLayers = useMemo(() => {
    if (!result) return []
    return LAYER_ORDER.map((key) => result.layers.find((layer) => layer.key === key)).filter(
      (layer): layer is NonNullable<typeof layer> => Boolean(layer)
    )
  }, [result])
  const allVisible = visibleLayers.length > 0 && visibleLayers.every((layer) => layerVisibility[layer.key] !== false)

  useEffect(() => {
    if (alignment?.step !== 'scan') return
    const renderer = rendererRef.current
    const camera = cameraRef.current
    if (!renderer || !camera) return
    const canvas = renderer.domElement
    const onClick = (event: MouseEvent) => {
      const group = scanRef.current
      if (!group) return
      const rect = canvas.getBoundingClientRect()
      const ndc = new THREE.Vector2(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1
      )
      const raycaster = new THREE.Raycaster()
      raycaster.setFromCamera(ndc, camera)
      const hits = raycaster.intersectObjects(group.children, true)
      if (!hits.length) return
      const local = group.worldToLocal(hits[0].point.clone())
      addScanAlignmentPoint({ x: local.x, z: local.z })
    }
    canvas.addEventListener('click', onClick)
    return () => canvas.removeEventListener('click', onClick)
  }, [alignment?.step, addScanAlignmentPoint])

  useEffect(() => {
    const scene = sceneRef.current
    if (!scene) return
    let cancelled = false
    if (scanRef.current) {
      scene.remove(scanRef.current)
      scanRef.current.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose()
          const material = child.material
          if (Array.isArray(material)) material.forEach((item) => item.dispose())
          else material.dispose()
        }
      })
      scanRef.current = null
      scanMaterialRef.current = null
    }
    if (!scan) return
    void parseScan(scan)
      .then((object) => {
        if (cancelled) return
        const box = new THREE.Box3().setFromObject(object)
        const center = box.getCenter(new THREE.Vector3())
        object.position.x -= center.x
        object.position.z -= center.z
        object.position.y -= box.min.y
        const material = new THREE.MeshStandardMaterial({
          color: '#5f8f82',
          transparent: true,
          opacity: scan.opacity,
          depthWrite: false,
          side: THREE.DoubleSide,
          roughness: 0.8,
          metalness: 0.02
        })
        object.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            child.material = material
            child.renderOrder = 2
          }
        })
        const group = new THREE.Group()
        group.name = 'Local reference scan'
        group.add(object)
        group.position.set(scan.offsetX, scan.offsetY, scan.offsetZ)
        group.rotation.y = (scan.rotationDeg * Math.PI) / 180
        group.scale.setScalar(scan.scale)
        group.visible = scan.visible
        scene.add(group)
        scanRef.current = group
        scanMaterialRef.current = material
        useApp.getState().updateScan({ dimensions: { x: box.max.x - box.min.x, y: box.max.y - box.min.y, z: box.max.z - box.min.z } })
      })
      .catch((error) => {
        useApp.getState().pushToast({
          kind: 'error',
          title: 'Could not read scan',
          message: error instanceof Error ? error.message : 'The scan format could not be parsed.'
        })
      })
    return () => {
      cancelled = true
    }
  }, [scan?.data])

  useEffect(() => {
    const group = scanRef.current
    if (!group || !scan) return
    group.position.set(scan.offsetX, scan.offsetY, scan.offsetZ)
    group.rotation.y = (scan.rotationDeg * Math.PI) / 180
    group.scale.setScalar(scan.scale)
    group.visible = scan.visible
    if (scanMaterialRef.current) scanMaterialRef.current.opacity = scan.opacity
    const scene = sceneRef.current
    if (scene) {
      // A local reference scan should not exist without a city model, but keep
      // it visible independently while the scene is empty.
    }
  }, [scan?.scale, scan?.rotationDeg, scan?.offsetX, scan?.offsetY, scan?.offsetZ, scan?.opacity, scan?.visible])

  return (
    <div className={`preview-shell ${view === 'model' ? '' : 'is-hidden'}`}>
      <div ref={containerRef} className="preview-canvas" />
      <div className="preview-vignette" />
      {alignment?.step === 'scan' && (
        <div className="scan-align-banner">
          <strong>Two-point align</strong>
          <span>Click matching points on the scan, in order · {alignment.scanPoints.length}/2</span>
          <button type="button" onClick={cancelScanAlignment}>Cancel</button>
        </div>
      )}
      {webglError && (
        <div className="preview-empty">
          <TriangleAlert size={28} />
          <h2>3D preview is unavailable</h2>
          <p>This Mac could not start WebGL. The model can still be generated and exported.</p>
        </div>
      )}

      <div className="preview-topbar">
        <button type="button" className="preview-back" onClick={() => setView('map')}>
          <ArrowLeft size={15} /> Map
        </button>
        <div className="preview-title">
          <span className="preview-kicker">Print preview</span>
          <strong>{result?.title || 'Untitled model'}</strong>
          {result && result.stats.measuredRoofs ? (
            <span className="preview-source">
              Roofer measured roofs · {result.stats.measuredRoofs.toLocaleString()} roofs
              {result.stats.roofPlanes ? ` · ${result.stats.roofPlanes.toLocaleString()} roof planes` : ''}
            </span>
          ) : result && (result.stats.lidarBuildings || result.stats.massingBuildings) ? (
            <span className="preview-source">
              {result.heightSource === 'lidar' ? 'HRDEM LiDAR' : result.heightSource === 'microsoft-buildings' ? 'Microsoft heights' : 'Toronto 3D Massing'} ·{' '}
              {(result.stats.lidarBuildings || result.stats.massingBuildings).toLocaleString()} measured heights
              {result.stats.roofPlanes ? ` · ${result.stats.roofPlanes.toLocaleString()} roof planes` : ''}
            </span>
          ) : null}
        </div>
        {stale && (
          <div className="preview-stale">
            <span /> Settings changed — regenerate
          </div>
        )}
      </div>

      <div className="camera-controls" aria-label="Camera views">
        <button type="button" title="Isometric view" onClick={() => actionsRef.current?.preset('iso')}>
          <Box size={16} />
        </button>
        <button type="button" title="Top view" onClick={() => actionsRef.current?.preset('top')}>
          <Square size={15} />
        </button>
        <button type="button" title="Front view" onClick={() => actionsRef.current?.preset('front')}>
          <Rotate3D size={16} />
        </button>
        <span />
        <button type="button" title="Fit model" onClick={() => actionsRef.current?.fit()}>
          <Maximize2 size={15} />
        </button>
      </div>

      <div className="compass" title="North">
        <span className="compass-needle" style={{ transform: `rotate(${-azimuth}deg)` }} />
        <span className="compass-dot" />
      </div>

      {result ? (
        <>
          <div className="layer-panel">
            <div className="layer-panel-head">
              <span>Parts</span>
              <button type="button" onClick={() => setAllLayers(!allVisible)}>
                {allVisible ? 'Hide all' : 'Show all'}
              </button>
            </div>
            <div className="layer-panel-list">
              {visibleLayers.map((layer) => (
                <button
                  type="button"
                  key={layer.key}
                  className={`layer-panel-row ${layerVisibility[layer.key] === false ? 'is-off' : ''}`}
                  onClick={() => toggleLayer(layer.key)}
                >
                  <span className="layer-panel-swatch" style={{ background: layer.color }} />
                  <span className="layer-panel-name">{layer.name}</span>
                  <span className="layer-panel-count">{layer.triangleCount.toLocaleString()}</span>
                  {layerVisibility[layer.key] === false ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              ))}
            </div>
          </div>

          <div className="preview-stats">
            <div>
              <span>Footprint</span>
              <strong>
                {result.stats.printWidthMm.toFixed(1)} × {result.stats.printDepthMm.toFixed(1)} mm
              </strong>
            </div>
            <div>
              <span>Height</span>
              <strong>{formatMm(result.stats.printHeightMm)}</strong>
            </div>
            <div>
              <span>Triangles</span>
              <strong>{result.stats.triangles.toLocaleString()}</strong>
            </div>
            <div>
              <span>Build time</span>
              <strong>{(result.stats.generationMs / 1000).toFixed(1)} s</strong>
            </div>
            <button type="button" className="preview-export" onClick={() => setExportOpen(true)}>
              <Download size={15} /> Export model
            </button>
          </div>

          {result.warnings.length > 0 && (
            <div className="preview-warning" title={result.warnings.join('\n')}>
              <TriangleAlert size={14} />
              {result.warnings[0]}
              {result.warnings.length > 1 && <span>+{result.warnings.length - 1}</span>}
            </div>
          )}
        </>
      ) : (
        <div className="preview-empty">
          <div className="empty-orbit">
            <span />
            <span />
            <span />
          </div>
          <p className="preview-kicker">Nothing built yet</p>
          <h2>
            Your city,
            <br />
            in your hands.
          </h2>
          <p>Choose a place on the map and press Generate. The model will appear here, ready to turn.</p>
          <button
            type="button"
            className="empty-cta"
            onClick={() => window.dispatchEvent(new CustomEvent('cityprint:generate'))}
          >
            <Sparkles size={15} /> Generate a model
          </button>
          <div className="empty-hint">
            <MousePointer2 size={13} /> Drag to orbit · scroll to zoom
          </div>
        </div>
      )}
    </div>
  )
}
