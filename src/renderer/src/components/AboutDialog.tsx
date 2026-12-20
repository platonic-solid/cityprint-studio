import { useEffect, useState } from 'react'
import { ExternalLink, HardDrive, Keyboard, ServerOff, X } from 'lucide-react'
import type { AppInfo } from '@shared/types'
import { api } from '@/env'
import { useApp } from '@/state'
import { Logo } from './ui'

const SHORTCUTS = [
  ['Generate model', '⌘ ↵'],
  ['Export', '⌘ E'],
  ['Save project', '⌘ S'],
  ['Map / 3D view', 'M / 3'],
  ['Search', '/'],
  ['Fit area', 'F']
]

export function AboutDialog() {
  const { aboutOpen, setAboutOpen } = useApp()
  const [info, setInfo] = useState<AppInfo | null>(null)

  useEffect(() => {
    if (!aboutOpen) return
    api().appInfo().then(setInfo).catch(() => setInfo(null))
  }, [aboutOpen])

  useEffect(() => {
    if (!aboutOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAboutOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [aboutOpen, setAboutOpen])

  if (!aboutOpen) return null

  return (
    <div className="modal-backdrop" onPointerDown={(event) => event.target === event.currentTarget && setAboutOpen(false)}>
      <div className="about-modal" role="dialog" aria-modal="true" aria-labelledby="about-title">
        <header className="modal-head">
          <div className="about-brand">
            <Logo />
            <div>
              <p className="modal-kicker">Local-first city models</p>
              <h2 id="about-title">About Cityprint Studio</h2>
            </div>
          </div>
          <button type="button" className="modal-close" onClick={() => setAboutOpen(false)} aria-label="Close">
            <X size={18} />
          </button>
        </header>

        <div className="about-body">
          <section>
            <h3>What it does</h3>
            <p>
              Cityprint turns any place into a watertight, multicolour 3D print. Buildings, streets, water, parks and trees are
              separate printable parts. The geometry is built on this Mac from open map and elevation data; nothing is uploaded
              and there are no accounts or download limits.
            </p>
          </section>
          <section>
            <h3>Data & attribution</h3>
            <div className="credit-row">
              <div>
                <strong>OpenStreetMap</strong>
                <p>Buildings, roads, waterways, parks and trees. © OpenStreetMap contributors, under the ODbL.</p>
              </div>
              <button type="button" onClick={() => api().openExternal('https://www.openstreetmap.org/copyright')}>
                Licence <ExternalLink size={12} />
              </button>
            </div>
            <div className="credit-row">
              <div>
                <strong>City of Toronto 3D Massing</strong>
                <p>Building heights in Toronto, from the City’s LiDAR-derived 3D massing dataset. Contains information licensed under the Open Government Licence – Toronto.</p>
              </div>
              <button type="button" onClick={() => api().openExternal('https://open.toronto.ca/dataset/3d-massing/')}>
                Licence <ExternalLink size={12} />
              </button>
            </div>
            <div className="credit-row">
              <div>
                <strong>NRCan HRDEM LiDAR</strong>
                <p>1 m DSM/DTM from the National HRDEM mosaic. Contains information licensed under the Open Government Licence – Canada.</p>
              </div>
              <button type="button" onClick={() => api().openExternal('https://datacube.services.geo.ca/stac/api/collections/hrdem-lidar')}>
                Source <ExternalLink size={12} />
              </button>
            </div>
            <div className="credit-row">
              <div>
                <strong>Microsoft building heights</strong>
                <p>Optional global building heights from Microsoft Global ML Building Footprints. Building heights © Microsoft, CDLA Permissive 2.0.</p>
              </div>
              <button type="button" onClick={() => api().openExternal('https://github.com/microsoft/GlobalMLBuildingFootprints')}>
                Source <ExternalLink size={12} />
              </button>
            </div>
            <div className="credit-row">
              <div>
                <strong>Mapzen Terrarium on AWS</strong>
                <p>Ground elevation, hosted as open data by Amazon Web Services and the Mapzen project.</p>
              </div>
              <button type="button" onClick={() => api().openExternal('https://registry.opendata.aws/terrain-tiles/')}>
                Source <ExternalLink size={12} />
              </button>
            </div>
            <div className="credit-row">
              <div>
                <strong>Map tiles</strong>
                <p>Street tiles © OpenStreetMap contributors. Satellite imagery © Esri, Maxar and Earthstar Geographics.</p>
              </div>
              <button type="button" onClick={() => api().openExternal('https://www.esri.com/en-us/legal/terms/full-master-agreement')}>
                Terms <ExternalLink size={12} />
              </button>
            </div>
            <p className="about-fine">
              Models you export are derivative data. Keep the OpenStreetMap credit with any model you share publicly.
            </p>
            <p className="about-fine">
              Apple Maps is linked from the Place panel as a convenience only. Apple’s 3D map data is not downloaded, extracted,
              or included in a model.
            </p>
          </section>
          <section className="about-grid">
            <div>
              <h3>
                <Keyboard size={15} /> Shortcuts
              </h3>
              <dl className="shortcuts">
                {SHORTCUTS.map(([label, keys]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{keys}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <div>
              <h3>
                <ServerOff size={15} /> No cloud
              </h3>
              <p>
                The only network requests are place search, map tiles, OpenStreetMap data, terrain tiles and (in Toronto) the City’s 3D Massing download. Everything is cached
                locally, so a generated model rebuilds without downloading the same data again.
              </p>
              {info && (
                <div className="app-info">
                  <span>Version {info.version}</span>
                  <span>Electron {info.electron}</span>
                  <span>Chrome {info.chrome}</span>
                </div>
              )}
            </div>
          </section>
          <section>
            <h3>
              <HardDrive size={15} /> Local cache
            </h3>
            <p className="cache-path">{info?.cacheDir ?? 'Local application support folder'}</p>
            <p className="about-fine">
              Map data is stored as readable JSON; terrain and map tiles are cached as images. You can delete the cache folder at
              any time. Projects saved with <code>.cityprint</code> hold every setting but not the mesh, so they stay small.
            </p>
          </section>
        </div>
        <footer className="modal-foot about-foot">
          <span>Made for the love of cities and small plastic buildings.</span>
          <button type="button" className="modal-primary" onClick={() => setAboutOpen(false)}>
            Back to the map
          </button>
        </footer>
      </div>
    </div>
  )
}
