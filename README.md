# Cityprint Studio

> **New here?** Read the [plain-English explainer](EXPLAINER.md) — the big picture, diagrams and screenshots — or the [agent notes](AGENTS.md).


**A local-first desktop studio for turning any place into a watertight, multicolour 3D-printable city model.**

Cityprint is a standalone macOS app inspired by browser city-model generators, built for people who want:
- larger areas and no upload/download quotas,
- a proper desktop workspace for searching, choosing a framing and inspecting the model,
- 3MF / STL / GLB files made on their own machine,
- a repeatable headless command line for batch work.

It is **not** a wrapper around a website. Map and elevation data are fetched directly, cached locally, and turned into geometry in a Web Worker.

**Project docs:** [roadmap](docs/ROADMAP.md) · [project log](docs/PROJECT_LOG.md) · [height sources](docs/HEIGHT_SOURCES.md) · [non-Apple options](docs/NON_APPLE_OPTIONS.md) · [building mode](docs/BUILDING_MODE.md) · [Blender/Blosm workflow](docs/BLENDER_WORKFLOW.md) · [Polycam workflow](docs/POLYCAM_WORKFLOW.md) · [map data notes](docs/map-data-notes.md) · [GTA data strategy](docs/GTA_DATA.md) · [roof reconstruction](docs/ROOF_RECONSTRUCTION.md) · [private/licensed data](docs/PRIVATE_DATA.md)

![Cityprint Studio showing The Annex, Toronto](docs/model-preview.png)

Studio White, one filament, with 1,070 LiDAR roof planes:

![Studio White architectural print preview](docs/studio-white.png)

## What it does

- Search any town, address, landmark, coordinate pair or pasted **Apple Maps / Google Maps / OpenStreetMap share link**.
- Choose a rectangular, rounded, circular or hexagonal area; rotate and resize it directly on the map, or type exact ground dimensions.
- Build terrain, buildings, roads, railways, parks, land cover, water and trees from OpenStreetMap + Mapzen Terrarium elevation.
- In Toronto, measured building heights come from City of Toronto 3D Massing (OGL-Toronto): first use downloads 78 MB, then the local index is reused.
- Across the wider GTA, Auto tries HRDEM LiDAR automatically; outside the GTA it falls back to OSM.
- Elsewhere, OSM is the default; optional Microsoft global heights (CDLA) can be selected explicitly. Coverage and tile size vary by region.
- **HRDEM LiDAR** is available as an experimental source: 1 m DSM/DTM for measured ground and roof heights, selected from the NRCan STAC index and read as COGs on demand. The current Annex test uses TRCA-GTA 2023: 1,190 of 1,296 roofs sampled, 1,070 roof planes, watertight. House/apartment/civic scope tests also pass with 0 boundary edges.
- **Local scan reference** — import a Polycam GLB/OBJ/PLY/STL/ZIP, scale/rotate/offset it against the model, fit it to the selected footprint or solve a two-point alignment, and keep it out of the printable export until repaired. Project files save the scan path and transform, not the mesh data.
- **Measured roofs (experimental)** — optional server-side Roofer pass for HRDEM-covered buildings; LoD2.2/LoD1.3 with simple fallback. Requires the separate GPL Roofer service.
- **GTA landmarks and Canadian city presets** — Toronto, Mississauga, Hamilton, Ottawa, Montréal plus eight Toronto landmarks.
- **Building-part grouping** — parent footprint plus contained/relation parts, with buildings and parts counted separately.
- **Building mode** with House / Apartment / Civic / Custom presets, scope (building / lot / block), context margin, and a direct building-footprint picker.
- **Studio White** palette for the architectural-model look: every layer uses one warm-white filament, geometry read through light and shadow. The LiDAR/Studio White build is shown above.
- Trees are procedural and deterministic: bumpy deciduous canopies, stacked-cone evergreens and taller palm crowns, all closed printable shells.
- Set a print scale, pick a printer (Bambu Lab, Prusa, Creality, Elegoo, generic), and fit the model to the bed.
- Preview the actual printable mesh in 3D with per-part visibility, camera presets and mesh statistics.
- Colour each part for multicolour printing; switch between four palette themes or set every filament by hand.
- Export a **3MF** with one object per colour, **STL files per colour** in a zip, a **single STL**, or a **GLB** for Blender.
- Save a small `.cityprint` project with the area, settings, palette and title (the mesh is rebuilt on demand).
- Reuse cached OpenStreetMap/terrain data for fast, repeatable rebuilds.

