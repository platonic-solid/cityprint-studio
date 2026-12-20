#!/usr/bin/env python3
"""Local HTTP wrapper around the GPL Roofer CLI.

This runs as a separate process on the user's own machine. It is deliberately
not linked into or bundled with the MIT Cityprint app. Inputs are a local
projected footprint + roof/ground point arrays; output is a triangulated solid.
"""

from __future__ import annotations

import json
import math
import os
import shutil
import shlex
import subprocess
import sys
import tempfile
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import laspy
import numpy as np
import mapbox_earcut as earcut

ROOFER = os.environ.get("ROOFER_BIN", str(Path.home() / ".local/bin/roofer"))
PORT = int(os.environ.get("ROOFER_PORT", "8765"))
MAX_BODY = 64 * 1024 * 1024


def fail(message: str, status: int = 400) -> dict:
    return {"ok": False, "error": message, "status": status}


def write_las(path: Path, points: list, offset_x: float, offset_y: float) -> None:
    header = laspy.LasHeader(point_format=3, version="1.2")
    header.offsets = [offset_x, offset_y, 0.0]
    header.scales = [0.01, 0.01, 0.01]
    las = laspy.LasData(header)
    xs, ys, zs, cls = [], [], [], []
    for kind, rows in (("roof", points["roof"]), ("ground", points["ground"])):
        for point in rows:
            xs.append(float(point[0]) + offset_x)
            ys.append(float(point[1]) + offset_y)
            zs.append(float(point[2]))
            cls.append(6 if kind == "roof" else 2)
    las.x = np.asarray(xs)
    las.y = np.asarray(ys)
    las.z = np.asarray(zs)
    las.classification = np.asarray(cls, dtype=np.uint8)
    las.write(str(path))


def write_footprint(path: Path, footprints: list, offset_x: float, offset_y: float) -> None:
    features = []
    for item in footprints:
        ring = [[float(p[0]) + offset_x, float(p[1]) + offset_y] for p in item["ring"]]
        if ring[0] != ring[-1]:
            ring.append(ring[0])
        features.append({
            "type": "Feature",
            "properties": {"id": item["id"]},
            "geometry": {"type": "Polygon", "coordinates": [ring]},
        })
    path.write_text(json.dumps({"type": "FeatureCollection", "features": features}))


def polygon_triangles(points: list[list[float]]) -> list[tuple[int, int, int]]:
    """Ear-clip a 3D polygon after projecting along its dominant normal axis."""
    count = len(points)
    if count < 3:
        return []
    nx = ny = nz = 0.0
    for i in range(count):
        a = points[i]
        b = points[(i + 1) % count]
        nx += (a[1] - b[1]) * (a[2] + b[2])
        ny += (a[2] - b[2]) * (a[0] + b[0])
        nz += (a[0] - b[0]) * (a[1] + b[1])
    coords = []
    if abs(nz) >= abs(nx) and abs(nz) >= abs(ny):
        coords = [[p[0], p[1]] for p in points]
    elif abs(nx) >= abs(ny):
        coords = [[p[1], p[2]] for p in points]
    else:
        coords = [[p[0], p[2]] for p in points]
    try:
        result = earcut.triangulate_float64(
            np.asarray(coords, dtype=np.float64),
            np.asarray([count], dtype=np.uint32)
        )
        triangles = [(int(result[i]), int(result[i + 1]), int(result[i + 2])) for i in range(0, len(result), 3)]
    except Exception:
        triangles = [(0, i, i + 1) for i in range(1, count - 1)]
    # Preserve the source polygon's outward winding. Projection + ear clipping
    # can reverse some triangles, which would make them disappear with
    # front-face culling even though the solid is geometrically closed.
    normal = np.asarray([nx, ny, nz], dtype=np.float64)
    oriented = []
    for a, b, c in triangles:
        pa, pb, pc = np.asarray(points[a]), np.asarray(points[b]), np.asarray(points[c])
        tn = np.cross(pb - pa, pc - pa)
        if float(np.dot(tn, normal)) < 0:
            oriented.append((a, c, b))
        else:
            oriented.append((a, b, c))
    return oriented


