# Project log

A running record of what changed, what was verified, and what was decided. Newest first.

## 2026-11-18

### Two-point scan alignment
- Added a two-point similarity solver in `src/renderer/src/lib/scanAlignment.ts` with unit tests for translation/scale, quarter-turn rotation and coincident points.
- Scan panel now starts **Two-point align**: click two scan points in 3D (raycast against the scan), then the same two map points (converted through the area frame and print scale). Scale, rotation and X/Z offset are written back to the scan transform.
- Alignment banners show progress and cancel; failed alignments reset the map-point step.
- Still reference-only; no export/union.

### Roofer area integration (final experimental policy)
- Found and fixed triangle winding: earcut projection could flip roof/wall triangles, which front-face culling rendered as hollow fragments.
- Final policy: LoD2.2 for single-footprint Building mode; LoD1.3 for Area mode and failed LoD2.2; simple grouped fallback for relation/part subjects.
- 80 m test area: 13 of 14 buildings measured, 75 planes, **0 boundary/0 non-manifold** across all measured meshes; footprint 173.9 × 160.4 mm.
- City Hall: simple grouped fallback, 3 clean towers, 202.8 × 200.8 mm.
- Measured roofs remain opt-in; simple remains default.

### Roofer area integration (experimental) — LoD1.3 result
- Added per-building LoD1.3 retry after LoD2.2 quality rejection.
- 80 m test area: 13 measured roofs / 81 planes (up from 4), but visual quality still mixed.
- City Hall: 3 measured roofs / 44 planes, visually unacceptable fragments.
- Root cause: 1 m HRDEM is far below Roofer's ~10 pts/m² assumption; LoD1.3 is more stable but not enough for civic buildings. Not packaged.

- Added area-wide point builder, main-process Roofer IPC, measured-roof setting and mesh replacement.
- Batch output was initially exploded/floating; added coordinate normalisation, footprint-centre alignment, height-envelope filtering, earcut triangulation and per-mesh height/consistency gates.
- 80 m test area: 14 candidates, **4 measured roofs/46 planes retained**, rest simple fallback. Still experimental; not packaged.
- Per-building quality and 1 m point-cloud contamination remain the blockers. Goal active.

### Roofer roof reconstruction search
- Evaluated open reconstructors: **Roofer/3DBAG** (LoD2.2, point cloud + footprint, macOS arm64 binary), **City3D** and **Polyfit** (GPL, heavier), and a custom measured heightfield cap.
- Installed Roofer 1.0.0 on the development Mac. Verified a synthetic cross-gable (2 planes) and test-property HRDEM input: **12 roof planes, 1 ridge, 0.18 m RMSE**, 248 vertices/148 triangles, 0.46 s end-to-end.
- Added isolated GPL service `server/roofer_service.py` and `server/README.md`; app/MIT code not linked.
- Service runs on `localhost:8765` (`/health`), no auth, LAN-only.

### Roof diagnosis and source-priority fix
- Test-property diagnosis: Auto selected Toronto massing, producing a flat box; HRDEM gives one simple roof plane; OSM has no roof tags. The Polycam scan contains the complex roof but is unaligned.
- Changed Auto: Building mode + roof planes prefers HRDEM LiDAR even inside Toronto; Area views keep Toronto massing. Explicit sources still override.
- Added `docs/ROOF_RECONSTRUCTION.md` with the measured-roof-cap plan: multi-plane DSM fitting, closed solid, `roof:angle`/`direction` support, and scan QA.

### Building-part grouping
- Building-only scope now keeps the selected/nearest parent plus contained `building:part` ways, and attaches relation members through `parentId` for `type=building` relations.
- Fixed the focus candidate filter so a relation outline that is itself tagged `building:part` (Toronto City Hall) is still selectable.
- Added `buildingParts` to model stats; the UI reports buildings and parts separately.
- City Hall test: 1 building / 3 parts, 736 building triangles, print height 17.15 mm, **0 boundary edges**; internal nonmanifold faces are expected from overlapping parts.

