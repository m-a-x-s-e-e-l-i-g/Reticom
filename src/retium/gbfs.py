"""Public shared vehicle availability snapshots."""

import asyncio
from datetime import datetime
import hashlib
import time
from urllib.error import HTTPError
from urllib.parse import urlsplit

from .osm_cache import intersects
from .traffic import fetch_traffic_json, flight_retry_at, inside, number, point_feature

GBFS_URL = "https://gbfs.org/documentation/reference/#vehicle_statusjson"
GBFS_MAX_AGE = 300
GBFS_MIN_ZOOM = 12
GBFS_PACKS = [
    {"id": "shared-bikes", "title": "Parked shared bicycles", "source": "GBFS",
     "source_url": GBFS_URL, "attribution": "Participating GBFS operators", "description": "Available bicycles and e-bikes in supported cities.",
     "min_zoom": GBFS_MIN_ZOOM, "ttl_seconds": 60, "credential_fields": []},
    {"id": "shared-scooters", "title": "Parked shared e-scooters", "source": "GBFS",
     "source_url": GBFS_URL, "attribution": "Participating GBFS operators", "description": "Available e-scooters in supported cities.",
     "min_zoom": GBFS_MIN_ZOOM, "ttl_seconds": 60, "credential_fields": []},
]
GBFS_IDS = frozenset(pack["id"] for pack in GBFS_PACKS)
GBFS_KINDS = {"shared-bikes": "bicycle", "shared-scooters": "scooter"}
BOLT_TERMS = "https://bolt.eu/en/legal/micromobility/security-gbfs-license/"
LIME_TERMS = "https://www.li.me/gbfs-terms"
DOTT_PUBLIC = "https://mobilitydatabase.org/feeds/gbfs/gbfs-dott-brussels"
CROW_VEHICLES = "https://api.datadeelmobiliteit.nl/vehicles"
CROW_DOCS = "https://docs.dashboarddeelmobiliteit.nl/api_docs/available_vehicles/"

# Regional selection keeps requests local to the visible city.
SYSTEMS = (
    ("Bolt", "Brussels", (4.23, 50.75, 4.55, 50.98), "https://mds.bolt.eu/gbfs/3/336/gbfs", BOLT_TERMS),
    ("Bolt", "Liverpool", (-3.04, 53.30, -2.75, 53.55), "https://mds.bolt.eu/gbfs/3/412/gbfs", BOLT_TERMS),
    ("Bolt", "Oslo", (10.53, 59.80, 10.99, 60.02), "https://api.entur.io/mobility/v2/gbfs/v3/boltoslo/gbfs", BOLT_TERMS),
    ("Dott", "Berlin", (13.06, 52.33, 13.78, 52.68), "https://gbfs.api.ridedott.com/public/v2/berlin/gbfs.json",
     "https://mobilitydatabase.org/feeds/gbfs/gbfs-dott-berlin"),
    ("Dott", "Brussels", (4.23, 50.75, 4.55, 50.98), "https://gbfs.api.ridedott.com/public/v2/brussels/gbfs.json", DOTT_PUBLIC),
    ("Dott", "Paris", (2.15, 48.76, 2.51, 48.95), "https://gbfs.api.ridedott.com/public/v2/paris/gbfs.json",
     "https://mobilitydatabase.org/feeds/gbfs/gbfs-dott-paris"),
    ("Lime", "Chicago", (-87.95, 41.63, -87.49, 42.08), "https://data.lime.bike/api/partners/v2/gbfs/chicago/gbfs.json", LIME_TERMS),
    ("Lime", "Lille", (2.90, 50.50, 3.25, 50.76), "https://data.lime.bike/api/partners/v2/gbfs/lille/gbfs.json", LIME_TERMS),
    ("Lime", "Rotterdam", (4.28, 51.81, 4.67, 52.00), CROW_VEHICLES, CROW_DOCS),
)
FORM_FACTORS = {"bicycle": "bicycle", "cargo_bicycle": "bicycle", "scooter": "scooter",
                "scooter_standing": "scooter", "scooter_seated": "scooter"}
