from contextlib import closing

from fastapi import FastAPI
from fastapi.testclient import TestClient

from retium import intel_packs
from retium.taxis import AvailableTaxis, TAXI_URL


def test_taxi_layer_requests_covered_views_and_expires_unavailable_snapshots(tmp_path, monkeypatch):
    now = 1780000000
    calls = []

    def fetch(url, user_agent):
        calls.append(url)
        if len(calls) > 1:
            raise OSError("Feed unavailable")
        def feature(source, point, **props):
            return {"type": "Feature", "geometry": {"type": "Point", "coordinates": point},
                    "properties": {"source": source, **props}}

        taxi = {"motion_id": "uHNVldgGSyQS_Oy1894U", "taxi_type": "W", "passenger_capacity": 5}
        return {"type": "FeatureCollection", "sources": [
            {"id": "sg", "bounds": [103.58, 1.15, 104.12, 1.51], "status": "fresh",
             "observed_at": now, "expires_at": now + 120, "name": "Singapore LTA", "attribution": "Singapore LTA",
             "license_url": "https://developers.data.gov.sg/open-data-licence"},
            {"id": "fixture", "bounds": [4, 51, 5, 53], "status": "fresh", "observed_at": now,
             "expires_at": now + 240, "name": "Test operator"},
        ], "features": [
            feature("sg", point) for point in ([103.85, 1.30], [103.85, 1.30], [103.92, 1.32], [4.5, 52.1], [True, 1.3], [103.86])
        ] + [
            feature("fixture", [4.5, 52.1], **taxi, observed_at=now - 10, expires_at=now + 180),
            feature("fixture", [4.6, 52.1], **taxi, observed_at=now - 20, expires_at=now + 170),
            feature("fixture", [4.7, 52.1], observed_at=now - 180, expires_at=now),
            feature("unknown", [4.6, 51.9]),
        ]}

    monkeypatch.setattr(intel_packs, "AvailableTaxis", lambda: AvailableTaxis(fetch=fetch, clock=lambda: now))
    app = FastAPI()
    router = intel_packs.intel_router(tmp_path)
    app.include_router(router)
    prefix = "/api/intel-packs"
    query = {"west": 103.82, "south": 1.28, "east": 103.89, "north": 1.36, "zoom": 13}
    with closing(router.traffic.history), TestClient(app) as client:
        def result(**change):
            return client.get(f"{prefix}/available-taxis", params={**query, **change}).json()

        assert result()["status"] == "disabled"
        assert client.patch(f"{prefix}/settings", json={"enabled": ["available-taxis"]}).is_success
        assert result(zoom=6)["status"] == "zoom_in"
        assert calls == []

        snapshot = result()
        assert snapshot["status"] == "fresh"
        assert snapshot["expires_at"] == now + 120
        assert [f["geometry"]["coordinates"] for f in snapshot["features"]] == [[103.85, 1.30]]
        assert snapshot["features"][0]["properties"]["kind"] == "taxi"
        assert snapshot["features"][0]["properties"]["source"] == "Singapore LTA"
        assert len(result(east=104.05)["features"]) == 2
        assert result(west=0, south=51, east=1, north=53)["status"] == "uncovered"
        fixture = result(west=4, south=51, east=5, north=53)
        assert fixture["expires_at"] == now + 180
        cab, = fixture["features"]
        assert cab["geometry"]["coordinates"] == [4.5, 52.1]
        details = cab["properties"]
        assert details["source"] == "Test operator"
        assert details["identity"] == "fixture:uHNVldgGSyQS_Oy1894U"
        assert details["taxi_type"] == "W"
        assert details["passenger_capacity"] == 5
        assert details["observed_at"] == now - 10
        assert "identity" not in snapshot["features"][0]["properties"]
        assert calls == [TAXI_URL]

        now += 61
        assert result()["status"] == "stale"
        assert len(result()["features"]) == 1
        assert calls == [TAXI_URL, TAXI_URL]
        now += 60
        expired = result()
        assert expired["status"] == "error"
        assert expired["features"] == []
        assert result(west=4, south=51, east=5, north=53)["status"] == "stale"
