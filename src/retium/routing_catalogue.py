"""Validate release manifests produced by the offline routing pack builder."""
from datetime import datetime
import re
from urllib.parse import unquote, urlparse

from .offline_routing import GRAPH_VERSION, MAX_EXPANDED, MAX_UPLOAD, RoutingError, PACK_ID, point

ASSET_PREFIX = "/m-a-x-s-e-e-l-i-g/Reticom/releases/download/"


def allowed_url(url):
    parsed = urlparse(url)
    if parsed.scheme != "https" or parsed.username or parsed.password or parsed.port not in (None, 443) or parsed.fragment:
        raise RoutingError("Untrusted routing download URL")
    if parsed.hostname == "github.com" and unquote(parsed.path).startswith(ASSET_PREFIX):
        parts = unquote(parsed.path[len(ASSET_PREFIX):]).split("/")
        if len(parts) == 2 and all(re.fullmatch(r"[a-zA-Z0-9._-]+", p) and p not in (".", "..") for p in parts):
            return url
    raise RoutingError("Routing downloads must come from Reticom's published data releases")


def validate_catalogue(data):
    if not isinstance(data, dict) or data.get("format") != "reticom-routing-catalogue-v1" or data.get("valhalla_version") != GRAPH_VERSION:
        raise RoutingError("Catalogue requires a different routing engine; update Reticom")
    regions = data.get("regions")
    if type(data.get("published", False)) is not bool:
        raise RoutingError("Invalid catalogue publication state")
    if "generated_at" in data:
        try:
            if not datetime.fromisoformat(data["generated_at"]).tzinfo:
                raise ValueError("Missing timezone")
        except (ValueError, TypeError):
            raise RoutingError("Invalid catalogue date") from None
    if not isinstance(regions, list) or len(regions) > 2000:
        raise RoutingError("Invalid routing catalogue")
    ids = set()
    for entry in regions:
        if not isinstance(entry, dict) or not isinstance(entry.get("id"), str) or not PACK_ID.fullmatch(entry["id"]) or entry["id"] in ids:
            raise RoutingError("Invalid or duplicate catalogue region")
        ids.add(entry["id"])
        for key in ("name", "country", "created_at", "data_date", "source"):
            if not isinstance(entry.get(key), str) or not 1 <= len(entry[key]) <= 300:
                raise RoutingError("Invalid region metadata")
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", entry["data_date"]):
            raise RoutingError("Invalid region data date")
        for key, maximum in (("bytes", MAX_UPLOAD), ("expanded_bytes", MAX_EXPANDED)):
            if type(entry.get(key)) is not int or not 0 < entry[key] <= maximum:
                raise RoutingError("Region exceeds this device's routing pack limits")
        if not isinstance(entry.get("sha256"), str) or not re.fullmatch(r"[a-f0-9]{64}", entry["sha256"]):
            raise RoutingError("Region is missing its checksum")
        bounds = entry.get("bounds")
        if not isinstance(bounds, list) or len(bounds) != 4:
            raise RoutingError("Region is missing coverage")
        point(bounds[:2]); point(bounds[2:])
        if bounds[0] >= bounds[2] or bounds[1] >= bounds[3] or entry.get("profiles") != ["walking", "driving"]:
            raise RoutingError("Invalid region coverage or routing profiles")
        if not isinstance(entry.get("url"), str):
            raise RoutingError("Region has no download")
        allowed_url(entry["url"])
    return data
