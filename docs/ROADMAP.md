# Roadmap

## Data focus

Primary: Canadian cities, especially the GTA. Global sources remain available, but are not the product's priority.

## Phase 0 — local studio (done)

- Search, map, area shapes/rotation, scale/printer fit.
- OSM + Terrarium data, local cache.
- Worker mesh generation, Three.js preview, six-colour palettes.
- 3MF, STL-per-colour zip, single STL, GLB.
- `.cityprint` projects, CLI, packaged macOS app.

## Phase 1 — measured building heights (in progress)

The goal is to replace guessed heights with measured heights while keeping the printable mesh watertight and attribution intact.

### 1. Height-provider interface (done for Toronto)
- Added `heightSource` to project settings: `osm` (default), `toronto-massing`, `microsoft`, `none`.
- Main-process provider interface: `prepare(bbox)`, `lookup(buildings)`, `attribution`.
- Cache per source/area; progress events; fall back to OSM on failure with a warning.
- UI: “Building heights” selector with source, coverage, size and licence text.
- Persist the source in `.cityprint` projects.
- Done: `auto` / `osm` / `toronto`, progress UI, fallback toast, attribution. Acceptance: switching sources cannot break generation.

### 2. Toronto 3D Massing adapter (done)

Implemented in `src/main/services/torontoMassing.ts`. Annex result: 1,232 of 1,296 printed buildings matched (95%).
- Source: City of Toronto Open Data, dataset `3d-massing`. The HTML page currently shows “Retired”, but the CKAN API is active and lists a 2025 shapefile:
  - `3DMassingShapefile_2025_WGS84.zip`, 81,415,175 bytes, last modified 2025-12-02.
  - CKAN: `https://ckan0.cf.opendata.inter.prod-toronto.ca/api/3/action/package_show?id=3d-massing`
  - Licence: Open Government Licence – Toronto.
- Use the DBF only: it already carries `LONGITUDE`, `LATITUDE`, `MIN_HEIGHT`, `MAX_HEIGHT`, `AVG_HEIGHT` and `HEIGHT_SRC`; the 200 MB `.shp` is not needed for a centroid join.
- Verified 428,184 features, all with heights; 1,392 in the 1 km Annex bbox, median `MAX_HEIGHT` 13.83 m. Match by centroid/nearest neighbor within ~15 m, then use overlap for ambiguous cases.
- Cache the parsed DBF index once; do not re-download for every area.
- Acceptance: The Annex/Waterfront default improves visibly; 95%+ of OSM footprints in Toronto get a measured height; no new open mesh boundaries.

### 3. Microsoft global heights (implemented, explicit-only)

Final behaviour: `auto` is Toronto-only; Microsoft is opt-in. The packaged UI smoke test confirmed all four options.
- Source: Microsoft Global ML Building Footprints, `dataset-links.csv`, per-L9 quadkey `.csv.gz` containing GeoJSONL.
- Fields: footprint polygon + `height` in metres; `-1` means missing.
- Licence: CDLA Permissive 2.0. Requires attribution.
- Implemented in `src/main/services/microsoftMassing.ts`: L9 quadkeys, multi-part tiles, streaming GeoJSONL, per-tile `MSP1` index, CDLA attribution.
- Manhattan 700 m check: 126.6 MB tile, 1.3M features, only 34 positive heights; 46/620 OSM buildings matched. Coverage is region-dependent.
- Decision: explicit-only. `auto` is Toronto-only; outside Toronto it uses OSM rather than silently downloading a huge tile.
- Acceptance: explicit source works; does not regress auto; attribution is written to exports.

### 3b. Microsoft UX follow-up
- Before making Microsoft automatic, surface tile size and positive-height count from the links CSV/index, or restrict it to selected regions.
- Consider a “Microsoft heights available here” probe that downloads only the tiny links CSV.

### 4. LiDAR / DSM (prototype implemented)
- Canada: NRCan HRDEM 1 m DSM/DTM, STAC + COG range reads, OGL-Canada.
- US: USGS 3DEP, public domain.
- UK: Environment Agency LiDAR, OGL.
- CH: swisstopo swissSURFACE3D.
- NL: AHN, CC0.
- Implemented for any HRDEM STAC project: bbox lookup, newest/largest intersecting item, 1 m DSM/DTM COG range reads, DTM terrain, 75th-percentile roof sampling, 8 MB cache. Annex (TRCA-GTA 2023): 1,190/1,296 roofs, watertight.
- Next: add USGS/EA/swisstopo/AHN adapters, then roof-plane extraction.
- Added **Studio White** palette for single-filament architectural prints.

### 4a. Building subject mode
- Implemented House/Apartment/Civic/Custom presets, building/lot/block scope, context margin, map-centre picker, auto scale.
- Direct footprint picking and `building:part`/relation grouping implemented. Roof source priority now favors HRDEM for Building-mode subjects. Next: measured multi-plane roof cap, `roof:angle`/`roof:direction`/`roof:orientation`, physical OSM credit, and national CityJSON LOD2 where available.

### 4b. Polycam scan layer (reference import done)
- Local GLB/GLTF/OBJ/PLY/STL/ZIP reference import with scale, rotation, offset, lift, opacity and visibility.
- Persist scan path/transform and fit-to-footprint are done.
- Two-point alignment and footprint fit are done; next: property-vs-building fit targets, clip to the footprint, then repair/union with `manifold-3d` or a voxel remesh.

### 5. Roof and part detail (later)
- Reimplement (not copy) S3DB roof profiles: gabled, hipped, half-hipped, pyramidal, skillion, mansard.
- Use `roof:height`, `roof:direction`, `min_height`, `building:part`.
- Each roof must be a closed solid or share the wall eave ring with zero boundary edges. Test on clipped footprints, not just rectangles.
- Add a per-part height/offset model so towers and setbacks read correctly.

## Phase 2 — Blender / Blosm QA workflow

- Blender 4.2+ with the purchased Blosm 2.7.9 add-on (currently the add-on is installed; the Blender app is not).
- Import the Cityprint GLB (metres) and a Blosm OSM/terrain scene for the same bbox.
- Compare footprint alignment, storey counts, roof silhouettes, and missing buildings; record discrepancies in `docs/BLENDER_WORKFLOW.md`.
- Google 3D Tiles in Blosm are visual reference only; never merge them into a printable export.

## Phase 3 — release polish

- Notarised/signed DMG (blocked by the current sandbox’s `hdiutil`).
- Windows/Linux packaging if needed.
- Better onboarding and data-source explanations.
- Optional Overture buildings (ODbL, GeoParquet) if `building_part`/roof attributes justify the dependency.
- Tests for every height provider and export format.

## Non-goals

- Extracting Apple Maps, Google Maps, or Microsoft mesh data.
- Shipping a renderer-first photoreal city; this is a print-first geometry tool.
- Bundling an 80 MB dataset in the app; providers download and cache on demand.
