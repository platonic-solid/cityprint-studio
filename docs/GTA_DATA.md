# GTA-first data strategy

The product is being tuned for **Canadian cities and GTA landmarks**, not arbitrary global coverage.

## Quick presets

Canadian cities: Toronto, Mississauga, Hamilton, Ottawa, Montréal.

GTA landmarks: CN Tower, Toronto City Hall, Casa Loma, Royal Ontario Museum, Distillery District, Union Station, St. Lawrence Market, Flatiron Building.

These presets only set the map centre and a starting ground area. Use Building mode to pick the actual footprint.

## Height source priority

| Area | Auto choice | Source |
| --- | --- | --- |
| City of Toronto | Toronto 3D Massing | OGL-Toronto, 428k LiDAR-derived records, 2025 shapefile |
| Wider GTA | HRDEM LiDAR | NRCan STAC, newest intersecting project, 1 m DSM/DTM |
| Everywhere else | OSM | `height` / `building:levels` fallback |

Explicit choices still override Auto: OSM only, Toronto massing, Microsoft global heights, or HRDEM LiDAR.

Outside Toronto, HRDEM may have no project for a specific area; the app falls back to OSM and says so. Microsoft heights remain available as an explicit option; coverage varies.

## What is still missing for GTA landmarks

- HRDEM gives roof/ground surfaces, not façades.
- Toronto massing gives heights, not roof planes or façade detail.
- OSM gives footprints and tags, not guaranteed heights.
- Polycam covers the hero-building façade; public data covers the context.
- Ontario LIO DSM is an older 1 km-tile fallback; HRDEM is preferred where available.
- City of Toronto orthophotos are useful visual reference, not print geometry.

## Print workflow

1. Pick a GTA landmark or search an address.
2. Switch to Building mode and pick the exact footprint.
3. Use Auto heights (Toronto massing / GTA HRDEM).
4. Turn on roof planes.
5. Choose Studio White for a one-filament architectural print.
6. Add a Polycam reference scan for façade context; align it two-point; keep it out of export until repaired.

## Why not HERE/Nokia or Apple

Those are licensed visual data sources, not open printable geometry. See `NON_APPLE_OPTIONS.md`.