MAX_FEATURES = 1200


def fetch_gbfs(url):
    if url == CROW_VEHICLES:
        # CROW publishes one national snapshot without a geographic filter.
        return fetch_traffic_json(url, "Reticom/0.5 public-GBFS", max_bytes=12_000_000)
    return fetch_traffic_json(url, "Reticom/0.5 public-GBFS")


def data_object(document):
    data = document.get("data") if isinstance(document, dict) else None
    if not isinstance(data, dict):
        raise ValueError("Invalid GBFS feed")
    return data


def discovery_links(document, discovery):
    data = data_object(document)
    origin = urlsplit(discovery)
    groups = [data, *(item for item in data.values() if isinstance(item, dict))]
    resolved = {}
    for group in groups:
        if not isinstance(group.get("feeds"), list):
            continue
        for item in group["feeds"]:
            if not isinstance(item, dict) or item.get("name") not in ("vehicle_status", "free_bike_status", "vehicle_types"):
                continue
            url = item.get("url")
            if not isinstance(url, str) or len(url) > 1000 or any(char.isspace() for char in url):
                continue
            parts = urlsplit(url)
            if parts.scheme == "https" and parts.netloc == origin.netloc and not parts.fragment:
                resolved.setdefault(item["name"], url)
    if not (resolved.get("vehicle_status") or resolved.get("free_bike_status")):
        raise ValueError("GBFS vehicle feed missing")
    return resolved


def vehicle_types(document):
    rows = data_object(document).get("vehicle_types")
    if not isinstance(rows, list):
        raise ValueError("GBFS vehicle types missing")
    return {row["vehicle_type_id"]: (FORM_FACTORS.get(row.get("form_factor")), row.get("propulsion_type"))
            for row in rows if isinstance(row, dict) and isinstance(row.get("vehicle_type_id"), str)
            and isinstance(row.get("form_factor"), str)}


def feed_time(value):
    if isinstance(value, str):
        try:
            timestamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
            return timestamp.timestamp() if timestamp.tzinfo else None
        except (ValueError, OverflowError, OSError):
            return None
    return number(value, 0)


def available_vehicles(document, kinds, system, now):
    operator, _, area, discovery, source_url = system
    crow = discovery == CROW_VEHICLES
    attribution = f"{operator} · CROW Dashboard Deelmobiliteit" if crow else operator
    updated = feed_time(document.get("last_updated")) if isinstance(document, dict) else None
    data = data_object(document)
    rows = data.get("vehicles", data.get("bikes"))
    if updated is None or not -30 <= now - updated <= GBFS_MAX_AGE or not isinstance(rows, list):
        raise ValueError("GBFS vehicle status is missing or expired")
    result = {}
    for row in rows:
        if not isinstance(row, dict) or row.get("is_reserved") not in (False, 0) or row.get("is_disabled") not in (False, 0):
            continue
        vehicle = row.get("vehicle_id", row.get("bike_id"))
        lon, lat = number(row.get("lon"), -180, 180), number(row.get("lat"), -90, 90)
        if not isinstance(vehicle, str) or not 0 < len(vehicle) <= 200 or lon is None or lat is None:
            continue
        type_id = row.get("vehicle_type_id")
        if crow:
            if row.get("system_id") != "lime" or row.get("form_factor") not in ("bicycle", "cargo_bicycle"):
                continue
            kind, power = "bicycle", row.get("propulsion_type")
        elif kinds is None:
            kind, power = ("bicycle", "human") if type_id is None else (None, None)
        else:
            kind, power = kinds.get(type_id, (None, None)) if isinstance(type_id, str) else (None, None)
        if not kind or (kind == "scooter" and power not in ("electric", "electric_assist")):
            continue
        identifier = hashlib.blake2s(f"{discovery}:{vehicle}".encode(), digest_size=10).hexdigest()
        title = "E-scooter" if kind == "scooter" else "E-bike" if power in ("electric", "electric_assist") else "Bicycle"
        feature = point_feature(f"gbfs-{identifier}", lon, lat, {
            "kind": kind, "title": title, "observed_at": updated, "availability": "available",
            "source": operator, "source_url": source_url, "attribution": attribution,
        })
        if inside(feature, area):
            result[identifier] = feature
    ttl = number(document.get("ttl"), 0) or 0
    return updated, max(60, ttl), list(result.values())


