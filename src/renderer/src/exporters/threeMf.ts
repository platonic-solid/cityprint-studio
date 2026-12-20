import { zipSync } from 'fflate'
import type { GenerateResult } from '../../../shared/types'

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function colorTo3mf(hex: string): string {
  const clean = hex.replace('#', '').toUpperCase()
  return `#${clean}FF`
}

function number(value: number): string {
  if (!Number.isFinite(value)) return '0'
  return Number(value.toFixed(4)).toString()
}

export function build3mf(result: GenerateResult, options: { title?: string } = {}): Uint8Array {
  const layers = result.layers.filter((layer) => layer.positions.length >= 9)
  const materials = layers
    .map((layer) => `      <base name="${escapeXml(layer.name)}" displaycolor="${colorTo3mf(layer.color)}" />`)
    .join('\n')

  const objects = layers
    .map((layer, index) => {
      const count = layer.positions.length / 3
      const vertices: string[] = new Array(count)
      for (let i = 0; i < count; i += 1) {
        vertices[i] = `          <vertex x="${number(layer.positions[i * 3])}" y="${number(layer.positions[i * 3 + 1])}" z="${number(layer.positions[i * 3 + 2])}" />`
      }
      const triangles: string[] = []
      for (let i = 0; i < count; i += 3) {
        triangles.push(`          <triangle v1="${i}" v2="${i + 1}" v3="${i + 2}" />`)
      }
      return `    <object id="${index + 2}" type="model" name="${escapeXml(layer.name)}" pid="1" pindex="${index}">
      <mesh>
        <vertices>
${vertices.join('\n')}
        </vertices>
        <triangles>
${triangles.join('\n')}
        </triangles>
      </mesh>
    </object>`
    })
    .join('\n')

  const buildItems = layers.map((_, index) => `    <item objectid="${index + 2}" />`).join('\n')
  const title = options.title || result.title || 'Cityprint model'
  const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <metadata name="Title">${escapeXml(title)}</metadata>
  <metadata name="Designer">Cityprint Studio</metadata>
  <metadata name="Application">Cityprint Studio</metadata>
  <metadata name="Description">${escapeXml(result.attribution)}</metadata>
  <resources>
    <basematerials id="1">
${materials}
    </basematerials>
${objects}
  </resources>
  <build>
${buildItems}
  </build>
</model>
`

  const contentTypes = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml" />
  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml" />
</Types>
`
  const relationships = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel" />
</Relationships>
`
  return zipSync(
    {
      '[Content_Types].xml': new TextEncoder().encode(contentTypes),
      '_rels/.rels': new TextEncoder().encode(relationships),
      '3D/3dmodel.model': new TextEncoder().encode(model)
    },
    { level: 6 }
  )
}
