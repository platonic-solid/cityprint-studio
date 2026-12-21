# AGENTS.md — cityprint-studio

Machine-readable summary for AI agents.

## What this is

- **Kind:** standalone Electron + React + TypeScript desktop app (macOS arm64).
- **Does:** turns a place/area into a watertight, multicolour 3D-printable city
  model; exports 3MF / STL / GLB; saves `.cityprint` projects; headless CLI.
- **Local-first:** data fetched directly, cached under
  `~/Library/Application Support/studio.cityprint.app/cache`. No account, no upload.
- **License:** MIT (see LICENSE); third-party notices in NOTICE.md.

## Stack

Electron 34 · React 19 · TypeScript · three.js · maplibre-gl · zustand ·
electron-vite · electron-builder · vitest; geometry libs: earcut, delaunator,
polygon-clipping, geotiff, proj4, pngjs, fflate, fast-xml-parser.
Geometry generation runs in a Web Worker.

## Commands (from repo root)

```sh
pnpm install
pnpm rebuild electron     # if Electron's postinstall needed approval
pnpm dev                  # electron-vite dev
pnpm typecheck            # tsc --noEmit (node + web)
pnpm test                 # vitest run
pnpm build                # electron-vite build
pnpm pack                 # electron-vite build && electron-builder --dir && pnpm run sign
pnpm dist                 # electron-vite build && electron-builder --mac dmg
pnpm cli  ...             # tsx src/cli/index.ts (headless city generation)
```

Automated captures: run with `CITYPRINT_HIDDEN=1` and `--hidden` (off-screen, no focus).
Sandboxed shell: pass `--no-sandbox` to Electron for local dev only.

## Layout

```
src/main/           Electron main process + services (tiles, http, ...)
src/renderer/       React app (UI, map, 3D preview)
src/preload/        preload bridge
src/shared/         shared types/geometry helpers
src/cli/            headless CLI entry
server/roofer_service.py   optional experimental Roofer LoD2.2 service (GPL)
scripts/            inspection + test scripts (heights, lidar, roofs, exports, ...)
docs/               ROADMAP, PROJECT_LOG, HEIGHT_SOURCES, BUILDING_MODE,
                    map-data-notes, GTA_DATA, ROOF_RECONSTRUCTION,
                    BLENDER_WORKFLOW, POLYCAM_WORKFLOW, PRIVATE_DATA, ...
docs/*.png          README screenshots (model-preview.png, studio-white.png)
docs/diagram-pipeline.svg   big-picture flow diagram
captures/           historical UI/model captures (do not edit)
electron-builder.yml, electron.vite.config.ts, tsconfig*.json
```

## Data sources

| Source | Used for | Notes |
| --- | --- | --- |
| OpenStreetMap | buildings, roads, rail, parks, land cover, water | default everywhere |
| Mapzen Terrarium | terrain elevation | tiles |
| City of Toronto 3D Massing (OGL) | measured building heights, Toronto only | 78 MB first download, then local index |
| HRDEM LiDAR (NRCan STAC, TRCA/GTA 2023) | 1 m DSM/DTM ground + roof heights | experimental; COG reads on demand; western GTA `Auto` tries it |
| Microsoft global heights (CDLA) | optional heights outside GTA | explicit selection only |
| Polycam GLB/OBJ/PLY/STL/ZIP | local scan reference (alignment, not exported raw) | project stores path + transform, not mesh |

## Key facts / invariants

- Default launch view: 1 km circle over The Annex, Toronto; **Generate model** is ⌘↵.
- Palettes: four themes + hand-set filament per part; **Studio White** = one filament.
- Exports: **3MF** (one object per colour), **STL per colour** (zip), single **STL**, **GLB**.
- `.cityprint` project = area + settings + palette + title only (mesh rebuilt on demand).
- Trees are procedural and deterministic; all closed printable shells.
- Target printer profile: 0.4 mm nozzle, 0.2 mm layers.
- Screens: Map and 3D model tabs; left panel = Place / Area / Print & scale.

## Things to be careful about

- Do not claim other platforms: packaged build is macOS arm64 (Apple Silicon) only.
- Do not describe it as uploading data or a website wrapper.
- Roofer/measured roofs are experimental and need a separate GPL service.
- LiDAR / massing coverage is limited to Toronto/GTA; elsewhere heights fall back to OSM.
- Large binary captures exist under `captures/`; don't regenerate them unless asked.
