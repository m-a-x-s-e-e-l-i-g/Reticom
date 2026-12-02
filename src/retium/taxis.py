"""Reticom's device-local client for the Open Taxi Data API."""

import asyncio
import re
import time
from urllib.error import HTTPError

from .osm_cache import intersects
from .traffic import clean, fetch_traffic_json, flight_retry_at, inside, number, point_feature

TAXI_PROJECT = "https://opentaxidata.org/"
TAXI_URL = f"{TAXI_PROJECT}v1/taxis"
POLL_INTERVAL = 60
MAX_MARKERS = 1500
TAXI_PACK = {
    "id": "available-taxis", "title": "Available taxis", "source": "Open Taxi Data",
    "source_url": TAXI_PROJECT, "attribution": "Open Taxi Data contributors",
    "description": "Live positions of taxis available for hire in supported regions. Refreshed about once a minute.",
    "min_zoom": 11, "ttl_seconds": POLL_INTERVAL, "credential_fields": [],
}
TAXI_ID = TAXI_PACK["id"]


def taxi_snapshot(document, now):
    if not isinstance(document, dict) or document.get("type") != "FeatureCollection":
        raise ValueError("Invalid taxi feed")
    metadata, features = document.get("sources"), document.get("features")
    if not isinstance(metadata, list) or not isinstance(features, list):
        raise ValueError("Invalid taxi feed")
    sources = {}
    for row in metadata:
        if not isinstance(row, dict) or not isinstance(row.get("id"), str) or not 1 <= len(row["id"]) <= 64:
            continue
        bounds = row.get("bounds")
        if not isinstance(bounds, list) or len(bounds) != 4:
            continue
        west, south, east, north = (number(v, -limit, limit) for v, limit in zip(bounds, (180, 90, 180, 90)))
        if None in (west, south, east, north) or west >= east or south >= north:
            continue
        updated = number(row.get("observed_at"), 0, now + 30)
        expires = number(row.get("expires_at"), 0, now + 3630)
        status = row.get("status")
        if updated is None or expires is None or expires < updated or status not in ("fresh", "stale"):
            updated, expires, status = 0, 0, "unavailable"
        sources[row["id"]] = ((west, south, east, north), status, {
            "kind": "taxi", "title": "Available taxi", "observed_at": updated, "expires_at": expires,
            "source": clean(row.get("name"), 100) or TAXI_PACK["source"],
            "source_url": clean(row.get("documentation"), 512),
            "attribution": clean(row.get("attribution"), 150),
            "attribution_url": clean(row.get("license_url"), 512),
        })

    points = {}
    for feature in features:
        if not isinstance(feature, dict) or feature.get("type") != "Feature":
            continue
        geometry, props = feature.get("geometry"), feature.get("properties")
        if not isinstance(geometry, dict) or geometry.get("type") != "Point" or not isinstance(props, dict):
            continue
        source = props.get("source")
        if not isinstance(source, str) or source not in sources:
            continue
        bounds, _, properties = sources[source]
        if properties["expires_at"] <= now:
            continue
        pair = geometry.get("coordinates")
        if not isinstance(pair, list) or len(pair) != 2:
            continue
        lon = number(pair[0], bounds[0], bounds[2])
        lat = number(pair[1], bounds[1], bounds[3])
        if lon is None or lat is None:
            continue
        observed = number(props.get("observed_at", properties["observed_at"]), 0, now + 30)
        expires = number(props.get("expires_at", properties["expires_at"]), now, properties["expires_at"])
        if observed is None or expires is None or expires <= now or expires < observed:
            continue
        details = {**properties, "observed_at": observed, "expires_at": expires,
                   "vehicle_timestamp": "observed_at" in props}
        taxi_type, capacity = props.get("taxi_type"), props.get("passenger_capacity")
        if taxi_type in ("O", "P", "W"):
            details["taxi_type"] = taxi_type
        if type(capacity) is int and 1 <= capacity <= 16:
            details["passenger_capacity"] = capacity
        token = props.get("motion_id")
        key = f"{source}:{lon}:{lat}"
        if isinstance(token, str) and re.fullmatch(r"[A-Za-z0-9_-]{20}", token):
            key = details["identity"] = f"{source}:{token}"
        previous = points.get(key)
        if previous is None or observed > previous["properties"]["observed_at"]:
            points[key] = point_feature(key, lon, lat, details)
    return list(sources.values()), list(points.values())


class AvailableTaxis:
    def __init__(self, *, fetch=fetch_traffic_json, clock=time.time):
        self.fetch, self.clock = fetch, clock
        self.lock = asyncio.Lock()
        self.next_request = 0
        self.sources = None
        self.points = []
        self.failed = False

    async def load(self, bounds, zoom, empty):
        if zoom < TAXI_PACK["min_zoom"]:
            return {**empty, "status": "zoom_in", "note": "Zoom in to see available taxis."}
        async with self.lock:
            if self.clock() >= self.next_request:
                try:
                    payload = await asyncio.to_thread(self.fetch, TAXI_URL, "Reticom public taxi availability")
                    self.sources, self.points = taxi_snapshot(payload, self.clock())
                    self.failed = False
                except (OSError, ValueError) as error:
                    self.failed = True
                    now = self.clock()
                    self.next_request = now + POLL_INTERVAL
                    if isinstance(error, HTTPError) and error.code in (429, 503):
                        self.next_request = max(self.next_request, flight_retry_at(error, now, self.next_request))
                else:
                    self.next_request = self.clock() + POLL_INTERVAL
            now = self.clock()
            local = [(status, props) for area, status, props in self.sources or [] if intersects(area, bounds)]
            if self.sources is not None and not local:
                return {**empty, "status": "uncovered", "note": "Open Taxi Data has no live feed in this area."}
            current = [props for status, props in local if status == "fresh" and props["expires_at"] > now]
            visible = [point for point in self.points if point["properties"]["expires_at"] > now and inside(point, bounds)]
            failed = self.failed

        if len(visible) > MAX_MARKERS:
            west, south, east, north = bounds
            lon, lat = (west + east) / 2, (south + north) / 2
            visible.sort(key=lambda point: sum((value - center) ** 2 for value, center in
                                               zip(point["geometry"]["coordinates"], (lon, lat))))
        status = "fresh" if current and not failed else "stale" if visible else "error"
        shown = [point["properties"] for point in visible[:MAX_MARKERS]] or current
        return {**empty, "status": status, "features": visible[:MAX_MARKERS],
                "fetched_at": min((props["observed_at"] for props in shown), default=None),
                "expires_at": min((props["expires_at"] for props in shown), default=None),
                "truncated": len(visible) > MAX_MARKERS,
                "error": "Taxi availability feed unavailable · retrying" if status != "fresh" else None}