class SharedMobility:
    def __init__(self, systems=SYSTEMS, fetch=fetch_gbfs, clock=time.time):
        self.systems, self.fetch, self.clock = systems, fetch, clock
        self.locks = {system[3]: asyncio.Lock() for system in systems}
        self.metadata = {}
        self.snapshots = {}

    async def snapshot(self, system):
        discovery = system[3]
        async with self.locks[discovery]:
            now = self.clock()
            until, updated, positions, failed = self.snapshots.get(discovery, (0, 0, [], False))
            if now >= until:
                try:
                    status_url, kinds = discovery, None
                    if discovery != CROW_VEHICLES:
                        metadata_until, links, kinds = self.metadata.get(discovery, (0, {}, None))
                        if now >= metadata_until:
                            links = discovery_links(await asyncio.to_thread(self.fetch, discovery), discovery)
                            kinds = vehicle_types(await asyncio.to_thread(self.fetch, links["vehicle_types"])) if "vehicle_types" in links else None
                            self.metadata[discovery] = (now + 3600, links, kinds)
                        status_url = links.get("vehicle_status") or links["free_bike_status"]
                    document = await asyncio.to_thread(self.fetch, status_url)
                    updated, ttl, positions = available_vehicles(document, kinds, system, self.clock())
                    until, failed = self.clock() + ttl, False
                except (OSError, ValueError) as error:
                    until, failed = self.clock() + 60, True
                    if isinstance(error, HTTPError) and error.code in (429, 503):
                        until = flight_retry_at(error, self.clock(), until)
                self.snapshots[discovery] = (until, updated, positions, failed)
                if positions and not failed:
                    expires_in = max(0, GBFS_MAX_AGE - (self.clock() - updated))
                    asyncio.get_running_loop().call_later(expires_in, self.expire, discovery, updated)
            if updated and self.clock() - updated > GBFS_MAX_AGE:
                self.snapshots[discovery] = (until, 0, [], True)
                return [], True
            return positions, failed

    def expire(self, discovery, updated):
        until, snapshot_time, _, _ = self.snapshots[discovery]
        if snapshot_time == updated:
            self.snapshots[discovery] = (until, 0, [], True)

    async def load(self, pack, bounds, zoom, empty):
        if zoom < GBFS_MIN_ZOOM:
            return {**empty, "status": "zoom_in", "note": "Zoom in to see parked shared vehicles."}
        systems = [system for system in self.systems
                   if (system[3] != CROW_VEHICLES or pack == "shared-bikes") and intersects(system[2], bounds)]
        if not systems:
            return {**empty, "status": "uncovered", "note": "No supported GBFS feed in this area."}
        if len(systems) > 4:
            return {**empty, "status": "zoom_in", "note": "Zoom in to choose a city."}
        snapshots = await asyncio.gather(*(self.snapshot(system) for system in systems))
        features = [feature for positions, _ in snapshots for feature in positions
                    if feature["properties"]["kind"] == GBFS_KINDS[pack] and inside(feature, bounds)]
        if len(features) > MAX_FEATURES:
            west, south, east, north = bounds
            lon, lat = (west + east) / 2, (south + north) / 2
            features.sort(key=lambda feature: sum((actual - center) ** 2 for actual, center in
                                                  zip(feature["geometry"]["coordinates"], (lon, lat))))
        failures = sum(failed for _, failed in snapshots)
        status = "stale" if failures == len(snapshots) and features else "error" if failures == len(snapshots) else "fresh"
        error = "Shared mobility feeds unavailable · retrying" if failures == len(snapshots) else None
        return {**empty, "features": features[:MAX_FEATURES], "status": status, "error": error,
                "coverage_complete": not failures, "truncated": len(features) > MAX_FEATURES,
                "note": "Some GBFS feeds are unavailable." if 0 < failures < len(snapshots) else None}