### Blender/DCC research completed
- OSM2World (MIT) is the best open S3DB feature reference; BlenderGIS and Blosm are GPL and must not be copied into this MIT app. Google/Cesium/Maps Models Importer are display-only and forbidden for export.
- Concrete gaps: group `building:part`/relations as one subject; handle more roof tags (`roof:angle`, `roof:direction`, `roof:orientation`, `min_height`); physical OSM credit; national CityJSON LOD2 where available.
- Updated `docs/NON_APPLE_OPTIONS.md`; no app/runtime change, so the current release remains valid.

### Private/licensed data policy
- Documented local-only use of owned/licensed LiDAR, DSM/DTM, footprints and scans. Private data must not be bundled, redistributed or used to bypass service terms/DRM.
- Implementation order: local GeoTIFF DSM/DTM provider, local vector heights, LAS/LAZ point cloud, point-cloud rendering. Existing mesh scan import already supports local OBJ/GLB/PLY/STL/ZIP.
- Added `docs/PRIVATE_DATA.md`.

### GTA-first presets and auto heights
- Replaced the non-Canadian quick-city chips with Mississauga, Hamilton, Ottawa and Montréal; kept Toronto.
- Added eight GTA landmark presets: CN Tower, Toronto City Hall, Casa Loma, ROM, Distillery District, Union Station, St. Lawrence Market, Flatiron.
- Auto height source now: Toronto 3D Massing inside Toronto → HRDEM LiDAR across a broad GTA bbox → OSM fallback. Explicit sources still override.
- This matches the actual focus: Canadian cities, GTA landmarks and printable buildings.
- Added `docs/GTA_DATA.md` with source priority and remaining landmark-detail gaps.

### Non-Apple data comparison
- Reviewed the BlenderArtists Nokia/HERE thread and HERE's current EULA. Nokia Maps is HERE; its 3D tiles are commercially licensed, not open. The thread's scraper did not grant reuse; Stamen had a specific arrangement.
- Concluded OSM remains the right base because of ODbL reuse, editability and composability, despite weaker height coverage. HERE's richer curated 3D is not a legal printable source here.
- Documented unexplored open options: Overture buildings, national/city CityGML LoD2, uMORPH global LoD1, and national LiDAR beyond HRDEM. Added `docs/NON_APPLE_OPTIONS.md`.

### Scan inventory and ZIP import
- Added Polycam ZIP import: extracts the preferred OBJ/GLB/PLY/STL entry in the main process, so textured ZIP downloads work without manual unpacking.
- Verified a porch-scan ZIP: 6.9 × 6.8 × 6.1 source units, loaded as OBJ reference with dimensions shown.
- Inventory: four local reference scans covering property exteriors and garage/porch features (6–24 m across). All metric/y-up; feature/property scans need manual alignment rather than bbox-to-footprint fit.

### Property scan test
- Imported a property-exterior OBJ: 19 MB OBJ, 124k vertices, 166k faces, 9 textured materials, bbox **24.0 × 18.65 × 8.9 m**.
- The OBJ is already metric and y-up; default House scale 2 mm/m gives a 48 mm property footprint, which is the correct starting scale.
- The scan covers the property, not only the house. “Fit bbox to footprint” would over-scale it; added **Use print scale** and a warning. Manual rotation/offset is still required for alignment.
- The reference layer renders as a translucent overlay; it remains outside exports.

### Polycam reference persistence and footprint fit
- Project files now include the scan **path and transform** (name, format, scale, rotation, offsets, opacity, visibility, dimensions). The mesh bytes are not embedded.
- Opening a project restores the scan from its path; if the file moved, the project still opens with a missing-scan toast.
- Added **Fit scan to footprint**: derives the selected building bbox from its lon/lat rings and the current print scale, then sets a starting scan scale.
- The reference layer remains out of exports.

### Polycam reference import (first slice)
- Added `scan:open` IPC and a local GLB/GLTF/OBJ/PLY/STL importer (250 MB cap).
- Added a 3D reference group with mm/unit scale, Y rotation, X/Z offset, lift, opacity, visibility and remove.
- The overlay is centered at the city origin and is intentionally **not** in 3MF/STL/GLB exports or the saved project yet.
- Verified importer with a local OBJ cube: file appeared as a reference overlay, scale defaulted to the House preset's 2 mm/unit, no parse error.
- Updated `docs/POLYCAM_WORKFLOW.md`; manifold repair/union remains the next step.

