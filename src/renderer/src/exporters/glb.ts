import * as THREE from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import type { GenerateResult } from '@shared/types'

/** glTF is conventionally metres; printable meshes are built in millimetres. */
function toYUpMeters(positions: Float32Array): Float32Array {
  const out = new Float32Array(positions.length)
  for (let i = 0; i < positions.length; i += 3) {
    out[i] = positions[i] / 1000
    out[i + 1] = positions[i + 2] / 1000
    out[i + 2] = -positions[i + 1] / 1000
  }
  return out
}

export async function buildGlb(result: GenerateResult): Promise<Uint8Array> {
  const group = new THREE.Group()
  group.name = result.title || 'Cityprint model'
  group.userData = {
    title: result.title,
    attribution: result.attribution,
    generator: 'Cityprint Studio',
    units: 'meters',
    sourceUnit: 'millimeter'
  }
  for (const layer of result.layers) {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(toYUpMeters(layer.positions), 3))
    geometry.computeVertexNormals()
    const material = new THREE.MeshStandardMaterial({
      color: new THREE.Color(layer.color),
      roughness: 0.82,
      metalness: 0.025,
      flatShading: true
    })
    material.name = layer.name
    const mesh = new THREE.Mesh(geometry, material)
    mesh.name = layer.name
    group.add(mesh)
  }
  const exporter = new GLTFExporter()
  const data = await exporter.parseAsync(group, {
    binary: true,
    onlyVisible: true,
    trs: false
  })
  // Clean up GPU-independent geometry now that the file is encoded.
  group.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.geometry.dispose()
      if (Array.isArray(child.material)) child.material.forEach((item) => item.dispose())
      else child.material.dispose()
    }
  })
  return data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(0)
}
