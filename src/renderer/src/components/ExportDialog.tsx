import { useEffect, useMemo, useState } from 'react'
import {
  Box,
  Check,
  Download,
  FileArchive,
  FileBox,
  FileCode2,
  Info,
  Loader2,
  TriangleAlert,
  X
} from 'lucide-react'
import type { ExportFormat } from '@shared/types'
import { useApp } from '@/state'
import { api } from '@/env'
import { build3mf } from '@/exporters/threeMf'
import { buildSingleStl, buildStlBundle, slug } from '@/exporters/stl'
import { buildGlb } from '@/exporters/glb'
import { fitsBed, formatMm, printerFor, printSize, slugify } from '@/lib/format'

const FORMATS: Array<{
  id: ExportFormat
  title: string
  extension: string
  description: string
  icon: typeof FileBox
}> = [
  {
    id: '3mf',
    title: '3MF · multicolour',
    extension: '3mf',
    description: 'One object per colour, ready for Bambu Studio, OrcaSlicer or PrusaSlicer.',
    icon: FileBox
  },
  {
    id: 'stl-zip',
    title: 'STL per colour',
    extension: 'zip',
    description: 'A zip of watertight STL files. Import them together and merge.',
    icon: FileArchive
  },
  {
    id: 'stl-single',
    title: 'Single STL',
    extension: 'stl',
    description: 'The whole model as one file, for a single-colour print.',
    icon: FileCode2
  },
  {
    id: 'glb',
    title: 'glTF for Blender',
    extension: 'glb',
    description: 'For rendering and animation. Each colour becomes a material.',
    icon: Box
  }
]

export function ExportDialog() {
  const { exportOpen, setExportOpen, result, area, settings, stale, pushToast } = useApp()
  const [format, setFormat] = useState<ExportFormat>('3mf')
  const [filename, setFilename] = useState('')
  const [busy, setBusy] = useState(false)
  const [showHow, setShowHow] = useState(false)
  const printer = printerFor(settings)
  const size = printSize(area, settings.scaleMmPerM)
  const fit = fitsBed(area, settings, result?.stats.printHeightMm)
  const selected = FORMATS.find((item) => item.id === format)!

  const defaultName = useMemo(() => slugify(result?.title ?? 'cityprint'), [result?.title])

  useEffect(() => {
    if (exportOpen) {
      setFormat('3mf')
      setFilename(defaultName)
      setBusy(false)
      setShowHow(false)
    }
  }, [exportOpen, defaultName])

  useEffect(() => {
    if (!exportOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) setExportOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [exportOpen, busy, setExportOpen])

  if (!exportOpen || !result) return null

  const exportNow = async () => {
    setBusy(true)
    try {
      const base = slug(filename || defaultName)
      let data: Uint8Array
      let ext = selected.extension
      if (format === '3mf') {
        data = build3mf(result, { title: filename || result.title })
      } else if (format === 'stl-zip') {
        data = buildStlBundle(result)
      } else if (format === 'stl-single') {
        data = buildSingleStl(result)
      } else {
        data = await buildGlb(result)
      }
      if (format === 'stl-zip') ext = 'zip'
      const response = await api().saveFile({
        defaultName: `${base}.${ext}`,
        data,
        filters: [{ name: selected.title, extensions: [ext] }]
      })
      if (response.saved) {
        pushToast({ kind: 'success', title: 'Model exported', message: response.path })
        setExportOpen(false)
      }
    } catch (error) {
      pushToast({
        kind: 'error',
        title: 'Export failed',
        message: error instanceof Error ? error.message : 'The file could not be written.'
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal-backdrop" onPointerDown={(event) => event.target === event.currentTarget && !busy && setExportOpen(false)}>
      <div className="export-modal" role="dialog" aria-modal="true" aria-labelledby="export-title">
        <header className="modal-head">
          <div>
            <p className="modal-kicker">Ready for the slicer</p>
            <h2 id="export-title">Export the city</h2>
          </div>
          <button type="button" className="modal-close" onClick={() => setExportOpen(false)} disabled={busy} aria-label="Close">
            <X size={18} />
          </button>
        </header>

        <div className="export-summary">
          <div className="export-summary-model">
            <span className="summary-swatch" style={{ background: result.layers.find((layer) => layer.key === 'buildings')?.color }} />
            <div>
              <strong>{result.title}</strong>
              <span>
                {size.width.toFixed(1)} × {size.depth.toFixed(1)} × {result.stats.printHeightMm.toFixed(1)} mm ·{' '}
                {result.stats.colors} colours
              </span>
            </div>
          </div>
          <div className={`export-fit ${fit ? 'is-fit' : 'is-over'}`}>
            {fit ? <Check size={14} /> : <TriangleAlert size={14} />}
            {fit ? `Fits ${printer.maker} ${printer.name}` : `Larger than ${printer.bedX} × ${printer.bedY} mm`}
          </div>
        </div>

        <div className="export-formats">
          {FORMATS.map((item) => {
            const Icon = item.icon
            return (
              <button
                key={item.id}
                type="button"
                className={`format-card ${format === item.id ? 'is-active' : ''}`}
                onClick={() => setFormat(item.id)}
              >
                <span className="format-icon">
                  <Icon size={19} />
                </span>
                <span className="format-copy">
                  <strong>{item.title}</strong>
                  <small>{item.description}</small>
                </span>
                <span className="format-radio">{format === item.id && <span />}</span>
              </button>
            )
          })}
        </div>

        <div className="export-options">
          <label className="export-name">
            <span>File name</span>
            <div>
              <input value={filename} onChange={(event) => setFilename(event.target.value)} />
              <span>.{selected.extension}</span>
            </div>
          </label>
          <button type="button" className="how-button" onClick={() => setShowHow((value) => !value)}>
            <Info size={14} /> How to print this
          </button>
        </div>

        {showHow && (
          <div className="how-to">
            <div>
              <strong>3MF</strong>
              <p>
                Open it as a project (not “Import”) in Bambu Studio or OrcaSlicer. Each colour is a separate object; select all and
                merge them into one object if your slicer asks. Assign the closest filaments, then recalculate purge volumes.
              </p>
            </div>
            <div>
              <strong>STL</strong>
              <p>
                Unzip and import every file at once. Merge the meshes into a single object so each part keeps its own extruder. A
                0.4 mm nozzle and 0.2 mm layer height work well.
              </p>
            </div>
          </div>
        )}

        {stale && (
          <div className="export-warning">
            <TriangleAlert size={15} />
            <span>
              The model settings changed after this mesh was built. The current preview will be exported — regenerate first to pick
              up the changes.
            </span>
          </div>
        )}
        {result.warnings.length > 0 && (
          <div className="export-warning export-warning--soft">
            <TriangleAlert size={15} />
            <span>{result.warnings[0]}</span>
          </div>
        )}

        <footer className="modal-foot">
          <div className="export-attribution">
            {format === 'glb' ? (
              <span>glTF is for visual use, not printing. Colours are materials, not extruders.</span>
            ) : (
              <span>
                Includes {result.stats.colors} colour parts. Map data © OpenStreetMap contributors; terrain from Mapzen / AWS.
              </span>
            )}
          </div>
          <div className="modal-actions">
            <button type="button" className="modal-cancel" onClick={() => setExportOpen(false)} disabled={busy}>
              Cancel
            </button>
            <button type="button" className="modal-primary" onClick={exportNow} disabled={busy}>
              {busy ? <Loader2 size={16} className="spin" /> : <Download size={16} />}
              {busy ? 'Building file…' : `Export .${selected.extension}`}
            </button>
          </div>
        </footer>
      </div>
    </div>
  )
}