### LiDAR roof planes (first pass)
- Inferred roof form from DSM−DTM samples: least-squares plane residual/gradient for shed vs ridge, height relief for flat vs pitched, OSM `roof:shape` and footprint aspect for gable vs hip.
- Flat roofs keep the wall cap. Pitched roofs use an integrated closed apex/hipped shell sharing the eave ring.
- Strict rectangular gable/shed roofs are attempted as closed solids with bottom caps. Every candidate is checked for open boundary edges; failures are rebuilt as the proven integrated apex. This keeps the whole buildings layer watertight on clipped footprints.
- Result on the Annex LiDAR test: 1,190 LiDAR-matched buildings, **1,070 roof planes**, 47,905 building triangles, **0 open boundary edges** across all layers; 197 zero-area degenerate triangles remain (ignored by slicers).
- The existing "Roof planes" toggle turns the geometry off; the source line reports roof-plane count.
- Building-scale tests, all with LiDAR and **0 boundary edges**: House 80 m/building-only → 1 building, 1 roof plane; Apartment 220 m/lot → 125 buildings, 35 roof planes; Civic 400 m/block (City Hall) → 230 buildings, 27 roof planes. The House roof geometry is 14 triangles; apartment 3,913; civic 7,587.

### Direct building footprint picker
- Building mode now fetches a small OSM patch after a map click, parses it locally, finds the containing footprint (or nearest within 15 m), stores its exact OSM id and lon/lat rings, recenters/zooms the area, highlights it, and filters the print by that id.
- Clicking a building switches from 3D back to the map and requests focus. A missing selected id falls back with a warning.
- End-to-end test: clicked a building in Toronto; selected label appeared; generation produced exactly 1 building at 160 mm with 97,534 triangles (OSM source).
- Updated `docs/BUILDING_MODE.md`.

### Building mode (subject/context)
- Added `SubjectSettings` (`mode`, `preset`, `scope`, `marginM`) to project settings.
- New Building tab alongside Area. House (80 m, building only, 2 mm/m), Apartment (220 m, lot +24 m, 0.8 mm/m), Civic (400 m, block, 0.5 mm/m), Custom.
- Generator selects the OSM non-part footprint nearest the map centre; filters the buildings layer only for building/lot/block. Terrain/roads/parks/trees remain as context and can be toggled.
- Added a map-centre picker and a hint that presets are starting points, not building classification.
- Test: 80 m house preset, building-only scope → 1 building, 160 mm print, 97,690 triangles; lot scope → 7 buildings in the same test area.
- Documented limitations and the next picker/detection/part-grouping steps in `docs/BUILDING_MODE.md`.

### HRDEM LiDAR terrain and roof provider (prototype)
- Found the NRCan HRDEM STAC item `TRCA-GTA_2023-1m`: public 1 m DSM/DTM Cloud-Optimized GeoTIFFs on `canelevation-dem.s3.ca-central-1.amazonaws.com`.
- Confirmed CRS EPSG:3979 (NAD83(CSRS) / Canada Atlas Lambert) and tested a 1.2 km window: ~1 s remote range read, 512–1024 px.
- Added `src/main/services/lidar.ts`: projects the area bbox, reads DSM and DTM through `geotiff` range requests, resamples to at most 1024 px, flips to south-up, handles nodata, writes an 8 MB `LID1` cache grid.
- Added `heightSource: 'lidar'`, UI option **HRDEM LiDAR — GTA 2023 (experimental)**, progress, terrain replacement (DTM), 75th-percentile roof sampling (DSM−DTM) inside each footprint, and OGL-Canada attribution.
- Annex test: **1,190 of 1,296 printed buildings (92%)** received LiDAR roof heights; terrain relief 11.5 m; 221,868 triangles; print height 12.6 mm; **0 boundary edges** on all layers; 36 zero-area degenerate building triangles.
- Packaged app test with a fresh user data dir and no LiDAR cache succeeded against the remote COG, producing the same 1,190 roofs.
- Generalized: `fetchLidarGrid` now queries the HRDEM STAC items by bbox, chooses the newest project with the largest overlap, and reads its DSM/DTM assets. The Annex resolves to `TRCA-GTA_2023-1m`.
- The grid is 1 m source resampled to ~1.46 m for the Annex; it is a roof/ground surface, not façade detail. Polycam remains the path to façade detail.
- Added a **Studio White** palette: every layer uses the same warm-white filament, so the filament count is 1 and geometry reads through light/shadow.
- Fixed the filament count to count distinct colours, not layers; Studio White no longer triggers the 6-filament warning.
- Final packaged Studio White + HRDEM LiDAR capture: 1,296 buildings, 1,190 LiDAR roofs, 221,868 triangles, 12.6 mm, 2.0 s. Screenshot: `docs/studio-white.png`.
- Added `docs/POLYCAM_WORKFLOW.md` with the scan alignment/repair plan.

