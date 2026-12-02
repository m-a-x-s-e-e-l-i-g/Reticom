import gzip
import io
import json
import zipfile

from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image

from retium.map_files import MapFileLibrary, map_file_router


KML = """<kml xmlns="http://www.opengis.net/kml/2.2"><Document>
<Placemark><name>Test point</name><Point><coordinates>14.5,35.9,6</coordinates></Point></Placemark>
<Placemark><MultiGeometry>
<LineString><coordinates>14.5,35.9 14.6,35.9</coordinates></LineString>
<Polygon><outerBoundaryIs><LinearRing><coordinates>14.5,35.9 14.6,35.9 14.6,36</coordinates></LinearRing></outerBoundaryIs></Polygon>
</MultiGeometry></Placemark></Document></kml>"""


def test_library_paginates_and_deduplicates_across_imports(tmp_path):
    library = MapFileLibrary(tmp_path)
    for index in range(63):
        library.add("fixture.kml", KML.replace("Test point", f"Point {index}").encode())
    item = library.add("example.kml", KML.encode())
    assert library.add("copy.kml", KML.encode()) == item
    page = MapFileLibrary(tmp_path).list()
    remaining = library.list(page["next"])
    assert len(page["files"]) == 50 and len(remaining["files"]) == 14
    assert not remaining["next"]
    content = json.loads(gzip.decompress(library.read(item["id"])["content"]))
    assert [feature["geometry"]["type"] for feature in content["features"]] == ["Point", "LineString", "Polygon"]
    assert content["features"][0]["geometry"]["coordinates"] == [14.5, 35.9]
    assert content["features"][2]["geometry"]["coordinates"][0][-1] == [14.5, 35.9]


def test_host_can_share_embedded_kmz_images_and_member_cannot_mutate(tmp_path, monkeypatch):
    image = io.BytesIO()
    Image.new("RGB", (4, 4), "red").save(image, "PNG")
    overlay = """<GroundOverlay><Icon><href>tiles/image.png</href></Icon>
    <LatLonBox><north>36</north><south>35</south><east>15</east><west>14</west></LatLonBox></GroundOverlay>
    <NetworkLink><Link><href>https://example.test/dynamic.kml</href></Link></NetworkLink>"""
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, "w") as bundle:
        bundle.writestr("doc.kml", KML.replace("</Document>", overlay + "</Document>"))
        bundle.writestr("tiles/image.png", image.getvalue())

    library = MapFileLibrary(tmp_path)
    host = FastAPI()
    host.include_router(map_file_router(library, lambda request: None, lambda request: True, lambda request: True))
    member = FastAPI()
    member.include_router(map_file_router(MapFileLibrary(tmp_path / "member"), lambda request: ("member", "host"),
                                          lambda request: True, lambda request: False))
    monkeypatch.setattr("retium.continuity.rpc", lambda identity, destination, path, data, **kw: (library.reply(data), 0))
    with TestClient(host) as manager, TestClient(member) as client:
        response = manager.post("/api/map-files?name=overlay.kmz", content=archive.getvalue())
        assert response.status_code == 200, response.text
        item = response.json()
        assert item["overlays"] == 1 and item["skipped"] == 1
        listing = client.get("/api/map-files").json()
        assert listing["files"] == [item] and not listing["can_manage"]
        endpoint = f'/api/map-files/{item["id"]}'
        content = client.get(endpoint).json()
        corners = content["overlays"][0]
        assert corners["coordinates"] == [[14, 36], [15, 36], [15, 35], [14, 35]]
        asset = client.get(f'{endpoint}/image/{corners["asset"]}')
        assert asset.headers["content-type"] == "image/png"
        assert asset.content == image.getvalue()
        assert client.delete(endpoint).status_code == 403
        assert client.post("/api/map-files?name=extra.kml", content=KML.encode()).status_code == 403
        assert manager.delete(endpoint).status_code == 204
        assert client.get(endpoint).status_code == 404


def test_map_import_rejects_doctype_and_invalid_coordinates(tmp_path):
    app = FastAPI()
    app.include_router(map_file_router(MapFileLibrary(tmp_path), lambda request: None,
                                      lambda request: True, lambda request: True))
    with TestClient(app) as client:
        endpoint = "/api/map-files?name=test.kml"
        bad = '<!DOCTYPE kml [<!ENTITY x "x">]>' + KML
        assert client.post(endpoint, content=bad.encode("utf-16")).status_code == 422
        assert client.post(endpoint, content=KML.replace("14.5", "nan").encode()).status_code == 422
        assert client.get("/api/map-files").json()["files"] == []
