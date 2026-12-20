# Using private or licensed map data

Cityprint runs locally. Private data can be used **locally** without being uploaded, bundled or redistributed, provided your licence allows the use and any derivative print.

## Allowed

- LiDAR/DSM/DTM you commissioned or own.
- Survey data licensed to you for personal use.
- Purchased building footprints or heights where the licence permits derivative works.
- Your own Polycam/photogrammetry captures.
- Data you have written permission to use.

## Not allowed

- Data obtained by bypassing access controls, DRM or a service's terms.
- Scraped Apple/Google/HERE mesh or tile data, even for personal use.
- Redistributing a licensed dataset inside the app or a shared project.
- Anything under an NDA that prohibits local processing or derivative works.

## Formats that fit the architecture

| Data | Preferred format | What the app can do |
| --- | --- | --- |
| Terrain DTM | GeoTIFF/COG, EPSG declared | Replace Terrarium ground; sample building bases |
| Roof DSM | GeoTIFF/COG, same CRS as DTM | Derive roof heights/planes |
| Building footprints/heights | GeoJSON, GeoPackage, Shapefile | Match/override OSM by footprint or centroid |
| Point cloud | LAS/LAZ/E57 or binary PLY | Needs a point-cloud loader/mesher; PLY reference can be added sooner |
| Mesh | OBJ/GLB/PLY/STL | Existing reference scan layer; repair/union later |
| Imagery | GeoTIFF/COG | Visual reference only, never printed geometry |

## What to provide

For a raster/vector source:

1. File or folder path.
2. CRS/EPSG and vertical datum.
3. Units and no-data value.
4. Licence/attribution and whether derivative prints are allowed.
5. A small sample area or coverage extent.
6. What it should replace: terrain, roof heights, footprints, or reference only.

For a point cloud:

1. Format (LAS/LAZ/E57/PLY).
2. CRS and units.
3. Point classification/returns if present.
4. Whether we can convert it to a mesh/DSM externally first.

## Implementation order

1. **Local GeoTIFF DSM/DTM provider** — highest value, smallest dependency; reuse the HRDEM sampling code.
2. **Local GeoJSON/GeoPackage building heights** — match by footprint/centroid.
3. **LAS/LAZ point cloud** — add a loader and a DSM/mesh conversion path.
4. **Point-cloud rendering** — once format support exists.

Keep private files outside the repository. Projects should store a path and transform, not the dataset itself. Exported models must carry the source's attribution if the licence requires it.