### Microsoft global height provider (experimental)
- Added `microsoft` to `heightSource` and an explicit **Microsoft global heights (experimental)** option.
- Microsoft tile service: reads the 2026-08-13 `dataset-links.csv` (6.4 MB), computes L9 quadkeys, downloads all parts for intersecting tiles, streams `.csv.gz` GeoJSONL through `readline`/gunzip, keeps polygon centroids + positive heights, and writes a compact `MSP1` index per quadkey.
- Licence: Building heights © Microsoft, CDLA Permissive 2.0; added to About and export attribution.
- Manhattan 700 m test: one **126.6 MB** tile (1.3M features), only **34 positive height points** in view and **46 of 620** OSM buildings matched. The mesh validated watertight, but this confirms coverage is region-dependent and the tile download is too large to trigger automatically.
- Decision: `auto` uses **Toronto** inside Toronto and **OSM** elsewhere. Microsoft is explicit-only, so a non-Toronto build never silently downloads a 100+ MB tile. The option remains useful in regions with good height coverage.
- Added `heightProviderFor` unit tests (auto Toronto / auto OSM / explicit sources).
- Packaged UI smoke test confirmed the final Heights menu: Auto, OSM only, Toronto 3D Massing, Microsoft global heights (experimental).

### Toronto height provider (implemented and packaged)
- Added `ModelSettings.heightSource` (`auto` / `osm` / `toronto`), default `auto`.
- Added a main-process Toronto 3D Massing service: one-time 78 MB download from Toronto Open Data, DBF extraction, a compact 8.6 MB local index, and a bbox query for the renderer.
- The DBF carries `LONGITUDE`, `LATITUDE` and `MIN/MAX/AVG_HEIGHT`; the 200 MB shapefile geometry is not needed.
- The worker matches OSM building centroids to the nearest Toronto point within 30 m (grid-accelerated), uses `MAX_HEIGHT` with `AVG_HEIGHT` fallback, and skips `building:part` entries so parts keep their OSM detail.
- Annex test: 1,622 massing candidates, **1,232 of 1,296 printed buildings matched (95%)**; 221,868 triangles; print height 12.26 mm; generation 0.64 s with a warm index.
- Added a Heights selector and note in the Place panel, download/index progress in the generation overlay, a source line in the 3D preview, and an OGL-Toronto credit in About, the 3MF metadata and the STL bundle.
- Validation with the measured heights: base/roads/parks/rail/trees have 0 boundary edges; buildings have 0 boundary edges and 36 zero-area degenerate triangles. Some nonmanifold overlaps remain, as expected for fused colors.
- Packaged-app test: seeded only the 78 MB ZIP into a fresh user data dir; the packaged app extracted the DBF, built the 8.6 MB index, and generated 1,232 measured heights. This verifies `fflate`, IPC, and the main-process service ship correctly.
- Export smoke test with measured heights: 3MF 4.09 MB, STL zip 3.43 MB, GLB 16.0 MB, `glTF` magic.
- Final release zip: 97 MB, SHA-256 `6bbe2425fc482743aa1644c53ad3a64824ed818fc1ebf6c448a84c47b70a7d71`.
- Added `fflate` to production dependencies for ZIP extraction in the main process.
- Test script: `scripts/test-heights.ts`; validator now accepts `CITYPRINT_TEST_DIR`.

