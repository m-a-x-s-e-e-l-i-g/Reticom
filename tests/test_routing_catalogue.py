import hashlib
import json
import zipfile

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest

from retium.offline_routing import OfflineRouting, RoutingError, offline_routing_router
from retium.routing_catalogue import allowed_url, validate_catalogue
from test_offline_routing import Engine, pack


@pytest.mark.parametrize("url", [
    "http://github.com/m-a-x-s-e-e-l-i-g/Reticom/releases/download/x/a.retiroute",
    "https://127.0.0.1/data", "file:///etc/passwd", "https://github.com.evil.test/x",
    "https://github.com/another/repo/releases/download/x/a", "https://user@github.com/m-a-x-s-e-e-l-i-g/Reticom/releases/download/x/a",
    "https://github.com/m-a-x-s-e-e-l-i-g/Reticom/releases/download/%2e%2e/a", "https://github.com:1234/m-a-x-s-e-e-l-i-g/Reticom/releases/download/x/a",
])
def test_rejects_untrusted_urls(url):
    with pytest.raises((RoutingError, ValueError)): allowed_url(url)


def test_release_catalogue_validation(tmp_path):
    archive = pack(tmp_path)
    raw = archive.read_bytes()
    with zipfile.ZipFile(archive) as z:
        manifest = json.loads(z.read("manifest.json"))
    entry = {k: manifest[k] for k in ("id", "name", "bounds", "profiles", "created_at", "source")}
    entry.update(country="Netherlands", bytes=len(raw), expanded_bytes=4096, data_date="2026-09-06",
                 sha256=hashlib.sha256(raw).hexdigest(),
                 url="https://github.com/m-a-x-s-e-e-l-i-g/Reticom/releases/download/routing-data-test/test.retiroute")
    data = {"format": "reticom-routing-catalogue-v1", "valhalla_version": "3.8.3", "published": True, "regions": [entry]}
    assert validate_catalogue(data) == data
    data["regions"].append(dict(entry))
    with pytest.raises(RoutingError):
        validate_catalogue(data)
    data["regions"] = [{**entry, "profiles": ["driving"]}]
    with pytest.raises(RoutingError):
        validate_catalogue(data)


def test_update_quota_counts_replacement_once(tmp_path, monkeypatch):
    store = OfflineRouting(tmp_path / "device", Engine())
    store.install(pack(tmp_path))
    monkeypatch.setattr("retium.offline_routing.MAX_STORAGE", store.listing()["bytes"] + 1)
    store.install(pack(tmp_path))
    assert len(store.listing()["packs"]) == 1


def test_region_download_routes_removed(tmp_path):
    app = FastAPI()
    app.include_router(offline_routing_router(tmp_path))
    with TestClient(app) as client:
        assert client.get("/api/offline-routing").status_code == 200
        for action in ("refresh", "cancel", "test/download"):
            assert client.post("/api/offline-routing/catalogue/" + action, json={}).status_code == 404
