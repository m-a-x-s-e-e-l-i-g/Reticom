"""Regional, read-only positions from the Open Glider Network's public live map."""

import asyncio
from collections import OrderedDict
import math
import re
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, build_opener
from xml.etree import ElementTree

from .traffic import MAX_TARGETS, _NoRedirect, clean, flight_retry_at, inside, number, point_feature

OGN_SOURCE = "Open Glider Network"
OGN_SOURCE_URL = "https://www.glidernet.org/ogn-data-usage/"
OGN_ATTRIBUTION = "Open Glider Network contributors · ODbL"
OGN_CATEGORIES = {"1": ("glider", "Glider"), "6": ("hang_glider", "Hang glider"),
                  "7": ("paraglider", "Paraglider"), "13": ("drone", "Drone / UAV")}
OGN_MAX_AGE = 120
OGN_REFRESH = 15


def fetch_ogn(bounds):
    west, south, east, north = bounds
    url = "https://live.glidernet.org/lxml.php?" + urlencode(
        {"a": 0, "b": north, "c": south, "d": east, "e": west, "z": 0}
    )
    request = Request(url, headers={"User-Agent": "Reticom/0.5 Open-Glider-Network", "Accept": "text/xml"})
    with build_opener(_NoRedirect()).open(request, timeout=8) as response:
        return response.read(1_000_001)


def parse_ogn(payload, now):
    if len(payload) > 1_000_000:
        raise ValueError("Invalid Open Glider Network response")
    xml = payload.decode("utf-8-sig")
    if "<!DOCTYPE" in xml:
        raise ValueError("Invalid Open Glider Network response")
    try:
        root = ElementTree.fromstring(xml)
    except ElementTree.ParseError as error:
        raise ValueError("Invalid Open Glider Network response") from error
    if root.tag != "markers":
        raise ValueError("Invalid Open Glider Network response")
    targets = {}
    for row in root.iterfind("m"):
        fields = row.get("a", "").split(",")
        if len(fields) < 14 or fields[10] not in OGN_CATEGORIES:
            continue
        lat, lon = number(fields[0], -90, 90), number(fields[1], -180, 180)
        age = number(fields[6], 0, OGN_MAX_AGE)
        time = re.fullmatch(r"([01]\d|2[0-3]):([0-5]\d):([0-5]\d)", fields[5])
        public_id = fields[13].lower()
        if lat is None or lon is None or age is None or not time or not re.fullmatch(r"[0-9a-f]{1,16}", public_id):
            continue
        hour, minute, second = map(int, time.groups())
        observed = int(now // 86400) * 86400 + hour * 3600 + minute * 60 + second
        if observed > now + 30:
            observed -= 86400
        if now - observed > OGN_MAX_AGE:
            continue
        identity = f"ogn-{public_id}"
        if identity in targets and targets[identity]["properties"]["position_time"] >= observed:
            continue
        kind, label = OGN_CATEGORIES[fields[10]]
        # OGN blanks the device ID for anonymous entries. Use its public marker
        # key for motion and show labels only when the service publishes an ID.
        identified = bool(re.fullmatch(r"[0-9a-fA-F]{6}", fields[12]) and fields[12] != "000000")
        registration = clean(fields[3], 24) if identified else ""
        callsign = clean(fields[2], 24) if identified and not fields[2].startswith("_") else ""
        speed = number(fields[8], 0, 2500)
        targets[identity] = point_feature(identity, lon, lat, {
            "identity": identity, "traffic_pack": "ogn", "traffic_type": kind, "affiliation": "unknown",
            "title": registration or callsign or label, "registration": registration, "callsign": callsign,
            "position_time": observed, "heading": number(fields[7], 0, 359.999),
            "speed_knots": None if speed is None else round(speed / 1.852, 1),
            "altitude_m": number(fields[4], -1500, 33_000), "vertical_speed_mps": number(fields[9], -150, 150),
            "source": OGN_SOURCE, "source_url": OGN_SOURCE_URL, "attribution": OGN_ATTRIBUTION,
        })
    return sorted(targets.values(), key=lambda feature: feature["properties"]["position_time"], reverse=True)


class OgnTraffic:
    def __init__(self, enabled, clock, fetch=fetch_ogn):
        self.enabled, self.clock, self.fetch = enabled, clock, fetch
        self.lock = asyncio.Lock()
        self.views = OrderedDict()
        self.generation = 0
        self.next_fetch = 0
        self.error = None

    def clear(self):
        self.generation += 1
        self.views.clear()
        self.error = None

    async def load(self, bounds, empty):
        west, south, east, north = bounds
        # Reuse a buffered region when the user pans or zooms slightly.
        region = (math.floor(west * 2) / 2, math.floor(south * 2) / 2,
                  math.ceil(east * 2) / 2, math.ceil(north * 2) / 2)
        async with self.lock:
            if not self.enabled():
                return empty
            now = self.clock()
            fetched, features = self.views.get(region, (None, []))
            if now >= self.next_fetch and (fetched is None or now - fetched >= OGN_REFRESH):
                self.next_fetch = now + 5
                generation = self.generation
                try:
                    payload = await asyncio.to_thread(self.fetch, region)
                    fetched = self.clock()
                    features = [feature for feature in parse_ogn(payload, fetched) if inside(feature, region)]
                except (OSError, ValueError) as error:
                    if not self.enabled() or generation != self.generation:
                        return empty
                    # A failed refresh must retain the last successful snapshot.
                    fetched, features = self.views.get(region, (None, []))
                    self.next_fetch = self.clock() + 30
                    if isinstance(error, HTTPError) and error.code in (429, 503):
                        self.next_fetch = flight_retry_at(error, self.clock(), self.next_fetch)
                    self.error = "Open Glider Network unavailable · retrying"
                else:
                    if not self.enabled() or generation != self.generation:
                        return empty
                    self.error = None
                    self.views[region] = (fetched, features)
                    self.views.move_to_end(region)
                    while len(self.views) > 8:
                        self.views.popitem(last=False)
            visible = [feature for feature in features if inside(feature, bounds)
                       and self.clock() - feature["properties"]["position_time"] <= OGN_MAX_AGE]
            status = ("stale" if visible else "error") if self.error else "waiting" if fetched is None else "fresh"
            return {**empty, "status": status, "features": visible[:MAX_TARGETS], "fetched_at": fetched,
                    "capped": len(visible) > MAX_TARGETS, "error": self.error,
                    "note": self.error or ("Waiting for regional OGN updates…" if fetched is None else None)}
