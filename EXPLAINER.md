# What is this? — Cityprint Studio

**In one sentence:** a Mac app that turns any place on Earth into a
**watertight, multicolour 3D-printable model of the city** — built entirely on
your own computer.

![Cityprint Studio showing The Annex, Toronto](docs/model-preview.png)

## The idea, in everyday terms

You've seen those websites where you type a city name and get a little 3D city
you can print. Cityprint Studio is the same idea, but as a **desktop
workspace** — so you can pick a bigger area, see exactly what will be printed,
colour it however you like, and download files straight to your Mac. There's no
upload, no queue, no account.

Here's the whole journey, six steps:

![From a place on the map to a 3D-printable city](docs/diagram-pipeline.svg)

## What happens at each step

1. **Search** — type a town, an address, a landmark or a coordinate pair, or
   paste an Apple Maps / Google Maps / OpenStreetMap share link. It opens the
   map there.
2. **Frame** — draw the area you want on the map: rectangle, rounded rectangle,
   circle or hexagon. Rotate and resize it by dragging, or type exact ground
   dimensions. Pick a print scale and your printer (Bambu Lab, Prusa, Creality,
   Elegoo, generic) and it fits the model to the bed.
3. **Fetch** — the app downloads the free map data (OpenStreetMap) and height
   data (elevation, plus Toronto's measured building heights, or HRDEM LiDAR
   where available). It caches it locally, so doing it again is fast.
4. **Build** — a background worker turns all that into geometry: terrain,
   buildings, roads, railways, parks, land cover, water and little procedural
   trees (bumpy deciduous, cone evergreens, palm crowns).
5. **Preview & colour** — you spin the *actual printable mesh*, toggle layers
   and read mesh statistics. Want an architectural look? **Studio White** makes
   every layer one warm-white filament so the shape reads through light and
   shadow. Otherwise colour each part for multicolour printing.
6. **Export** — a **3MF** with one object per colour, **STL files per colour**
   in a zip, a single STL, or a **GLB** for Blender. Save a small `.cityprint`
   project (the settings, not the mesh — it rebuilds on demand).

![Studio White, one filament, with 1,070 LiDAR roof planes](docs/studio-white.png)

## Why it might matter to you

- **Bigger areas, no quotas.** You are limited by your own disk and patience.
- **Measured heights where they exist.** In Toronto and the GTA the app can use
  real LiDAR height data instead of guessing from OSM, so roofs and towers look
  right. (In the Annex test: 1,190 of 1,296 roofs sampled, 1,070 roof planes,
  watertight.)
- **A print-first workflow.** Mesh statistics and per-part visibility show you
  the mesh a slicer will see. Export directly to a multicolour print.
- **Repeatable batch work** via a headless command line.

## What you need

- macOS on Apple Silicon (the bundled build is arm64)
- Internet for the first data download in an area
- Node.js 22+ and pnpm *only* if you run from source
- A 3D printer and a slicer if you want to print (targets 0.4 mm nozzle, 0.2 mm layers)

## What it is not

- **Not a wrapper around a website.** Data is fetched directly, cached locally,
  and turned into geometry in a Web Worker.
- **Not a CAD application.** It builds a city from map data; measured roofs
  (LoD2.2/LoD1.3 via Roofer) are an *experimental* optional server pass.

## Where to look next

- [README](README.md) — the full feature list and how to run it
- [docs/ROADMAP.md](docs/ROADMAP.md), [docs/PROJECT_LOG.md](docs/PROJECT_LOG.md)
- [docs/HEIGHT_SOURCES.md](docs/HEIGHT_SOURCES.md), [docs/BUILDING_MODE.md](docs/BUILDING_MODE.md)
- `docs/` also covers Blender/Blosm, Polycam, roof reconstruction and private data.