### Packaging and release
- Built the Electron app for macOS arm64; output at `release/mac-arm64/Cityprint Studio.app`.
- `electron-builder` could not write its Electron cache to `~/Library/Caches/electron` in this sandbox. Packaging works with `-c.electronDist="$PWD/node_modules/electron/dist"`.
- `hdiutil` is blocked by the sandbox, so DMG creation fails. The deliverable is an ad-hoc signed zip: `release/Cityprint-Studio-0.1.0-arm64.zip`.
- Added a no-window test mode: `CITYPRINT_HIDDEN=1 ... --hidden`. It hides the Dock icon and skips showing the BrowserWindow, so captures do not steal focus. Normal launches are unchanged.
- Set `backgroundThrottling: !headless` so a normal minimized app stays cheap, while the hidden test renderer stays awake.

### Detail work
- Added procedural tree crowns: bumpy deciduous canopies, stacked-cone evergreens, and taller palm forms. Variation is deterministic from the OSM tree ID. This is inspired by the technique in [Lim Chee Aun's Apple Maps tree article](https://cheeaun.com/blog/2021/11/replicating-3d-trees-apple-maps/), with original geometry.
- Kept the roof strategy deliberately conservative after testing: a closed apex roof over the wall opening is watertight on clipped footprints. A more elaborate gabled test produced open boundary edges on a handful of footprints, so it was not shipped.
- GLB export is now in **metres** with one mesh/material per printable layer, making Blender import physically correct. 3MF/STL remain in millimetres.
- Added a headless CLI (`pnpm city` / `pnpm cli`) for batch 3MF/STL generation.

### Verification
- Server generation test: 575 buildings, 109k triangles before tree work; latest tree test is 114k triangles with 88 trees.
- `scripts/validate.ts` ignores zero-length edges from degenerate triangles. Latest result: base/roads/parks/rail/trees have **0 boundary edges**; buildings have **0 nonzero boundary edges** and 30 zero-area degenerate triangles. Nonmanifold counts remain where colored parts overlap, which is expected.
- In-app export smoke test: 3MF ~4.1 MB, STL zip ~3.4 MB, GLB ~16 MB, magic `glTF`.
- Typecheck passes for both the node and web projects. Vitest provider smoke test passes.

### Blosm inspection
- Found the purchased **Blosm 2.7.9** add-on at `~/Library/Application Support/Blender/4.2/scripts/addons/blosm`.
- It is the premium version, licensed **GPL-3.0** (the manifest says GPL-2.0-or-later; the bundled LICENSE is GPLv3). It imports OSM, terrain, satellite overlays, Google 3D Tiles, and generic 3D Tiles.
- Blender itself was not found in `/Applications` or `~/Applications`; only the add-on directory exists. It needs Blender 4.2+ for actual imports.
- Blosm is useful as a **reference/QA renderer**, especially its S3DB handling (`building:part`, `min_height`, `roof:height`, roof profiles). It is not linked into this MIT app and its code is not copied.
- Its Google 3D Tiles layer requires a Google API key and is presentation data; it is explicitly excluded from the printable pipeline.

### Toronto massing feasibility check
- Downloaded the 2025 City of Toronto 3D Massing shapefile on the server: 78 MB zip, 200 MB `.shp`, 79 MB `.dbf`.
- Parsed the DBF: **428,184 features**, all with heights; 413,030 Lidar-Derived. It carries `LONGITUDE`/`LATITUDE` and `MIN/MAX/AVG_HEIGHT`, so a centroid join does **not** need the large `.shp` geometry.
- In the 1 km Annex bbox: **1,392** records, median `MAX_HEIGHT` **13.83 m**, p90 **23.0 m**. That is a strong match for the current 1,296 OSM footprints.
- Decision: Toronto massing is the first height provider. Download once, parse only the DBF, build a grid index, cache; use `MAX_HEIGHT` for massing and `AVG_HEIGHT` as fallback.

### Decisions
- Open data only in exported geometry. Apple/Google proprietary meshes are not extracted or included.
- The app remains MIT-licensed; Blosm remains a separate GPL add-on.
- Heights are the next priority, not more roof decoration. The current apex roof is adequate at print scale; measured heights will matter more.

## 2026-11-17

- Initial Electron/React/TypeScript app, MapLibre map, OSM API + Overpass fallback, Terrarium terrain, worker mesh generation, Three.js preview, 3MF/STL/GLB exporters, project save/load.
- Replaced an open gabled-roof experiment with a closed hip/apex roof after mesh validation showed boundary edges.
- Fixed OSM building-way parsing, `polygon-clipping` ESM interop, tile caching, and the Electron launch environment.
