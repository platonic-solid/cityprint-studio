import type { StyleSpecification } from 'maplibre-gl'
import type { MapStyle } from '@/state'

const hasDesktopTiles = () => Boolean(window.cityprint)

function tileUrl(provider: 'streets' | 'satellite', z: string, x: string, y: string): string {
  return `cityprint://${provider}/${z}/${x}/${y}`
}

export function mapStyle(style: MapStyle): StyleSpecification {
  const desktop = hasDesktopTiles()
  if (style === 'satellite') {
    return {
      version: 8,
      sources: {
        base: {
          type: 'raster',
          tiles: desktop
            ? [tileUrl('satellite', '{z}', '{x}', '{y}')]
            : ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
          tileSize: 256,
          attribution: 'Imagery © Esri, Maxar, Earthstar Geographics'
        }
      },
      layers: [
        { id: 'background', type: 'background', paint: { 'background-color': '#d8d4c9' } },
        { id: 'base', type: 'raster', source: 'base', paint: { 'raster-saturation': -0.34, 'raster-contrast': -0.04, 'raster-brightness-max': 0.96 } }
      ]
    }
  }
  return {
    version: 8,
    sources: {
      base: {
        type: 'raster',
        tiles: desktop ? [tileUrl('streets', '{z}', '{x}', '{y}')] : ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
        tileSize: 256,
        attribution: '© OpenStreetMap contributors'
      }
    },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': '#e7e2d6' } },
      { id: 'base', type: 'raster', source: 'base', paint: { 'raster-saturation': -0.55, 'raster-contrast': -0.07, 'raster-brightness-max': 0.97 } }
    ]
  }
}
