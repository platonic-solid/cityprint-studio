# Non-Apple map-data options

The short version: **OSM is better for this project, but not because it has the best 3D detail.** It is better because it is open, composable and legally reusable. Nokia's map business became **HERE**, whose data is commercial and licensed, not an open dataset.

## The BlenderArtists thread

The [2015 thread](https://blenderartists.org/t/extracting-3d-map-data-for-everyone-to-use/647671) is about the old **Nokia HERE WebGL** map and a script that downloaded individual 3D tiles. The thread itself contains the key warning: automated acquisition and republishing were not covered by the normal terms. Stamen had a specific arrangement with HERE; the existence of a scraper did not grant everyone else a licence. That is the same boundary we apply to Apple Maps.

Nokia Maps is now **HERE**. HERE's data is licensed for personal/internal use under its [EULA](https://www.here.com/en-gb/terms/end-user-license-agreement), with restrictions on extraction and reuse. Its 3D landmarks and curated road data can be richer than OSM, but they are not an open printable source.

## OSM vs HERE

| | OpenStreetMap | Nokia / HERE |
| --- | --- | --- |
| Licence | ODbL, open | Commercial EULA |
| Reuse in a printed model | Yes, with attribution/share-alike | Not without a specific licence |
| Global ordinary-building coverage | Strong footprints, uneven heights | Curated, commercially licensed |
| 3D landmark/venue detail | Variable | Often stronger |
| Editable / composable with open data | Yes | No |
| Suitable as Cityprint's geometry base | Yes | No |

For a house or a block, **OSM + open LiDAR + Polycam** is a stronger legal and practical stack than HERE. HERE would only make sense under a negotiated data licence.

## Open options we have and have not integrated

| Source | Status | Notes |
| --- | --- | --- |
| OpenStreetMap | **Integrated** | Footprints, roads, land use, water, trees; heights uneven |
| HRDEM (Canada) | **Integrated prototype** | 1 m DSM/DTM, roof/terrain heights |
| Microsoft Global ML Building Footprints | **Integrated, explicit-only** | CDLA; height coverage varies by region |
| Toronto 3D Massing | **Integrated** | OGL-Toronto; 428k records |
| Overture Maps buildings | Researched, not integrated | ODbL buildings; GeoParquet; heights, parts, roof shape; strong candidate |
| National/city CityGML LoD2 | Not integrated | Region-specific; often the best open roof/facade detail where published |
| uMORPH global LoD1 | Researched, not integrated | Global footprint+height dataset; useful fallback candidate |
| Google Open Buildings 2.5D | Not applicable to Canada/Europe | CC BY/ODbL; Global South only |
| USGS 3DEP / EA / swisstopo / AHN / IGN LiDAR HD | Not integrated (HRDEM pattern proven) | Open national LiDAR; highest roof/terrain quality |
| Mapillary / KartaView | Not integrated | Street-level visual reference only |
| Mapbox | Not integrated | Proprietary vector/satellite/3D map display. iOS SDK guide is an app SDK, not an open data source; no extraction for print. |

## Blender/DCC converter findings

- **OSM2World** is the strongest open S3DB reference and is **MIT**-licensed: building parts, `min_height`, multiple roof shapes, 250+ OSM keys, glTF/OBJ/3D Tiles. Its per-building output is close to solid but not a watertight scene. Use it as a feature checklist; do not assume its terrain is printable.
- **BlenderGIS** (GPL-3.0) imports OSM/Overpass, shapefiles, GeoTIFF/DEM and basemaps, but its OSM buildings are flat-roofed massing. Good CRS/terrain reference; GPL code must not be copied into this MIT app.
- **Blosm** (GPL; base free, Pro paid) is the most city-generator-like: S3DB parts, 11 roof shapes, terrain snapping, roads, trees. Again, a feature reference, not code to copy. Its Google 3D layer is display-only.
- **Maps Models Importer** and **Cesium for Blender + Google 3D Tiles** are display/capture workflows. Google's terms forbid extraction/export; they cannot feed a print pipeline.
- **National LOD2/CityJSON** (for example 3DBAG) is the right detail upgrade where a city publishes surveyed roofs. It is not a GTA-wide source.
- **Mapterhorn** terrain is worth watching as a global open DEM fallback, but HRDEM is stronger for the GTA.

**OSM attribution:** ODbL produced works should carry © OpenStreetMap contributors on packaging and, where practical, the physical item. The app writes credit into 3MF metadata and the STL bundle; a printed credit plaque/card is still a workflow gap.

## Recommended order

1. **OSM** as the base.
2. **Open LiDAR** where available (HRDEM for Canada; national equivalents elsewhere).
3. **Overture** or a national **CityGML** dataset for parts/roof attributes where LiDAR is absent.
4. **Polycam** for the specific building's façade.
5. Licensed imagery only as a visual reference, never printable geometry.

No, we have not exhausted the open options. Overture and CityGML/uMORPH are the main unexplored sources that could improve global building detail without crossing the Apple/HERE licensing line.