def triangulate_cityjson(feature: dict, offset_x: float, offset_y: float, reference_x: float, reference_y: float) -> list[dict]:
    vertices = feature.get("vertices", [])
    transform = feature.get("transform", {})
    scale = transform.get("scale", [0.001, 0.001, 0.001])
    translate = transform.get("translate", [0.0, 0.0, 0.0])
    raw_center_x = 0.0
    raw_center_y = 0.0
    if vertices:
        raw_xs = [v[0] * scale[0] + translate[0] for v in vertices]
        raw_ys = [v[1] * scale[1] + translate[1] for v in vertices]
        raw_center_x = (min(raw_xs) + max(raw_xs)) / 2
        raw_center_y = (min(raw_ys) + max(raw_ys)) / 2
    # Roofer may preserve the LAS offset or normalise back near the origin.
    shift_x = 0.0 if abs(raw_center_x - reference_x) < 200 else offset_x
    shift_y = 0.0 if abs(raw_center_y - reference_y) < 200 else offset_y
    buildings: dict[str, dict] = {}
    building_id_by_key: dict[str, str] = {}
    parts_by_parent: dict[str, list[dict]] = {}
    for obj_id, obj in feature.get("CityObjects", {}).items():
        if obj.get("type") == "Building":
            attributes = obj.get("attributes", {})
            building_id = str(attributes.get("id") or obj_id)
            building_id_by_key[obj_id] = building_id
            buildings[building_id] = {
                "id": building_id,
                "vertices": [],
                "triangles": [],
                "stats": {
                    "roofPlanes": attributes.get("rf_roof_planes"),
                    "roofType": attributes.get("rf_roof_type"),
                    "ridgeLines": attributes.get("rf_ridgelines"),
                    "rmse": attributes.get("rf_rmse_lod22"),
                    "success": attributes.get("rf_success"),
                    "roofMin": attributes.get("rf_h_roof_min"),
                    "roofMax": attributes.get("rf_h_roof_max"),
                    "ground": attributes.get("rf_h_ground"),
                },
                "roofPlanes": int(attributes.get("rf_roof_planes") or 0),
            }
        if obj.get("type") == "BuildingPart":
            for parent in obj.get("parents", []):
                parent_id = building_id_by_key.get(parent, parent)
                parts_by_parent.setdefault(parent_id, []).append(obj)

    for building_key, building in buildings.items():
        for obj in parts_by_parent.get(building_key, []):
            for geometry in obj.get("geometry", []):
                if geometry.get("type") != "Solid":
                    continue
                for shell in geometry.get("boundaries", []):
                    for surface in shell:
                        rings = surface if isinstance(surface, list) else [surface]
                        if not rings or len(rings[0]) < 3:
                            continue
                        points = []
                        for vertex_index in rings[0]:
                            vertex = vertices[vertex_index]
                            x = (vertex[0] * scale[0] + translate[0]) - shift_x
                            y = (vertex[1] * scale[1] + translate[1]) - shift_y
                            z = vertex[2] * scale[2] + translate[2]
                            points.append([x, y, z])
                        base = len(building["vertices"])
                        building["vertices"].extend(points)
                        for triangle in polygon_triangles(points):
                            building["triangles"].append([base + triangle[0], base + triangle[1], base + triangle[2]])
    return [value for value in buildings.values() if value["triangles"]]

