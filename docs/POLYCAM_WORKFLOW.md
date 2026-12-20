# Polycam + Cityprint: a realistic scan workflow

The goal: use a Polycam capture of a **specific building** together with open map/LiDAR context, then print an architectural model that is more detailed than either source alone.

**Reference import is implemented.** A local scan can be loaded as a non-printing overlay in the 3D preview. Alignment is manual (scale, rotation, X/Z offset, lift, opacity). Manifold repair and printable union are still planned.

## Property-scale vs building-only scans

The local fixture scans are metric and y-up. Two are property/exterior-scale (24.0 × 18.65 × 8.9 m and 18.0 × 19.17 × 7.71 m); the other two are features (a 13.5 × 15.4 × 4.5 m garage and a 6.9 × 6.8 × 6.1 m porch). **Do not use “Fit bbox to footprint” on a property or feature scan** — it would scale the whole object to the house. Use **print scale**, then align by offset/rotation. “Fit bbox” is only for a scan whose bounding box *is* the building.

## On-screen vs print

Street-level imagery (Mapillary, KartaView, or your own captures) can be a **visual reference overlay** in the app; it should never be exported as geometry. The print should be a neutral architectural model. The **Studio White** palette is for exactly that: one filament, with form carried by light and shadow rather than colour.

## What each source is good for

| Source | Strength | Limitation |
| --- | --- | --- |
| Cityprint + OSM | footprint, streets, city context | simple massing; heights depend on OSM/massing data |
| HRDEM 1 m DSM/DTM | ground surface and roof envelope; good city-wide roof heights | does not capture façades, balconies, canopies or material detail |
| Polycam capture | façade geometry, roof equipment, balconies, visible detail | local, noisy, non-watertight, arbitrary scale/orientation; needs cleaning |

A good print uses **Cityprint for the base and context**, **HRDEM for measured ground/roof massing**, and **Polycam for the hero building detail**.

## Near-term workflow (available now with Blender)

1. Capture the building with Polycam. Walk a full loop if possible; include the roof from a safe vantage point if accessible. Export **GLB** (or OBJ) at the highest sensible density.
2. In Cityprint, generate the surrounding area and export **glTF for Blender** (metres, one part/material per printable layer).
3. In Blender, import both. Scale the Polycam mesh using a known dimension (door width, storey height, or a tape measurement).
4. Align the scan to the building footprint/roof using at least two control points. Keep the scan as a separate object while aligning.
5. Trim the scan to the building envelope; remove ground, trees and adjacent façades. Repair holes and non-manifold edges.
6. Boolean-union the scan detail with the Cityprint building/base. Keep the result as one watertight object for the hero building; leave the rest of the city as printable layers.
7. Check wall thickness, overhangs and minimum feature size for your nozzle. Export STL/3MF and test-print a small section first.

Do not try to merge an unaligned, unsealed photogrammetry mesh directly in the slicer; it usually produces internal shells and fragile walls.

## Current app reference layer

- Import **GLB/GLTF/OBJ/PLY/STL** or a Polycam **ZIP** from the Building tab.
- Scale in mm per scan unit (defaults to the current print scale).
- Rotate around the vertical axis.
- Offset X/Z and lift.
- Opacity and visibility.
- Remove without touching the generated city.
- **Fit scan to footprint** uses the selected building’s footprint bounds to set a starting scale.
- **Two-point align**: click two matching points on the scan in 3D, then the same two points on the map. Scale, rotation and X/Z offset are solved together. Pick points that are well separated and in the same order.

The scan is **not included in 3MF/STL/GLB exports**. The project now saves the scan **path and transform** (not the mesh data); reopening restores it if the file is still at that path. That is deliberate until alignment and repair are reliable.

## What the app needs

### 1. Local scan layer (reference import done)
- Import GLB/GLTF/OBJ/PLY/STL (USDZ via Blender or a converter).
- Store the scan as a local asset in the project, not in the map cache.
- Show it as a separate scene layer with visibility/opacity, not as a printable layer until committed.

### 2. Alignment (two-point done)
- Place by map anchor: choose the building footprint, then translate/rotate/scale the scan.
- Two-point alignment: click two matching points on the scan and two on the map/model. The transform is solved and can still be adjusted.
- Snap the scan's ground plane to the HRDEM DTM; snap the roof to the DSM envelope.
- Store the transform in the `.cityprint` project.

### 3. Repair and merge
- Voxel remesh or manifold union (`manifold-3d` is a candidate) to produce a watertight shell.
- Crop to a building envelope; remove interior shells.
- Preserve per-material colours where possible; otherwise assign the scan to a single filament.
- Keep a “scan detail” part separate from the city layers so it can use a different colour/nozzle.

### 4. Project/export
- Save the scan reference and transform in the project; do not embed a huge mesh unless the user asks.
- Export a 3MF with the scan as its own object, or a GLB for rendering.
- Warn when the scan is below the print's minimum feature size.

## Data and permission notes

- Scan only property you own or have permission to capture; respect privacy and local rules.
- Public LiDAR (HRDEM) is **OGL-Canada**; OSM is **ODbL**; keep both credits with a shared model.
- Polycam's terms apply to the scan and its cloud processing. This app should keep scans local by default.
- Do not use Apple/Google 3D map meshes as a substitute for a scan.

## First implementation slice

The lowest-risk first slice is:
1. import a Polycam GLB as a **reference layer**;
2. align it with translate/rotate/scale and a known distance;
3. clip it to the selected building footprint;
4. export the scan separately alongside the Cityprint model.

Boolean union/repair comes second, after we can reliably place a scan. That keeps the first version useful without risking bad automatic repairs.
