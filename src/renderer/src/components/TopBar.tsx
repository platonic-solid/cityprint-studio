import { useEffect, useRef, useState } from 'react'
import { Box, Download, FolderOpen, HelpCircle, Loader2, Map as MapIcon, Save, Sparkles } from 'lucide-react'
import { useApp } from '@/state'
import { api } from '@/env'
import { Logo } from './ui'
import { saveProjectFile, openProjectFile } from '@/lib/project'

export function TopBar() {
  const {
    title,
    area,
    settings,
    palette,
    view,
    setView,
    result,
    stale,
    isGenerating,
    setExportOpen,
    setAboutOpen,
    pushToast,
    setTitle,
    setArea,
    setSettings,
    setPalette,
    scan,
    setScan
  } = useApp()
  const [saving, setSaving] = useState(false)
  const [opening, setOpening] = useState(false)

  const saveRef = useRef<() => Promise<void>>(async () => {})
  const save = async () => {
    setSaving(true)
    try {
      const saved = await saveProjectFile({
        title,
        area,
        settings,
        palette,
        scan: scan
          ? {
              name: scan.name,
              path: scan.path,
              format: scan.format,
              scale: scan.scale,
              rotationDeg: scan.rotationDeg,
              offsetX: scan.offsetX,
              offsetY: scan.offsetY,
              offsetZ: scan.offsetZ,
              opacity: scan.opacity,
              visible: scan.visible,
              dimensions: scan.dimensions
            }
          : undefined
      })
      if (saved) pushToast({ kind: 'success', title: 'Project saved', message: saved })
    } catch (error) {
      pushToast({ kind: 'error', title: 'Could not save project', message: error instanceof Error ? error.message : undefined })
    } finally {
      setSaving(false)
    }
  }

  saveRef.current = save

  useEffect(() => {
    const handler = () => {
      void saveRef.current()
    }
    window.addEventListener('cityprint:save-project', handler)
    return () => window.removeEventListener('cityprint:save-project', handler)
  }, [])

  const open = async () => {
    setOpening(true)
    try {
      const project = await openProjectFile()
      if (!project) return
      setTitle(project.title)
      setArea(project.area, false)
      setSettings(project.settings, false)
      setPalette(project.palette)
      useApp.setState({ result: null, stale: false, view: 'map', scan: null })
      if (project.scan) {
        try {
          const file = await api().loadScanFile(project.scan.path)
          if (file) {
            setScan({ ...file, ...project.scan, path: project.scan.path })
            pushToast({ kind: 'info', title: 'Scan restored', message: project.scan.name })
          } else {
            pushToast({ kind: 'info', title: 'Scan missing', message: `${project.scan.name} is no longer at the saved path.` })
          }
        } catch (error) {
          pushToast({ kind: 'info', title: 'Scan missing', message: error instanceof Error ? error.message : 'The saved scan could not be loaded.' })
        }
      }
      pushToast({ kind: 'success', title: 'Project opened', message: 'Press Generate to rebuild this model.' })
    } catch (error) {
      pushToast({ kind: 'error', title: 'Could not open project', message: error instanceof Error ? error.message : undefined })
    } finally {
      setOpening(false)
    }
  }

  return (
    <header className="topbar">
      <div className="topbar-brand">
        <Logo />
      </div>
      <div className="topbar-project">
        <span className="project-label">Project</span>
        <span className="project-name">{title || 'Untitled city'}</span>
        <span className="saved-pill">
          <span className="saved-dot" />
          Saved locally
        </span>
      </div>
      <nav className="view-tabs" aria-label="Workspace view">
        <button type="button" className={view === 'map' ? 'is-active' : ''} onClick={() => setView('map')}>
          <MapIcon size={14} /> Map
        </button>
        <button
          type="button"
          className={view === 'model' ? 'is-active' : ''}
          onClick={() => setView('model')}
        >
          <Box size={14} /> 3D model {result && <span className="tab-dot" />}
        </button>
      </nav>
      <div className="topbar-actions">
        <button type="button" className="topbar-icon" title="Open project" onClick={open} disabled={opening || isGenerating}>
          {opening ? <Loader2 size={16} className="spin" /> : <FolderOpen size={16} />}
        </button>
        <button type="button" className="topbar-icon" title="Save project" onClick={save} disabled={saving || isGenerating}>
          {saving ? <Loader2 size={16} className="spin" /> : <Save size={16} />}
        </button>
        <button type="button" className="topbar-icon" title="Help and data sources" onClick={() => setAboutOpen(true)}>
          <HelpCircle size={16} />
        </button>
        <span className="topbar-divider" />
        <button
          type="button"
          className={`topbar-export ${result ? 'is-ready' : ''}`}
          onClick={() => setExportOpen(true)}
          disabled={!result}
        >
          <Download size={15} />
          Export
          {result && stale && <span className="stale-dot" title="Model settings changed" />}
        </button>
        {isGenerating && (
          <span className="topbar-building">
            <Sparkles size={14} className="pulse" />
            Building
          </span>
        )}
      </div>
    </header>
  )
}
