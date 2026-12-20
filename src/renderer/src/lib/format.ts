import { PRINTERS, type LayerKey, type ModelSettings, type Palette, type PrinterPreset } from '@shared/types'

export function printerFor(settings: ModelSettings): PrinterPreset {
  return PRINTERS.find((printer) => printer.id === settings.printerId) ?? PRINTERS[0]
}

export function formatMm(value: number, digits = 1): string {
  if (!Number.isFinite(value)) return '—'
  return `${value.toFixed(digits)} mm`
}

export function formatMeters(value: number): string {
  if (!Number.isFinite(value)) return '—'
  if (value >= 1000) return `${(value / 1000).toFixed(value >= 10_000 ? 1 : 2)} km`
  return `${Math.round(value)} m`
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat('en-US').format(value)
}

export function ratioFor(scaleMmPerM: number): string {
  if (!scaleMmPerM) return '—'
  const denominator = Math.round(1000 / scaleMmPerM)
  return `1:${new Intl.NumberFormat('en-US').format(denominator)}`
}

export function printSize(area: { widthM: number; depthM: number }, scale: number): { width: number; depth: number } {
  return { width: area.widthM * scale, depth: area.depthM * scale }
}

export function fitScale(area: { widthM: number; depthM: number }, printer: PrinterPreset, margin = 18): number {
  const usableX = Math.max(20, printer.bedX - margin)
  const usableY = Math.max(20, printer.bedY - margin)
  return Math.min(usableX / area.widthM, usableY / area.depthM)
}

export function fitsBed(
  area: { widthM: number; depthM: number },
  settings: ModelSettings,
  heightMm?: number
): boolean {
  const printer = printerFor(settings)
  const size = printSize(area, settings.scaleMmPerM)
  return size.width <= printer.bedX && size.depth <= printer.bedY && (heightMm === undefined || heightMm <= printer.bedZ)
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '')
  const value = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean
  const number = Number.parseInt(value, 16)
  if (!Number.isFinite(number)) return `rgba(0,0,0,${alpha})`
  const r = (number >> 16) & 255
  const g = (number >> 8) & 255
  const b = number & 255
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

export function slugify(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .toLowerCase()
    .slice(0, 60) || 'cityprint'
}

export function paletteWithColors(palette: Palette, key: LayerKey, color: string): Palette {
  return { ...palette, colors: { ...palette.colors, [key]: color } }
}

export function latLonLabel(lat: number, lon: number): string {
  const ns = lat >= 0 ? 'N' : 'S'
  const ew = lon >= 0 ? 'E' : 'W'
  return `${Math.abs(lat).toFixed(5)}° ${ns}  ·  ${Math.abs(lon).toFixed(5)}° ${ew}`
}
