# Roof reconstruction: findings and plan

## What OSM is doing well

OSM is the base layer: exact footprints, addresses, building type, levels, parts and relation structure. That is not replaceable. For the test property it provides a valid footprint and a base height, but **no `roof:shape`, `roof:angle`, `roof:direction` or `roof:height` tags**. OSM cannot invent a complex roof that nobody mapped.

## What went wrong at the test property

1. **Source priority:** Auto chose Toronto 3D Massing for a Building-mode subject. Massing is heights only, so the hero building printed as a flat-topped box. Fixed: Building mode with roof planes now prefers HRDEM LiDAR, even inside Toronto; Area views keep Toronto massing.
2. **Roof model:** HRDEM 1 m samples inside the footprint span roughly 6.9–12.4 m, with one dominant plane. The rendered roof is a simple gable/hip; the real roof has cross-gables, multiple ridges, dormers and porch roofs. A four-form classifier cannot represent that.
3. **Verification:** The Polycam scan is the ground truth, but it is property-scale and unaligned. It must be two-point aligned before it can validate or drive roof geometry.

## Roofer test: it works

Roofer/3DBAG was installed on the development Mac (macOS arm64, 8 cores/8 GB) and isolated behind a local HTTP service in `server/`.

Test-property run using 993 roof points + 516 ground points generated from the HRDEM 1 m DSM/DTM (0.4 m sampling):

- **12 roof planes**
- **1 ridge line**
- **0.18 m LoD2.2 RMSE**
- 248 vertices / 148 triangles
- Roofer runtime 0.10 s; 0.46 s end-to-end over LAN

Synthetic cross-gable test also produced 2 roof planes with correct semantics. Roofer is **GPL-3.0**, so it stays a separate server process; no GPL code is linked or shipped in the MIT app.

## Decision

Keep the current simple-form roof as the fast default. Add a separate **measured roof cap** path for Building-mode subjects:

- **Use Roofer server-side** as the measured reconstruction engine: footprint + point cloud in, LoD2.2 mesh out. It already resolves 12 planes/1 ridge on the test property.
- Build the point cloud from HRDEM DSM/DTM at 0.4 m, plus a ground ring; keep the Polycam scan as QA.
- Expose a **Measured roof (Roofer)** option with the simple-form fallback; do not ship or link the GPL binary.
- Convert the CityJSON solid to print-mm mesh, replace the subject building, keep context simple, validate boundary/normals/triangle budget, and test on the test property and City Hall.

## Area-mode integration status

The app now builds HRDEM roof/ground points for every selected footprint, calls the Roofer service, and replaces high-confidence measured solids. The simple form remains the fallback.

Current 80 m test-area result:

- 14 candidate footprints
- **4 measured roofs retained** after height/consistency gates
- 46 measured roof planes
- remaining buildings use the simple form
- the earlier batch produced floating/exploded roofs; these are now filtered rather than shipped

Known causes of rejection: 1 m HRDEM points contaminated by tall vegetation/neighbours, low point density, Roofer plane extrapolation beyond the building envelope, and wall/ground vertices below the app's terrain base. This is not yet a city-wide solution. Next: per-building Roofer quality scoring, point-cloud outlier rejection, and possibly per-building calls rather than one batch.

## LoD1.3 fallback and City Hall result

A second pass with **LoD1.3** raised the 80 m test area from 4 to **13 measured roofs / 81 planes**, but the geometry is not clean enough for a city print. City Hall produced **3 measured roofs / 44 planes** and visually fails: the relation/parts become disconnected roof fragments.

This confirms the limiting factor is the **input**, not just the mesh converter:

- Roofer expects ~10 points/m²; HRDEM gives ~1 point/m² natively.
- Interpolating a 1 m DSM to 0.3 m does not add roof detail.
- Roofer can extrapolate planes beyond the point cloud in these conditions.
- LoD1.3 is more stable but still not a coherent architectural model for City Hall.

The measured-roof option stays experimental and off by default. Do not package the area/Roofer path until it passes a visual and watertightness review.

## Next approach

For area/city prints, use a **DSM heightfield roof cap per building** (measured surface, no semantic extrapolation), with Roofer reserved for well-covered hero buildings. Alternatively, require higher-resolution point clouds for a specific area.

## Final measured-roof policy

- **Building mode, single footprint:** LoD2.2 first; LoD1.3 retry for buildings rejected by the quality gate.
- **Area mode:** LoD1.3 for stability across HRDEM-scale input.
- **Complex relation/part buildings:** keep the simple grouped geometry. City Hall deliberately falls back to three clean towers instead of Roofer fragments.
- **Default:** simple forms. Measured roofs are opt-in because the 1 m HRDEM path remains experimental.
- **Server:** GPL Roofer remains an isolated process; the app communicates over HTTP and ships no Roofer code/binary.

### Validation evidence

80 m test area, final policy:

- 14 candidate buildings
- **13 measured roofs accepted**
- **75 measured roof planes**
- **0 boundary edges / 0 non-manifold edges** across all 13 measured meshes (coordinate topology)
- footprint 173.9 × 160.4 mm on a 160 mm bed
- one building falls back to the simple form

City Hall:

- measured pass deliberately rejects the relation/parts subject
- grouped simple fallback: 3 clean tower masses
- earlier grouped validation: 0 boundary edges
- footprint 202.8 × 200.8 mm on a 200 mm bed

## OSM improvements to make alongside it

- `roof:angle` → pitch; `roof:direction`/`roof:orientation` → ridge axis.
- `roof:height` and `min_height`/`building:min_level` for parts.
- `roof:shape=gambrel/half-hipped` when tagged.
- Keep OSM as the fallback and attribution source; don't infer a gable where OSM is silent and LiDAR disagrees.

## Test-property record

- OSM: building=yes, height 8.40 m, no roof tags, nearest footprint at the address point.
- HRDEM TRCA-GTA 2023 1 m: 41 samples inside the footprint, min 6.89 m, p20 9.39 m, median 10.39 m, p90 11.59 m, max 12.39 m.
- Current result: 1 LiDAR roof, 1 roof plane, simple form.
- Ground truth: property-scale exterior OBJ, 18.0 × 19.2 × 7.7 m, 86.5k vertices, 141.8k faces, unaligned reference overlay.
