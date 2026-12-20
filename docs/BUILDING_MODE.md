# Building mode

Building mode is a separate subject from the area/clock selection. It answers two questions:

- **What is the subject?** House, Apartment, Civic, or Custom.
- **How much context?** Building only, Building + lot (with a margin), or Whole block.

## What the presets do

| Preset | Ground | Default scope | Scale | Approx. print |
| --- | --- | --- | --- | --- |
| House | 80 m | Building only | 2 mm/m (1:500) | 160 mm |
| Apartment | 220 m | Building + lot, 24 m margin | 0.8 mm/m (1:1,250) | 176 mm |
| Civic | 400 m | Whole block | 0.5 mm/m (1:2,000) | 200 mm |
| Custom | unchanged | unchanged | unchanged | user-controlled |

The presets are **starting points**, not classification. Use **Pick building on map**, then click a building: the app fetches a small OSM patch, identifies the containing footprint, highlights it, moves the 80 m area to its centroid, and stores the exact OSM id. The print size updates immediately.

If the click misses a footprint, the picker falls back to the nearest footprint within 15 m. If the stored id disappears from the map data before generation, the generator warns and falls back to the nearest footprint.

## What is filtered

Only the **buildings layer** is filtered:

- `Building only`: the nearest building footprint.
- `Building + lot`: footprints whose centroid is within `(focus radius + margin)` of the centre.
- `Whole block`: all buildings in the ground area.

Terrain, roads, parks, rail and trees remain for site context; toggle them off in Layers for a pure building study.

This is intentionally conservative. A future version should:

1. Let the user click a building footprint directly (requires a vector footprint picker or a small OSM lookup).
2. Detect `building=house/apartments/civic` and offer a suggested preset without applying it silently.
3. Handle building parts/relations as one subject.
4. Offer a dedicated “site only” context mode.
5. Combine the subject footprint with HRDEM roofs and, optionally, a Polycam façade scan.

## Why scale is part of the preset

A city-scale 0.11 mm/m is useless for a single house: 80 m becomes 8.8 mm. The presets carry their own scale so the first generation is a printable size rather than a speck. The user can still change scale and use Fit bed.

## Print style

Choose **Studio White** for a one-filament architectural study. The palette assigns the same warm white to every layer, and the filament counter now counts distinct colours, not layer count.

## Building parts and relations

When a subject is selected, Building-only scope now includes:

- the parent footprint;
- `building:part` ways spatially inside it;
- parts attached through a `type=building` relation (`parentId`), even when the relation outline is smaller than its towers.

The toast reports **buildings** and **parts** separately. City Hall test: 1 building, 3 parts, 736 building triangles, 0 boundary edges. Parts are rendered as overlapping solids; the slicer unions them, so internal faces are expected but the outer print remains closed.
