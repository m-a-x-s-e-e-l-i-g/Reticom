from datetime import datetime, timezone
from urllib.error import HTTPError

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest

from retium.intel_packs import IntelPackStore, intel_router
from retium.ogn import parse_ogn
from retium.traffic import LiveTraffic


NOW = datetime(2026, 1, 1, 0, 0, 15, tzinfo=timezone.utc).timestamp()
GLIDER = "51.601,4.801,47,PH-TEST,820,23:59:59,16,90,111.12,1.2,1,receiver,012345,beef0001"
DRONE = "51.620,4.820,_aa,2f3e0000,75,00:00:09,6,180,18.52,-0.4,13,receiver,0,2f3e0000"


def markers(*rows):
    return ("<markers>" + "".join(f'<m a="{row}"/>' for row in rows) + "</markers>").encode()


def test_ogn_parser_scales_units_obeys_anonymity_and_deduplicates():
    older = GLIDER.replace("23:59:59,16", "23:59:55,20")
    stale = DRONE.replace("00:00:09,6", "23:55:09,306")
    other = GLIDER.replace(",1,receiver,", ",8,receiver,")
    invalid = DRONE.replace("51.620", "nan")
    features = parse_ogn(markers(GLIDER, older, DRONE, stale, other, invalid, "bad"), NOW)
    drone, glider = (feature["properties"] for feature in features)
    assert glider["traffic_type"] == "glider" and glider["position_time"] == NOW - 16
    assert glider["altitude_m"] == 820 and glider["speed_knots"] == 60 and glider["registration"] == "PH-TEST"
    assert drone["traffic_type"] == "drone" and drone["speed_knots"] == 10
    assert drone["title"] == "Drone / UAV" and not drone["registration"] and not drone["callsign"]
    assert "012345" not in str(features)
    with pytest.raises(ValueError):
        parse_ogn(b'<!DOCTYPE markers [<!ENTITY x "bad">]><markers>&x;</markers>', NOW)


def test_ogn_layer_is_opt_in_regional_and_honors_cooldown(tmp_path):
    now = NOW
    calls = []
    store = IntelPackStore(tmp_path)
    traffic = LiveTraffic(store, clock=lambda: now)

    def fetch(bounds):
        calls.append(bounds)
        if len(calls) == 2:
            raise HTTPError("https://live.glidernet.org/", 429, "cooldown", {"Retry-After": "120"}, None)
        return markers(GLIDER, DRONE)

    traffic.ogn.fetch = fetch
    app = FastAPI()
    app.include_router(intel_router(tmp_path, store=store, traffic=traffic))
    with TestClient(app) as client:
        url = "/api/intel-packs/live/ogn?west=4.75&south=51.5&east=4.81&north=51.8&zoom=9&client=test"
        assert client.get(url).json()["status"] == "disabled" and not calls
        settings = client.patch("/api/intel-packs/settings", json={
            "enabled": ["ogn"], "traffic_filters": {"ogn": {"type": "drone"}},
        })
        assert settings.status_code == 200
        assert store.traffic_filters["ogn"]["type"] == "drone"
        assert client.get(url.replace("zoom=9", "zoom=2")).json()["status"] == "zoom_in" and not calls
        data = client.get(url).json()
        assert data["status"] == "fresh" and [f["id"] for f in data["features"]] == ["ogn-beef0001"]
        moved = client.get(url.replace("east=4.81", "east=4.83")).json()
        assert len(moved["features"]) == 2 and len(calls) == 1
        now += 16
        assert client.get(url).json()["status"] == "stale" and len(calls) == 2
        now += 115
        assert client.get(url).json()["features"] == [] and len(calls) == 2
        assert not traffic.history.points("ogn", "ogn-beef0001")
        client.patch("/api/intel-packs/settings", json={"enabled": []})
        assert not traffic.ogn.views
