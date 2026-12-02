"""Device-wide KML layers, shared through approved Reticulum team links."""

import asyncio
from contextlib import closing
import gzip
import hashlib
import io
import json
import math
import posixpath
import re
import sqlite3
from urllib.parse import unquote, urlsplit
from xml.etree import ElementTree as ET
import zipfile

from fastapi import APIRouter, HTTPException, Request, Response
from PIL import Image, UnidentifiedImageError


MAX_FILE_BYTES = 32 * 1024 * 1024
MAX_XML_BYTES = 8 * 1024 * 1024
MAX_ASSET_BYTES = 8 * 1024 * 1024
PAGE_SIZE = 50
RPC_PATH = "/intel/map-files"
MIME_TYPES = {"PNG": "image/png", "JPEG": "image/jpeg", "WEBP": "image/webp"}


def json_bytes(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode()


def coordinate_parts(value):
    lon, lat = map(float, value[:2])
    if not -180 <= lon <= 180 or not -90 <= lat <= 90:
        raise ValueError("Invalid KML coordinates")
    return [lon, lat]


def coordinates(node):
    return [coordinate_parts(value.split(",")) for value in (node.findtext("coordinates") or "").split()]


def geometries(node):
    for element in node:
        kind = element.tag
        if kind in {"MultiGeometry", "MultiTrack"}:
            yield from geometries(element)
        elif kind == "Point":
            points = coordinates(element)
            if points:
                yield {"type": "Point", "coordinates": points[0]}
        elif kind in {"LineString", "LinearRing", "Track"}:
            points = ([coordinate_parts((coord.text or "").split()) for coord in element.findall("coord")]
                      if kind == "Track" else coordinates(element))
            if len(points) >= 2:
                yield {"type": "LineString", "coordinates": points}
        elif kind == "Polygon":
            rings = []
            for ring in [*element.findall("outerBoundaryIs/LinearRing"), *element.findall("innerBoundaryIs/LinearRing")]:
                points = coordinates(ring)
                if len(points) >= 3:
                    if points[0] != points[-1]:
                        points.append(points[0])
                    rings.append(points)
            if rings:
                yield {"type": "Polygon", "coordinates": rings}


def overlay_corners(node):
    quad = node.find("LatLonQuad")
    if quad is not None:
        points = coordinates(quad)
        if len(points) != 4:
            raise ValueError("A KML image overlay needs four corners")
        return points[::-1]
    box = node.find("LatLonBox")
    if box is None:
        raise ValueError("A KML image overlay needs map bounds")
    west, east = [float(box.findtext(key) or "nan") for key in ("west", "east")]
    north, south = [float(box.findtext(key) or "nan") for key in ("north", "south")]
    angle = math.radians(float(box.findtext("rotation") or "0"))
    points = [coordinate_parts(pair) for pair in [(west, north), (east, north), (east, south), (west, south)]]
    if not angle:
        return points
    center_x = (west + east) / 2
    center_y = (north + south) / 2
    scale = max(.01, math.cos(math.radians(center_y)))
    c, s = math.cos(angle), math.sin(angle)
    result = []
    for lon, lat in points:
        x, y = (lon - center_x) * scale, lat - center_y
        result.append([center_x + (x * c - y * s) / scale, center_y + x * s + y * c])
    return result


def read_member(archive, name, maximum):
    info = archive.getinfo(name)
    if info.file_size > maximum:
        raise ValueError("An item inside the KMZ is too large")
    with archive.open(info) as member:
        data = member.read(maximum + 1)
    if len(data) > maximum:
        raise ValueError("An item inside the KMZ is too large")
    return data


def parse_map_file(name, raw):
    if name.lower().endswith(".kmz"):
        with zipfile.ZipFile(io.BytesIO(raw)) as archive:
            entries = [item for item in archive.namelist() if item.lower().endswith(".kml")]
            if not entries:
                raise ValueError("The KMZ does not contain a KML document")
            entry = "doc.kml" if "doc.kml" in entries else min(entries, key=lambda item: (item.count("/"), item))
            return parse_kml(read_member(archive, entry, MAX_XML_BYTES), archive, posixpath.dirname(entry))
    return parse_kml(raw)


def parse_kml(raw, archive=None, directory=""):
    if len(raw) > MAX_XML_BYTES:
        raise ValueError("The KML document is too large")
    # Strip NUL padding for the DTD check so UTF-16 declarations are covered too.
    if re.search(br"<!\s*(DOCTYPE|ENTITY)\b", raw.replace(b"\0", b""), re.I):
        raise ValueError("KML document declarations are unsupported")
    root = ET.fromstring(raw)
    for node in root.iter():
        node.tag = node.tag.rsplit("}", 1)[-1]
    if root.tag != "kml":
        raise ValueError("Choose a KML or KMZ map file")

    features, overlays, assets = [], [], {}
    source_assets = {}
    total_assets = 0
    skipped = sum(1 for _ in root.iter("NetworkLink"))
    for placemark in root.iter("Placemark"):
        properties = {"name": (placemark.findtext("name") or "").strip()[:160],
                      "description": (placemark.findtext("description") or "").strip()[:2000]}
        features.extend({"type": "Feature", "geometry": shape, "properties": properties} for shape in geometries(placemark))

    for overlay in root.iter("GroundOverlay"):
        target = urlsplit(overlay.findtext("Icon/href") or "")
        name = posixpath.normpath(posixpath.join(directory, unquote(target.path)))
        if archive is None or target.scheme or target.netloc or name.startswith(("/", "../")):
            skipped += 1
            continue
        if name not in source_assets:
            try:
                image_data = read_member(archive, name, MAX_ASSET_BYTES)
                with Image.open(io.BytesIO(image_data)) as image:
                    image_type = MIME_TYPES.get(image.format)
                    if not image_type or image.width * image.height > 16_000_000:
                        skipped += 1
                        continue
                    image.verify()
            except (KeyError, UnidentifiedImageError, OSError, Image.DecompressionBombError):
                skipped += 1
                continue
            asset = hashlib.sha256(image_data).hexdigest()
            source_assets[name] = asset
            if asset not in assets:
                total_assets += len(image_data)
                if total_assets > MAX_FILE_BYTES:
                    raise ValueError("The KMZ contains too much image data")
                assets[asset] = image_type, image_data
        overlays.append({"asset": source_assets[name], "coordinates": overlay_corners(overlay)})

    if not features and not overlays:
        raise ValueError("No map geometry or embedded ground overlays found. External KML links are skipped.")
    content = json_bytes({"type": "FeatureCollection", "features": features, "overlays": overlays})
    if len(content) > MAX_FILE_BYTES:
        raise ValueError("The converted map layer is too large")
    packed = gzip.compress(content, compresslevel=5, mtime=0)
    if len(packed) > MAX_ASSET_BYTES:
        raise ValueError("The converted map layer is too large")
    return packed, assets, len(features), len(overlays), skipped


def check_id(value, *, optional=False):
    if not (optional and value == "") and (not isinstance(value, str) or not re.fullmatch(r"[a-f0-9]{64}", value)):
        raise ValueError("Invalid map file identifier")
    return value


class MapFileLibrary:
    def __init__(self, directory):
        self.path = directory / "map-files.sqlite3"

    def connect(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        db = sqlite3.connect(self.path, timeout=15)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys = ON")
        db.executescript("""
            CREATE TABLE IF NOT EXISTS layers (
                id TEXT PRIMARY KEY, name TEXT NOT NULL, features INTEGER NOT NULL,
                overlays INTEGER NOT NULL, skipped INTEGER NOT NULL, content BLOB NOT NULL
            );
            CREATE TABLE IF NOT EXISTS assets (
                layer TEXT NOT NULL REFERENCES layers(id) ON DELETE CASCADE,
                id TEXT NOT NULL, mime TEXT NOT NULL, content BLOB NOT NULL, PRIMARY KEY (layer, id)
            );
        """)
        return db

    def add(self, name, raw):
        name = name.replace("\\", "/").rsplit("/", 1)[-1].strip()
        if len(name) > 180 or not name.lower().endswith((".kml", ".kmz")):
            raise ValueError("Choose a KML or KMZ map file with a name under 180 characters")
        if not raw or len(raw) > MAX_FILE_BYTES:
            raise ValueError("Choose a nonempty file up to 32 MiB")
        identifier = hashlib.sha256(raw).hexdigest()
        with closing(self.connect()) as db, db:
            if not db.execute("SELECT id FROM layers WHERE id = ?", (identifier,)).fetchone():
                packed, assets, features, overlays, skipped = parse_map_file(name, raw)
                inserted = db.execute("INSERT OR IGNORE INTO layers VALUES (?, ?, ?, ?, ?, ?)",
                                      (identifier, name, features, overlays, skipped, packed))
                if inserted.rowcount:
                    db.executemany("INSERT INTO assets VALUES (?, ?, ?, ?)",
                                   ((identifier, asset, mime, content) for asset, (mime, content) in assets.items()))
            return dict(db.execute("SELECT id, name, features, overlays, skipped FROM layers WHERE id = ?",
                                   (identifier,)).fetchone())

    def list(self, after=""):
        with closing(self.connect()) as db:
            rows = db.execute("SELECT id, name, features, overlays, skipped FROM layers WHERE id > ? ORDER BY id LIMIT ?",
                              (check_id(after, optional=True), PAGE_SIZE + 1)).fetchall()
        return {"files": [dict(row) for row in rows[:PAGE_SIZE]],
                "next": rows[PAGE_SIZE - 1]["id"] if len(rows) > PAGE_SIZE else None}

    def read(self, identifier, asset=None):
        with closing(self.connect()) as db:
            if asset is None:
                row = db.execute("SELECT 'application/geo+json' AS mime, content FROM layers WHERE id = ?",
                                 (check_id(identifier),)).fetchone()
            else:
                row = db.execute("SELECT mime, content FROM assets WHERE layer = ? AND id = ?",
                                 (check_id(identifier), check_id(asset))).fetchone()
        if row is None:
            raise FileNotFoundError("Map file no longer available")
        return dict(row)

    def remove(self, identifier):
        with closing(self.connect()) as db, db:
            db.execute("DELETE FROM layers WHERE id = ?", (check_id(identifier),))

    def reply(self, request):
        if not isinstance(request, dict):
            raise ValueError("Invalid shared map request")
        if set(request) == {"after"}:
            return self.list(request["after"])
        if set(request) == {"file", "asset"}:
            return self.read(request["file"], request["asset"])
        raise ValueError("Invalid shared map request")


def map_file_router(library, intel_host, local_request, can_manage):
    router = APIRouter(prefix="/api/map-files")

    def manage(request):
        if not local_request(request) or not can_manage(request):
            raise HTTPException(403, "Manage shared map files on the host device")

    async def read(request, query, host):
        if not local_request(request):
            raise HTTPException(403, "Open shared map files in Reticom")
        try:
            if host:
                from .continuity import rpc

                reply, _ = await asyncio.to_thread(rpc, *host, RPC_PATH, query,
                                                    timeout=60, max_response_size=MAX_ASSET_BYTES + 65536)
                if intel_host(request) != host:
                    raise HTTPException(403, "The active team changed")
                if not isinstance(reply, dict):
                    raise ValueError("Invalid host response")
                if reply.get("error"):
                    status = reply.get("status")
                    raise HTTPException(status if status in (403, 404, 503) else 503, "Shared map file access is unavailable")
                return reply
            if not can_manage(request):
                return {"files": [], "next": None} if "after" in query else None
            return await asyncio.to_thread(library.reply, query)
        except FileNotFoundError as exc:
            raise HTTPException(404, str(exc)) from exc
        except (OSError, ValueError, sqlite3.Error) as exc:
            raise HTTPException(503, "Could not load shared map files") from exc

    @router.get("")
    async def files(request: Request, after: str = ""):
        try:
            check_id(after, optional=True)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        host = intel_host(request)
        result = await read(request, {"after": after}, host)
        return {**result, "library": host[1] if host else "local", "can_manage": can_manage(request)}

    @router.post("")
    async def upload(request: Request, name: str):
        manage(request)
        raw = bytearray()
        async for chunk in request.stream():
            if len(raw) + len(chunk) > MAX_FILE_BYTES:
                raise HTTPException(413, "Each map file can be up to 32 MiB")
            raw.extend(chunk)
        try:
            return await asyncio.to_thread(library.add, name, raw)
        except (ValueError, KeyError, ET.ParseError, OverflowError, zipfile.BadZipFile, RuntimeError) as exc:
            raise HTTPException(422, f"Could not import map file. {exc}") from exc

    @router.get("/{identifier}")
    @router.get("/{identifier}/image/{asset}")
    async def content(request: Request, identifier: str, asset: str | None = None):
        try:
            check_id(identifier)
            if asset is not None:
                check_id(asset)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        data = await read(request, {"file": identifier, "asset": asset}, intel_host(request))
        mime = "application/geo+json" if asset is None else (data or {}).get("mime")
        if not data or data.get("mime") != mime or (asset is not None and mime not in MIME_TYPES.values()):
            raise HTTPException(404, "Map file no longer available")
        headers = {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}
        if asset is None:
            headers["Content-Encoding"] = "gzip"
        return Response(data["content"], media_type=mime, headers=headers)

    @router.delete("/{identifier}", status_code=204)
    async def remove(request: Request, identifier: str):
        manage(request)
        try:
            await asyncio.to_thread(library.remove, identifier)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc

    return router
