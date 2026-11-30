import json

import pytest

from retium.offline_maps import OfflineMapError, OfflineMapStore, tile_coordinates


def test_tile_coordinates_limits_large_downloads():
    with pytest.raises(OfflineMapError, match="Zoom in"):
        tile_coordinates({"west": -10, "south": 40, "east": 10, "north": 55}, 14)


def test_upgrade_saves_every_child_and_reuses_existing_tiles(tmp_path):
    calls = []

    def fetch(url):
        calls.append(url)
        if url.endswith("/planet"):
            return json.dumps({"tiles": ["https://tiles.openfreemap.org/test/{z}/{x}/{y}.pbf"]}).encode(), "application/json"
        return url.encode(), "application/x-protobuf"

    store = OfflineMapStore(tmp_path / "maps", fetch=fetch)
    bounds = {"west": 14.495, "south": 35.88, "east": 14.535, "north": 35.91}
    pack = store.create(bounds, 12)
    store.download(pack["id"])
    calls.clear()
    store.queue_full_detail(pack["id"])
    result = store.download(pack["id"])
    old_tiles = set(tile_coordinates(bounds, 12))
    tiles = set(tile_coordinates(bounds, 14))
    assert len([tile for tile in tiles if tile[0] == 14]) == 9
    expected = {f"https://tiles.openfreemap.org/test/{z}/{x}/{y}.pbf" for z, x, y in tiles - old_tiles}
    assert set(calls) == expected
    assert result["status"] == "ready"
    assert result["downloaded_tiles"] == result["tile_count"] == len(tiles)
    reopened = OfflineMapStore(store.root, fetch=lambda url: pytest.fail(f"Offline request: {url}"))
    for z, x, y in tiles:
        payload, cached = reopened.tile(z, x, y)
        assert cached and payload.endswith(f"/{z}/{x}/{y}.pbf".encode())
    assert reopened.font("Noto Sans Regular", "0-255")[1]


def test_oversize_upgrade_preserves_the_original_pack(tmp_path):
    store = OfflineMapStore(tmp_path)
    pack = store.create({"west": -10, "south": 40, "east": 10, "north": 55}, 0)
    store = OfflineMapStore(tmp_path)
    interrupted, = store.list()
    assert interrupted["status"] == "error"
    with pytest.raises(OfflineMapError, match="smaller view"):
        store.queue_full_detail(pack["id"])
    assert store.list() == [interrupted]


def test_delete_after_interruption(tmp_path):
    store = OfflineMapStore(tmp_path / "maps", fetch=lambda _: (b"{}", "application/json"))
    pack = store.create({"west": 4.7, "south": 51.5, "east": 4.8, "north": 51.6}, 1, "Breda")

    with pytest.raises(OfflineMapError, match="finish"):
        store.delete(pack["id"])
    store = OfflineMapStore(store.root)
    deleted = store.delete(pack["id"])

    assert deleted["name"] == "Breda"
    assert store.list() == []


def test_rejects_invalid_tile_and_pack_paths(tmp_path):
    store = OfflineMapStore(tmp_path / "maps", fetch=lambda _: (b"tile", "application/x-protobuf"))

    with pytest.raises(FileNotFoundError):
        store.tile(2, -1, 0)
    with pytest.raises(FileNotFoundError):
        store.delete("..")
