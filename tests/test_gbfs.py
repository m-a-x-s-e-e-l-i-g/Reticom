import asyncio
from datetime import datetime, timezone

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest

from retium import intel_packs
from retium.gbfs import CROW_VEHICLES, SharedMobility, available_vehicles, discovery_links


NOW = 1780000000
DISCOVERY = "https://gbfs.example/gbfs.json"
STATUS = "https://gbfs.example/vehicle_status.json"
TYPES = "https://gbfs.example/vehicle_types.json"
SITE = ("Example", "Brussels", (4.3, 50.8, 4.5, 50.95), DISCOVERY, "https://gbfs.example/")
BIKE = {"bike_id": "bike-private-id", "lat": 50.85, "lon": 4.35,
        "is_reserved": False, "is_disabled": False, "vehicle_type_id": "city-bike"}
SCOOTER = {**BIKE, "vehicle_id": "scooter-private-id", "vehicle_type_id": "kick", "lon": 4.36}
TYPES_DOCUMENT = {"data": {"vehicle_types": [
    {"vehicle_type_id": "city-bike", "form_factor": "bicycle", "propulsion_type": "electric_assist"},
    {"vehicle_type_id": "kick", "form_factor": "scooter_standing", "propulsion_type": "electric"},
]}}


def test_gbfs_discovery_scopes_requests_to_the_provider_origin():
    for data in (
        {"feeds": [{"name": "vehicle_status", "url": STATUS}]},
        {"en": {"feeds": [{"name": "free_bike_status", "url": STATUS}]}},
    ):
        assert list(discovery_links({"data": data}, DISCOVERY).values()) == [STATUS]
    with pytest.raises(ValueError):
        discovery_links({"data": {"feeds": [{"name": "vehicle_status", "url": "https://127.0.0.1/status"}]}}, DISCOVERY)


def test_gbfs_layer_is_off_by_default_and_keeps_only_current_available_vehicles(tmp_path, monkeypatch):
    now = NOW
    calls = []
    available = [BIKE, SCOOTER, SCOOTER, {**BIKE, "bike_id": "reserved", "is_reserved": True},
                 {**BIKE, "bike_id": "disabled", "is_disabled": True},
                 {**SCOOTER, "vehicle_id": "wrong-city", "lon": 4.9}]

    def fetch(url):
        calls.append(url)
        if url == DISCOVERY:
            return {"data": {"feeds": [{"name": "vehicle_status", "url": STATUS},
                                       {"name": "vehicle_types", "url": TYPES}]}}
        if url == TYPES:
            return TYPES_DOCUMENT
        return {"last_updated": datetime.fromtimestamp(NOW, timezone.utc).isoformat(),
                "ttl": 75, "data": {"vehicles": available}}

    feed = SharedMobility(systems=(SITE,), fetch=fetch, clock=lambda: now)
    monkeypatch.setattr(intel_packs, "SharedMobility", lambda: feed)
    app = FastAPI()
    app.include_router(intel_packs.intel_router(tmp_path))
    prefix = "/api/intel-packs"
    query = "?west=4.3&south=50.8&east=4.5&north=50.9&zoom=14"
    with TestClient(app) as client:
        for pack in ("shared-bikes", "shared-scooters"):
            assert client.get(f"{prefix}/{pack}{query}").json()["status"] == "disabled"
        assert not calls
        assert client.patch(f"{prefix}/settings", json={"enabled": ["shared-bikes", "shared-scooters"]}).is_success
        assert client.get(f"{prefix}/shared-bikes{query.replace('zoom=14', 'zoom=7')}").json()["status"] == "zoom_in"
        assert not calls
        bikes = client.get(f"{prefix}/shared-bikes{query}").json()["features"]
        scooters = client.get(f"{prefix}/shared-scooters{query}").json()["features"]
        assert [f["properties"]["title"] for f in bikes] == ["E-bike"]
        assert [f["properties"]["title"] for f in scooters] == ["E-scooter"]
        assert all(f["properties"]["availability"] == "available" for f in [*bikes, *scooters])
        assert "private-id" not in str([*bikes, *scooters])
        assert calls == [DISCOVERY, TYPES, STATUS]
        now += 76
        available.remove(BIKE)
        assert not client.get(f"{prefix}/shared-bikes{query}").json()["features"]
        assert calls == [DISCOVERY, TYPES, STATUS, STATUS]
        now += 301
        result = client.get(f"{prefix}/shared-scooters{query}").json()
        assert result["status"] == "error" and not result["features"]


def test_gbfs_v2_allows_public_dockless_bike_feed_without_type_list():
    row = {key: value for key, value in BIKE.items() if key != "vehicle_type_id"}
    _, _, points = available_vehicles({"last_updated": NOW, "data": {"bikes": [row]}}, None, SITE, NOW)
    assert points[0]["properties"]["title"] == "Bicycle"


def test_rotterdam_lime_bikes_use_crow_snapshot():
    bike = {"system_id": "lime", "vehicle_id": "lime:bike-private-id", "form_factor": "bicycle",
            "propulsion_type": "electric_assist", "lon": 4.48, "lat": 51.92,
            "is_disabled": False, "is_reserved": False}
    calls = []

    def fetch(url):
        calls.append(url)
        return {"last_updated": NOW, "data": {"vehicles": [
            bike, bike, {**bike, "vehicle_id": "reserved", "is_reserved": True},
            {**bike, "vehicle_id": "other-operator", "system_id": "check"},
            {**bike, "vehicle_id": "elsewhere", "lat": 52.2},
        ]}}

    async def load():
        mobility = SharedMobility(fetch=fetch, clock=lambda: NOW)
        bounds = (4.4, 51.88, 4.55, 51.97)
        assert (await mobility.load("shared-scooters", bounds, 14, {}))["status"] == "uncovered"
        result = await mobility.load("shared-bikes", bounds, 14, {})
        assert result["status"] == "fresh"
        assert len(result["features"]) == 1
        assert await mobility.load("shared-bikes", bounds, 14, {}) == result
        properties = result["features"][0]["properties"]
        assert (properties["title"], properties["source"]) == ("E-bike", "Lime")
        assert "CROW" in properties["attribution"]
        assert "bike-private-id" not in str(result)
        assert calls == [CROW_VEHICLES]

    asyncio.run(load())