## Requirements

- macOS on Apple Silicon (the bundled build is arm64)
- An internet connection for the first data download in an area
- Node.js 22+ and pnpm only if you want to run or build from source
- A 3D printer and a slicer if you want to print; the app targets 0.4 mm nozzles and 0.2 mm layers

## Use a packaged build

Prebuilt macOS arm64 releases are published on the [GitHub Releases page](https://github.com/platonic-solid/cityprint-studio/releases). Builds are ad-hoc signed but not notarised. On another Mac, right-click → Open the first time. The app stores its cache under `~/Library/Application Support/studio.cityprint.app/cache`.

On first launch it opens on a 1 km circle over The Annex in Toronto, matching the example area from the original inspiration. Press **Generate model** (⌘↵).

## Run from source

```bash
pnpm install
# Electron's postinstall sometimes needs approval in pnpm:
pnpm rebuild electron
pnpm dev
```

If the app is launched from a sandboxed shell, pass `--no-sandbox` to Electron for local development only.

For automated captures, run with `CITYPRINT_HIDDEN=1` and `--hidden`; the app stays off-screen and does not take focus.

Typecheck and test:

```bash
pnpm typecheck
pnpm test
```

Build the bundles and package:

```bash
pnpm build
pnpm run pack   # ad-hoc signed .app in release/mac-arm64
pnpm run dist   # DMG (requires a writable Electron cache; see scripts note below)
```

`electron-builder.yml` disables automatic Developer ID discovery so public builds are ad-hoc signed rather than tied to a local signing identity. If you want to distribute with your own Developer ID, remove `identity: null` and sign/notarise normally.

If packaging cannot use the default Electron cache, point electron-builder at the local Electron distribution:

```bash
CSC_IDENTITY_AUTO_DISCOVERY=false \
  pnpm exec electron-builder --dir --mac \
  -c.electronDist="$PWD/node_modules/electron/dist"
```

## Headless CLI

The same core can generate files without the UI. It uses the local cache and writes the same 3MF/STL files:

```bash
pnpm city -- \
  --center 43.6686,-79.405 \
  --width 1000 \
  --shape circle \
  --scale 0.11 \
  --out ~/Desktop/annex
```

Options include `--depth`, `--rotation`, `--title`, `--format 3mf|stl|stl-single|both`, `--no-parks`, `--no-trees`, `--no-water`, `--refresh` and `--help`. The CLI currently uses OSM heights only; the Toronto massing index is available to the GUI pipeline. The cache lives in `.cityprint-cache` next to the command.

## Blender

Choose **glTF for Blender** in the export dialog. The GLB is exported in **metres** (a 112 mm print becomes a 0.112 m object), with one material and one mesh per printable part: terrain, buildings, roads, parks, water, rail and trees. Import it with `File → Import → glTF 2.0`. The object metadata carries the attribution and generator name.

There are no textures: this is geometry for printing, not a photoreal render. The layer materials can be replaced or used as the basis for an architectural render. For a physically larger scene in Blender, scale the import by 1000 and treat the units as millimetres if that suits your scene.

## Blender and other map tools

See [docs/map-data-notes.md](docs/map-data-notes.md) for a short comparison of BlenderGIS, OSM2World, Blosm/Blender-OSM, Maps Models Importer and Cesium/Google 3D Tiles, and why only the open-data parts are used here.

## Data and licences

- **Buildings, roads, waterways, parks, trees:** © OpenStreetMap contributors, [ODbL](https://www.openstreetmap.org/copyright).
- **Toronto building heights:** City of Toronto 3D Massing, [Open Government Licence – Toronto](https://open.toronto.ca/open-data-licence/).
- **HRDEM LiDAR (optional):** Natural Resources Canada HRDEM, [Open Government Licence – Canada](https://www.canada.ca/en/government/open-data/open-government-licence-canada.html). Uses the newest intersecting HRDEM STAC project; the current Annex test is TRCA-GTA 2023.
- **Microsoft global heights (optional):** Building heights © Microsoft, [CDLA Permissive 2.0](https://cdla.dev/permissive-2-0/). Enable it explicitly in the Heights menu; coverage and tile size vary by region. The app writes the OpenStreetMap credit into the 3MF metadata and the STL bundle README.
- **Elevation:** [Mapzen Terrarium terrain tiles](https://registry.opendata.aws/terrain-tiles/) hosted by AWS Open Data. Attribution: Mapzen / AWS.
- **Street tiles:** © OpenStreetMap contributors. **Satellite tiles:** Imagery © Esri, Maxar, Earthstar Geographics.
- **Geometry, UI and exporters:** MIT.

The model is built locally. No Apple Maps, Google Maps or other proprietary mesh data is downloaded, extracted or included. The app can open an Apple Maps link or launch the current area in Apple Maps for visual reference, but Apple’s 3D map data is not available for export and its terms prohibit extraction/scraping. Similarly, the app does not use the Google Maps 3D Tiles or the Maps Models Importer workaround.

For a public or commercial use of an exported model, keep the OpenStreetMap credit with it and check the terrain/imagery terms for your jurisdiction.

## Current detail and the roadmap

OSM is excellent for footprints, street hierarchy, land use and water, but its building heights are inconsistent. The app uses OSM `building:levels` / `height` as the baseline, and in Toronto it matches each footprint to the City of Toronto **3D Massing** dataset (OGL-Toronto, 428k LiDAR-derived records).

On the current Annex test, **1,232 of 1,296 printed buildings (95%)** receive a measured `MAX_HEIGHT`; unmatched footprints fall back to OSM. The first Toronto build downloads 78 MB, then reuses an 8.6 MB local index. Roofs remain simple apex/hip forms for print robustness.

The next detail jumps are:

1. **Microsoft Global ML Building Footprints** heights (CDLA Permissive 2.0) — implemented as an explicit global option. Coverage varies; auto stays on OSM outside Toronto.
2. **Public LiDAR / DSM** adapters: NRCan HRDEM (Canada), USGS 3DEP (US), Environment Agency (UK), swisstopo (CH), AHN (NL), using `geotiff.js` range reads to sample 1 m terrain and roof heights.
3. **Overture Maps buildings** (ODbL) with `building_part` / `roof_shape` for richer geometry where available.
4. True gabled/hipped roof solids reimplemented from the S3DB vocabulary, after heights are trustworthy.

Each source is downloaded on demand and cached; the app is designed so the source can be added behind the existing height/terrain interfaces.

## How it works

```
OpenStreetMap API / Overpass ─┐
Toronto 3D Massing (DBF) ─────┼─→ cached local data
Mapzen Terrarium tiles ───────┘
geocoder / map tile cache ────┘
                               │
                      Web Worker (mesh generation)
                               │
        terrain TIN · buildings · roads · water
        parks · trees · rail · per-layer triangle shells
                               │
                  Three.js preview / 3MF / STL / GLB
```

- The main process handles network access, caching and native save dialogs.
- The renderer never needs a backend; the worker builds all geometry.
- Terrain is a constrained grid sampled onto a convex area, closed into a solid.
- Each printable part is a closed triangle shell; parts overlap slightly where the slicer should fuse them.
- The 3MF uses a materials palette and one object per colour. STL exports are binary and zipped.
- The GLB is the only y-up, metre-scale export; 3MF/STL stay z-up millimetres for slicers.
- Trees use three low-poly crown families and a per-tree deterministic seed, so a street does not look like a row of identical cones.

## Known limitations

- OSM coverage and height quality vary hugely by city. The model is only as detailed as the map.
- Roofs are simplified and roofs on very small/clipped footprints are flat.
- Terrain is 30 m class data; it is not a survey-grade surface.
- The map data API limits a single OSM API call to 0.25 deg². Larger selections fall back to Overpass, which can be slow or busy.
- Building interiors, bridge structures and complex roof planes are not modelled.
- The packaged app is unsigned and not notarised.
- macOS is the tested platform; the Electron source is portable, but the packaging scripts currently target arm64 macOS.

## Credits

Built with Electron, React, Three.js, MapLibre GL, polygon-clipping, earcut, Delaunator, fflate, pngjs and fast-xml-parser. Interface type: DM Sans, DM Mono and Instrument Serif (SIL OFL). The product is an independent local studio, not affiliated with Jarvizar City Model, Apple, Google, OpenStreetMap or any printer manufacturer.
