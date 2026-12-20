# Map data, Blender bridges and why this app stays open-data

This is a working note for Cityprint Studio. It is not legal advice.

## Blender-side tools worth knowing

| Tool | What it is good at | Licence / access | Fit for a printable city |
| --- | --- | --- | --- |
| [BlenderGIS](https://github.com/domlysz/BlenderGIS) | Imports OSM, shapefiles, GeoTIFF/DEM, basemaps; Delaunay terrain; georeferencing | GPL-3.0 | Good reference for a GIS-style workflow, but building heights still come from OSM tags |
| [OSM2World](https://osm2world.org/) | The most complete open S3DB renderer: `building:part`, `min_height`, `roof:shape`, roof direction, trees, streets, water; OBJ/glTF output | Open source | Best technical reference for detail; its parser/tag coverage is deeper than a first release needs |
| [Blosm / Blender-OSM](https://blender-osm.net/) | Polished Blender importer for OSM, terrain, satellite imagery and Google 3D cities; roof and tree presets | Commercial add-on (with a free tier) | Excellent for visual renders; the Google 3D layer is presentation data, not an open printable source |
| [Maps Models Importer](https://github.com/eliemichel/MapsModelsImporter) | Experimental Blender capture of Google Maps 3D via RenderDoc on Windows | Code is MIT, but the captured Google tiles remain subject to Google's terms; the project is a proof of concept | Not used. Private research only, and not a licence to redistribute or print the captured mesh |
| Cesium for Blender + [Google Photorealistic 3D Tiles](https://cesium.com/platform/cesium-ion/content/google-photorealistic-3d-tiles/) | Streams Google's 3D Tiles into a DCC for visualization | Google Maps Platform / Cesium ion terms; streaming, not an open export | Useful as a visual reference, not as printable geometry |

The practical lessons adopted here are:
- treat `building:part`, `min_height`, `roof:height` and `roof:shape` as first-class tags;
- vary tree crowns by family rather than cloning one cone;
- make procedural variation deterministic, so rebuilding a project does not reshuffle the city;
- keep the printable mesh separate from any presentation-only map layer.

Apple Maps is in the same category as the Google 3D layer. MapKit, MapKit JS and Look Around expose rendered maps, annotations, overlays and panoramas, not building meshes. The [Apple Maps Server API](https://developer.apple.com/documentation/applemapsserverapi) covers search, geocoding, directions and EV routing. Apple's [developer terms](https://developer.apple.com/support/downloads/terms/apple-developer-program/Apple-Developer-Program-License-Agreement-English.pdf) prohibit extracting, scraping or reusing map data. Cityprint therefore offers only an **Open in Apple Maps** link; it does not read Maps.app caches or Flyover geometry.

## Where real building detail can come from

The current app uses OSM footprints and `building:levels`/`height` with fallbacks. The next useful sources, in order of effort:

1. **[City of Toronto 3D Massing](https://open.toronto.ca/dataset/3d-massing/)** — 428k buildings with LiDAR-derived MIN/MAX/AVG heights, OGL-Toronto. The best immediate upgrade for the default city.
2. **[Microsoft Global ML Building Footprints](https://github.com/microsoft/GlobalMLBuildingFootprints)** — per-quadkey GeoJSONL with height attributes, CDLA Permissive 2.0. A global height fallback that does not require a proprietary mesh.
3. **Public LiDAR/DSM**: implemented prototype for NRCan HRDEM TRCA-GTA 2023; see [HEIGHT_SOURCES.md](HEIGHT_SOURCES.md).
   - [NRCan HRDEM](https://datacube.services.geo.ca/stac/api/search?collections=hrdem-lidar) for Canada (OGL-Canada);
   - [USGS 3DEP](https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer) for the US (public domain);
   - [Environment Agency LiDAR](https://environment.data.gov.uk/spatialdata/lidar-composite-digital-surface-model-dsm-1m/wcs) for England (OGL);
   - [swisstopo swissSURFACE3D](https://www.swisstopo.admin.ch/en/terms-of-use-free-geodata-and-geoservices) (attribution);
   - [AHN](https://service.pdok.nl/rws/ahn/wcs/v1_0?request=GetCapabilities&service=WCS) for the Netherlands (CC0).
4. **Microsoft Global ML Building Footprints** height attributes — implemented as an explicit option; see [HEIGHT_SOURCES.md](HEIGHT_SOURCES.md) for the Manhattan coverage caveat.
5. **[Overture Maps buildings](https://docs.overturemaps.org/guides/buildings/)** — ODbL, GeoParquet, with `height`, `min_height`, `roof_shape` and `building_part`. Powerful, but adds DuckDB/hyparquet and ODbL obligations; better as a later data layer than a first dependency.

The goal is to add one height/DSM adapter behind the existing interfaces, not to bundle every dataset. The app already writes the required attribution into the 3MF metadata and the STL bundle README.

## Trees

The tree shapes are inspired by Lim Chee Aun's [Replicating 3D Trees from Apple Maps](https://cheeaun.com/blog/2021/11/replicating-3d-trees-apple-maps/): three crown families, a low-poly bumpy canopy and deterministic variation. No Apple tree assets are used. The implementation here is a closed solid suitable for printing: a small trunk plus a bumpy canopy for deciduous trees, stacked cones for evergreens, and a taller stem with a flatter crown for palms.

## Local Blosm install (2026-11-18)

- **Blosm 2.7.9** premium is installed at `~/Library/Application Support/Blender/4.2/scripts/addons/blosm`.
- It is **GPL-3.0** (manifest `GPL-2.0-or-later`; bundled `LICENSE` is GPLv3). It imports OSM, terrain, satellite overlays, Google 3D Tiles and generic 3D Tiles.
- Blender 4.2+ is not installed in the usual application locations on this machine; only the add-on directory exists.
- Blosm is a **reference/QA tool** for this project. Its code is not copied into the MIT app, and its Google 3D Tiles layer is not part of the printable pipeline. See `docs/BLENDER_WORKFLOW.md`.
- Its useful technical reference is the breadth of S3DB roof handling: `building/roof/{flat,hipped,half_hipped,pyramidal,skillion,mansard,profile}.py`.

## Toronto 3D Massing — source status

The public page currently renders as “Retired”, but the CKAN API reports `state: active` and lists resources through 2025. Use the API as the source of truth and re-check before shipping.

- CKAN: `https://ckan0.cf.opendata.inter.prod-toronto.ca/api/3/action/package_show?id=3d-massing`
- Latest shapefile: `3DMassingShapefile_2025_WGS84.zip`, 81,415,175 bytes, modified 2025-12-02.
- Licence: Open Government Licence – Toronto.
- There is no bbox query; download once and index locally.
