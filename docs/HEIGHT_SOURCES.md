# Building-height source notes

The current model uses OSM `height`/`building:levels` and deterministic fallbacks. That is enough for massing, but not for accurate roof lines. These are the realistic next sources, in implementation order.

| Source | Coverage | Format / field | Licence | Cost | Effort | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| OSM (current) | Global, uneven | `height`, `building:levels`, `roof:height` | ODbL | free | done | Baseline; keep as fallback |
| City of Toronto 3D Massing 2025 | Toronto | Shapefile ZIP, ~81 MB; DBF has lon/lat + `MIN/MAX/AVG_HEIGHT` + `HEIGHT_SRC` | OGL-Toronto | free | low-medium | **Implemented**: DBF-only join, 1,232/1,296 Annex buildings matched |
| Microsoft Global ML Building Footprints | Global | `.csv.gz` GeoJSONL per L9 quadkey; `height` metres, `-1` missing | CDLA Permissive 2.0 | free | medium | **Implemented, explicit-only**. Toronto tile ~44 MB; Manhattan tile 126.6 MB with only 34 positive heights in a 700 m view. Auto stays on OSM outside Toronto. |
| Overture Maps buildings | Global | GeoParquet; `height`, `min_height`, `roof_shape`, `building_part` | ODbL | free | high | Later: richer parts/roofs, but DuckDB/hyparquet + ODbL obligations |
| NRCan HRDEM | Canada | 1 m DSM/DTM COG, STAC | OGL-Canada | free | medium | **Implemented**: bbox STAC item selection; Annex uses TRCA-GTA 2023, 1,190/1,296 roofs |
| USGS 3DEP | US | 1 m DEM / lidar point clouds | public domain | free | high | US equivalent |
| Environment Agency LiDAR | England | 1 m/2 m DSM/DTM, WCS/COG | OGL v3 | free | high | UK equivalent |
| swisstopo swissSURFACE3D | Switzerland | 1 m DSM COG, STAC | attribution | free | high | CH equivalent |
| AHN | Netherlands | 0.5 m DSM/DTM, WCS | CC0 | free | high | NL equivalent |

## Toronto 3D Massing — implemented notes

- CKAN API: `https://ckan0.cf.opendata.inter.prod-toronto.ca/api/3/action/package_show?id=3d-massing`
- The HTML dataset page currently renders as “Retired”, but the API returns `state: active` and lists resources through 2025. **Re-check before shipping**; use the CKAN API as the source of truth.
- Latest shapefile: `3DMassingShapefile_2025_WGS84.zip`, 81,415,175 bytes, 2025-12-02 (78 MB downloaded; 200 MB `.shp` + 79 MB `.dbf` uncompressed).
- **Important simplification:** the `.dbf` already carries `LONGITUDE`, `LATITUDE`, `MIN_HEIGHT`, `MAX_HEIGHT`, `AVG_HEIGHT`, `HEIGHT_MSL`, `SURF_ELEV`, `HEIGHT_SRC` and `BLDG_SRC`. We do **not** need to parse the 200 MB `.shp` for a centroid join. Extract the `.dbf`, stream its records, and build a compact grid index keyed by rounded lon/lat.
- Verified 2026-11-18: **428,184 features**, all with `MIN/MAX/AVG_HEIGHT`; 413,030 are `Lidar-Derived`, 8,225 `Site Plan`, 5,872 `3D Model`, 990 `Photogrammetrics`, 66 `Oblique Aerials`.
- Citywide median `MAX_HEIGHT` is 9.10 m (median `AVG_HEIGHT` 5.54 m). In a 1 km Annex bbox there are **1,392** massing records, median `MAX_HEIGHT` **13.83 m**, p90 **23.0 m**.
- The dataset is citywide; there is no bbox query. Download once, parse the DBF, cache the index, then query locally. Do not bundle it in the app.
- A small DBF reader is enough; no native GDAL dependency. Stream records instead of loading all 428k geometries.
- Match by centroid first, then nearest-neighbor within ~15 m. Guard against multiple matches and buildings changed since the dataset year.
- Use `MAX_HEIGHT` for the roof/massing top and `AVG_HEIGHT` as a fallback; preserve the source year and `HEIGHT_SRC` in project metadata. A height from 2025 is not the same as a 2016 height.

## Microsoft heights — implemented notes

- Dataset links: `https://bfppub.blob.core.windows.net/%24web/2026-08-13/dataset-links.csv`
- README: `https://github.com/microsoft/GlobalMLBuildingFootprints`
- File names are `.csv.gz` but contents are GeoJSONL. `-1` means no height estimate.
- Download only the L9 quadkeys that intersect the selected area; cache by quadkey. Use `fflate` (already a renderer dependency) for gunzip.
- Height is average height above ground in metres, not a roof profile. It improves massing, not roof shape.
- CDLA Permissive 2.0 requires attribution; it is in the 3MF/STL metadata and the About dialog.
- Implementation uses L9 quadkeys, handles multi-part tiles, streams GeoJSONL through gunzip/readline, and caches an `MSP1` index per tile.
- **Coverage is region-dependent.** The Manhattan 700 m test downloaded a 126.6 MB tile (1.3M features) but found only 34 positive height points and matched 46 of 620 OSM buildings. Do not make this automatic without a size/coverage preflight.

## LiDAR / DSM — implemented prototype

The app now reads the public HRDEM COG directly. Auto height selection uses Toronto massing inside Toronto, HRDEM LiDAR across the GTA, and OSM elsewhere. A DSM contains the roof *surface*, not a building height; the prototype samples DSM−DTM at interior points and takes a 75th percentile. A fuller roof-plane reconstruction would require:

1. reprojecting footprints into the DSM CRS;
2. rasterizing an inset footprint mask;
3. sampling `DSM - DTM` at the roof and eave;
4. rejecting trees using classified lidar or canopy-height masks;
5. tiling/range-reading a multi-GB COG.

`fetchLidarGrid` now queries the HRDEM STAC items by bbox and chooses the newest project with the largest overlap. The Annex resolves to TRCA-GTA 2023. Building-mode subjects with roof planes now prefer HRDEM even inside Toronto, because Toronto massing has no roof shape. Roof-plane inference now uses DSM−DTM samples and falls back to a closed apex when a gable/shed solid fails topology checks.

## Attribution strings

- `© OpenStreetMap contributors, ODbL`
- `Contains information licensed under the Open Government Licence – Toronto.`
- `Building footprints and heights © Microsoft, CDLA Permissive 2.0.`
- `© Overture Maps Foundation, ODbL.`
- `© swisstopo`, `© Environment Agency`, `AHN CC0`, `USGS public domain` as applicable.

Do not claim a source is present unless its data actually contributed to the model.
