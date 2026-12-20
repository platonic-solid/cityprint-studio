# Cityprint Roofer service

A separate local HTTP service around [Roofer](https://github.com/3DBAG/roofer). Roofer is **GPL-3.0**; this service keeps it isolated from the MIT Cityprint app. Do not bundle the binary in the app or import its code into the renderer.

## Server setup

```sh
# macOS arm64
curl -fsSL https://raw.githubusercontent.com/3DBAG/roofer/refs/heads/main/distribution/install.sh \
  | ROOFER_VERSION=1.0.0 ROOFER_INSTALL_FORCE=1 sh
python3 -m pip install --user laspy numpy
nohup python3 server/roofer_service.py >/tmp/roofer_service.log 2>&1 &
```

Environment:

- `ROOFER_BIN` — default `~/.local/bin/roofer`
- `ROOFER_PORT` — default `8765`

Health: `GET /health`

## API

`POST /reconstruct`

```json
{
  "footprint": [[x, y], ...],
  "points": {
    "roof": [[x, y, z], ...],
    "ground": [[x, y, z], ...]
  }
}
```

Coordinates are local projected metres; z is absolute elevation. LAS classes 6/2 are written internally.

Response:

```json
{
  "ok": true,
  "source": "roofer",
  "seconds": 0.104,
  "roofPlanes": 12,
  "vertices": [[x, y, z]],
  "triangles": [[i, j, k]],
  "stats": { "roofPlanes": 12, "rmse": 0.185, "ridgeLines": 1 }
}
```

## App integration

The app sends `lod: "22"` for single-footprint Building mode and `lod: "13"` for Area mode. Failed LoD2.2 meshes retry at LoD1.3. Complex relation/part subjects (City Hall) deliberately stay on the app's grouped simple geometry.

Measured roofs are optional and off by default.

## Verified case

Test property, HRDEM TRCA-GTA 2023, 1 m DSM/DTM resampled to 0.4 m:

- **12 roof planes, 1 ridge, 0.18 m RMSE**
- 248 vertices / 148 triangles
- 0.46 s end-to-end over LAN
- Service runs on localhost:8765

The service currently has no authentication. Bind it to the local network only; do not expose the port publicly.
