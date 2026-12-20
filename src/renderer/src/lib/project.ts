import type { AreaSelection, ModelSettings, Palette } from '@shared/types'
import { api } from '@/env'
import { slugify } from './format'

export interface ProjectScan {
  name: string
  path: string
  format: 'glb' | 'gltf' | 'obj' | 'ply' | 'stl'
  scale: number
  rotationDeg: number
  offsetX: number
  offsetY: number
  offsetZ: number
  opacity: number
  visible: boolean
  dimensions?: { x: number; y: number; z: number }
}

export interface CityprintProject {
  format: 'cityprint-project'
  version: 1
  savedAt: string
  title: string
  area: AreaSelection
  settings: ModelSettings
  palette: Palette
  scan?: ProjectScan
}

export async function saveProjectFile(project: Omit<CityprintProject, 'format' | 'version' | 'savedAt'>): Promise<string | null> {
  const payload: CityprintProject = {
    format: 'cityprint-project',
    version: 1,
    savedAt: new Date().toISOString(),
    ...project
  }
  const result = await api().saveProject(JSON.stringify(payload, null, 2), `${slugify(project.title)}.cityprint`)
  return result.saved ? result.path ?? 'Saved' : null
}

export async function openProjectFile(): Promise<CityprintProject | null> {
  const opened = await api().openProject()
  if (!opened) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(opened.contents)
  } catch {
    throw new Error('That file is not a valid Cityprint project.')
  }
  if (!parsed || typeof parsed !== 'object' || (parsed as CityprintProject).format !== 'cityprint-project') {
    throw new Error('That file is not a Cityprint project.')
  }
  return parsed as CityprintProject
}
