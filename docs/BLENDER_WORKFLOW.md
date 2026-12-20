# Blender and Blosm workflow

This is a **QA / visualisation** workflow. It is not part of the printable data pipeline.

## What is installed

- Blosm **2.7.9** (premium) at `~/Library/Application Support/Blender/4.2/scripts/addons/blosm`.
- Blosm is licensed **GPL-3.0** (the manifest says GPL-2.0-or-later; the bundled `LICENSE` is GPLv3).
- The Blender application itself was not found in `/Applications` or `~/Applications`. Install Blender 4.2+ or point this workflow at an existing install before using the add-on.

## Why Blosm is useful here

- Its S3DB support is a good reference for `building:part`, `min_height`, `roof:height`, roof direction, and roof profiles.
- It can build an OSM + terrain + satellite reference scene for the same bbox as a Cityprint model.
- Its Google 3D Tiles import is for presentation only. Do not merge that geometry into a printable export.

## Suggested QA loop

1. In Cityprint, generate the area and export **glTF for Blender** (metres, one mesh/material per printable part).
2. In Blender, import the GLB (`File → Import → glTF 2.0`). Check the object is ~0.112 m for a 112 mm print.
3. In Blosm, select the same bbox and import:
   - OSM buildings/roads/land use;
   - terrain;
   - satellite imagery for context only.
4. Compare:
   - footprint alignment and missing buildings;
   - storey counts/heights against the OSM tags;
   - roof silhouettes (Blosm shows more roof types than Cityprint currently prints);
   - tree placement and density.
5. Record discrepancies and the Blosm scene version/date in the project log. Do not “fix” the model by copying Google 3D meshes.

## Why Blosm code is not copied into Cityprint

Cityprint is MIT-licensed. Blosm is GPL-3.0. Linking or copying GPL code into the app would change the licensing obligations for the whole combined work. The useful ideas (S3DB tags, roof profile taxonomy, terrain projection) are being reimplemented independently.

If a future version deliberately becomes GPL-compatible, revisit this decision then; do not mix licenses by accident.