def reconstruct(payload: dict) -> dict:
    raw_footprints = payload.get("footprints")
    if not raw_footprints:
        single = payload.get("footprint")
        raw_footprints = [{"id": str(payload.get("id") or "cityprint"), "ring": single}] if single else []
    points = payload.get("points")
    if not raw_footprints:
        raise ValueError("footprints are required")
    for item in raw_footprints:
        if not item.get("ring") or len(item["ring"]) < 3:
            raise ValueError("every footprint needs at least 3 points")
        if not item.get("id"):
            item["id"] = "cityprint"
    if not points or not points.get("roof") or not points.get("ground"):
        raise ValueError("points.roof and points.ground are required")
    with tempfile.TemporaryDirectory(prefix="cityprint-roofer-") as temp:
        root = Path(temp)
        offset_x = -min(float(p[0]) for p in points["roof"]) + 1000.0
        offset_y = -min(float(p[1]) for p in points["roof"]) + 1000.0
        las_path = root / "input.las"
        footprint_path = root / "footprint.geojson"
        out_dir = root / "out"
        out_dir.mkdir()
        write_las(las_path, points, offset_x, offset_y)
        write_footprint(footprint_path, raw_footprints, offset_x, offset_y)
        started = time.time()
        lod = str(payload.get("lod") or "22")
        extra = ["--lod13", "--no-lod22"] if lod == "13" else shlex.split(os.environ.get("ROOFER_ARGS", ""))
        completed = subprocess.run(
            [ROOFER, *extra, str(las_path), str(footprint_path), str(out_dir)],
            capture_output=True,
            text=True,
            timeout=300,
        )
        if completed.returncode != 0:
            raise RuntimeError((completed.stderr or completed.stdout or "roofer failed")[-2000:])
        files = list(out_dir.glob("*.city.jsonl"))
        if not files:
            raise RuntimeError("roofer produced no CityJSON")
        if os.environ.get("ROOFER_KEEP"):
            shutil.copy(files[0], "/tmp/roofer-last.city.jsonl")
        reference_x = (min(float(p[0]) for p in points['roof']) + max(float(p[0]) for p in points['roof'])) / 2
        reference_y = (min(float(p[1]) for p in points['roof']) + max(float(p[1]) for p in points['roof'])) / 2
        buildings = []
        for path in files:
            for line in path.read_text().splitlines():
                if not line.strip():
                    continue
                parsed = json.loads(line)
                if parsed.get("CityObjects"):
                    buildings.extend(triangulate_cityjson(parsed, offset_x, offset_y, reference_x, reference_y))
        if not buildings:
            raise RuntimeError("roofer CityJSON has no building solids")
        # Roofer can re-origin its output; align each mesh to its input
        # footprint by centre so app anchors and print coordinates line up.
        footprint_by_id = {str(item["id"]): item["ring"] for item in raw_footprints}
        for item in buildings:
            ring = footprint_by_id.get(item["id"])
            if not ring or not item["vertices"]:
                continue
            xs = [p[0] for p in ring]
            ys = [p[1] for p in ring]
            target_x = (min(xs) + max(xs)) / 2
            target_y = (min(ys) + max(ys)) / 2
            vx = [v[0] for v in item["vertices"]]
            vy = [v[1] for v in item["vertices"]]
            dx = target_x - (min(vx) + max(vx)) / 2
            dy = target_y - (min(vy) + max(vy)) / 2
            for vertex in item["vertices"]:
                vertex[0] += dx
                vertex[1] += dy
        total_planes = sum(item["roofPlanes"] for item in buildings)
        result = {
            "ok": True,
            "source": "roofer",
            "seconds": round(time.time() - started, 3),
            "buildingCount": len(buildings),
            "roofPlanes": total_planes,
            "buildings": buildings,
        }
        if len(buildings) == 1:
            result.update({
                "vertices": buildings[0]["vertices"],
                "triangles": buildings[0]["triangles"],
                "stats": buildings[0]["stats"],
            })
        return result


class Handler(BaseHTTPRequestHandler):
    server_version = "CityprintRoofer/0.1"

    def log_message(self, fmt: str, *args) -> None:
        sys.stderr.write("[%s] %s\n" % (time.strftime("%Y-%m-%d %H:%M:%S"), fmt % args))

    def send_json(self, status: int, value: dict) -> None:
        body = json.dumps(value).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        if self.path == "/health":
            self.send_json(200, {"ok": True, "roofer": ROOFER, "pid": os.getpid()})
        else:
            self.send_json(404, fail("not found", 404))

    def do_POST(self) -> None:
        if self.path != "/reconstruct":
            self.send_json(404, fail("not found", 404))
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length <= 0 or length > MAX_BODY:
                raise ValueError("invalid content length")
            payload = json.loads(self.rfile.read(length))
            result = reconstruct(payload)
            self.send_json(200, result)
        except Exception as error:  # noqa: BLE001
            self.log_message("reconstruction failed: %s", error)
            self.send_json(500, fail(str(error), 500))


def main() -> None:
    if not Path(ROOFER).exists():
        raise SystemExit(f"Roofer binary not found: {ROOFER}")
    server = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    print(f"Cityprint Roofer service on :{PORT} using {ROOFER}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
