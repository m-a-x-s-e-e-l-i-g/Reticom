import test from "node:test";
import assert from "node:assert/strict";

test("intel credit strip stays hidden without hiding base-map attribution or source links", () => {
  const css = readFileSync(new URL("../src/retium/static/intel-packs.css", import.meta.url), "utf8");
  assert.match(css, /\.intel-map-credit\s*\{\s*display:\s*none\s*!important;\s*\}/);
  assert.doesNotMatch(css, /\.(?:overview-map-credit|field-map-credit|maplibregl-ctrl-attrib)\s*\{[^}]*display:\s*none/);
  const html = intelFeatureHtml({properties: {title: "Public feature"}}, {id: "military", source_url: "https://www.openstreetmap.org/copyright", attribution: "© OpenStreetMap contributors"}, {});
  assert.match(html, /https:\/\/www.openstreetmap.org\/copyright/);
  assert.match(html, /© OpenStreetMap contributors/);
});
import {readFileSync} from "node:fs";
import {DAYLIGHT_HIKING_NAME} from "../src/retium/static/outdoor-map.js";
import {intelNoteText} from "../src/retium/static/intel-packs.js";
import {intelLayerWarning} from "../src/retium/static/intel-packs.js";

test("shared mobility layers load regional availability and label the markers parked", () => {
  const bounds = {west: 4.34, south: 50.84, east: 4.38, north: 50.88};
  for (const id of ["shared-bikes", "shared-scooters"]) {
    const layer = {id, enabled: true, source: "GBFS"};
    assert.match(intelPackUrls(id, bounds, 13)[0], new RegExp(`/intel-packs/${id}\\?`));
    const html = intelFeatureHtml({properties: {title: "E-bike", source: "Example"}}, layer);
    assert.match(html, /Parked · available to rent/);
    assert.doesNotMatch(html, /Estimated|Follow|track/i);
    assert.equal(intelLayerWarning(layer, {status: "uncovered", note: "No supported GBFS feed in this area."}), "No supported GBFS feed in this area.");
  }
});

test("layer picker suppresses routine refresh information but retains actionable failures", () => {
  for (const id of ["flights", "vessels", "military", "gdacs", "elevation", "ahn", "bathymetry", "nightlights", "firms"]) {
    const pack = {id, enabled: true};
    assert.equal(intelLayerWarning(pack), "");
    for (const status of ["loading", "waiting", "ready", "cached", "zoom_in"]) {
      for (const count of [0, 20]) assert.equal(intelLayerWarning(pack, {status, features: Array(count), note: "Routine update"}), "");
    }
    assert.equal(intelLayerWarning(pack, {status: "error", error: "API limit reached"}), "Source unavailable");
    assert.equal(intelLayerWarning(pack, {status: "stale", fetched_at: Date.now() / 1000 - 720}), "Last update 12 min ago");
    assert.match(intelLayerWarning(pack, {status: "stale"}), /saved data/);
    assert.match(intelLayerWarning({...pack, configured: false}), /Source access/);
    assert.equal(intelLayerWarning({...pack, enabled: false}, {status: "error"}), "");
  }
  const deferred = mergeIntelResults([{...empty, status: "cached"}, {...empty, status: "deferred", note: "Queued"}]);
  assert.equal(deferred.status, "deferred");
  assert.equal(deferred.coverage_complete, false);
  assert.equal(intelLayerWarning(pack("military"), deferred), "");
});

test("contour interval appears once while distinct warnings remain visible", () => {
  const contour = {id: "elevation", enabled: true};
  for (const note of ["50 m contour interval · labels in metres", "100 m contour interval · labels in metres"]) {
    assert.equal(intelStatusText(contour, {status: "ready", note}), note);
    assert.equal(intelNoteText(contour, {status: "ready", note}), "");
    assert.equal(intelNoteText(contour, {status: "stale", note, error: "Provider offline"}), "Provider offline");
  }
  assert.equal(intelNoteText(contour, {status: "zoom_in", note: "Zoom in to see contour lines"}), "");
  assert.equal(intelNoteText({...contour, enabled: false}, {note: "Old status"}), "");
  assert.equal(intelNoteText({id: "military", enabled: true}, {status: "cached", note: "Partial coverage"}), "Partial coverage");
});
import {createIntelPacks, installIntelLayers, removeIntelLayers, intelViewportBoxes, intelPackUrls, mergeIntelResults, intelStatusText, intelFeatureHtml, replaceTrafficDetails} from "../src/retium/static/intel-packs.js";

const empty = {type: "FeatureCollection", features: []};
const feature = (id, title = id) => ({type: "Feature", id, properties: {title}, geometry: {type: "Point", coordinates: [4, 51]}});
const response = body => ({ok: true, json: async () => body});
const tick = () => new Promise(resolve => setTimeout(resolve, 20));
const pack = (id, enabled = true) => ({id, enabled, configured: true, min_zoom: 5, title: id, description: `${id} description`, source: "Public source", source_url: "https://example.org/info"});
const catalogue = (packs, credentials = {}) => ({packs, settings: {enabled: packs.filter(pack => pack.enabled).map(pack => pack.id)}, credentials});
const contourUrl = "reticom-contours-contour://{z}/{x}/{y}?multiplier=1";
const prepareContours = async () => contourUrl;

test("partial saved OSM coverage is never labelled as an empty surveyed view", () => {
  const partial = {...empty, status: "stale", coverage_complete: false};
  assert.match(intelStatusText(pack("military"), partial), /incomplete coverage/);
  assert.doesNotMatch(intelStatusText(pack("military"), partial), /No public features in this view/);
  assert.equal(mergeIntelResults([{...empty, status: "cached", coverage_complete: true}, partial]).coverage_complete, false);
});

class FakeMap {
  constructor() {
    this.sources = new Map(); this.layers = new Map([["base-labels", {id: "base-labels", type: "symbol"}], ["verified-points", {id: "verified-points", source: "verified-events", type: "circle"}]]);
    this.events = new Map(); this.added = []; this.bounds = {west: 3.9, south: 50.9, east: 4.1, north: 51.1}; this.zoom = 12;
  }
  isStyleLoaded() { return true; }
  getStyle() { return {layers: [...this.layers.values()]}; }
  getSource(id) { return this.sources.get(id); }
  addSource(id, source) { this.sources.set(id, {...source, setData(value) { this.data = value; }}); }
  removeSource(id) { this.sources.delete(id); }
  getLayer(id) { return this.layers.get(id); }
  addLayer(layer, before) {
    const ordered = [...this.layers];
    const index = ordered.findIndex(([id]) => id === before);
    ordered.splice(index < 0 ? ordered.length : index, 0, [layer.id, layer]);
    this.layers = new Map(ordered);
    this.added.push({layer, before});
  }
  removeLayer(id) { this.layers.delete(id); }
  on(event, fn) { if (!this.events.has(event)) this.events.set(event, new Set()); this.events.get(event).add(fn); }
  off(event, fn) { this.events.get(event)?.delete(fn); }
  emit(event, value = {}) { for (const fn of this.events.get(event) || []) fn(value); }
  getZoom() { return this.zoom; }
  getBounds() { return this.bounds; }
  queryRenderedFeatures() { return this.rendered || []; }
  fitBounds() { assert.fail("Public intel must not reframe the map"); }
  jumpTo() { assert.fail("Public intel must not move the map"); }
}

test("driving temporarily enables road closures and obstructions without saving map preferences", async () => {
  for (const previouslyEnabled of [false, true]) {
    const map = new FakeMap(), requests = [], now = Date.now() / 1000;
    const reports = [["closures", "closed"], ["vehicle_obstruction", "incident"], ["accidents", "closed"], ["roadworks", "restricted"]]
      .map(([road_type, road_impact]) => ({...feature(road_type), properties: {road_type, road_impact, starts_at: now - 5, expires_at: now + 60}}));
    const road_filters = {types: ["roadworks"], impacts: ["restricted"]};
    const model = catalogue([pack("roads", previouslyEnabled)]);
    model.settings.road_filters = road_filters;
    const controller = createIntelPacks({fetchImpl: async (url, options) => {
      assert.notEqual(options?.method, "PATCH");
      requests.push(url);
      return response(url === "/api/intel-packs" ? model : {...empty, status: "fresh", features: reports});
    }});
    const visible = () => map.getSource("public-intel-roads")?.data.features.map(item => item.id);
    try {
      await controller.ready; controller.attachMap(map); await tick();
      assert.deepEqual(visible(), previouslyEnabled ? ["roadworks"] : undefined);
      controller.setDrivingRoads(true); await tick();
      assert.match(requests.at(-1), /&driving=true$/);
      assert.deepEqual(visible(), ["closures", "vehicle_obstruction", "accidents", "roadworks"]);
      controller.setDrivingRoads(false); await tick();
      assert.deepEqual(visible(), previouslyEnabled ? ["roadworks"] : undefined);
      assert.deepEqual(controller.getState().settings.road_filters, road_filters);
    } finally { controller.destroy(); }
  }
});

test("public transport installs and refreshes reported and estimated vehicle markers", () => {
  const map = new FakeMap();
  const transit = pack("transit");
  const bus = feature("bus", "<Route 64>");
  bus.properties = {...bus.properties, estimated: true, kind: "bus", mode_label: "Bus", source: "Transitous"};
  const data = {...empty, features: [bus]};
  installIntelLayers(map, transit, data);
  const {source} = map.added[0].layer;
  assert.equal(map.getSource(source).data, data);
  assert.deepEqual(map.added.map(({layer}) => layer.type), ["symbol"]);
  assert.deepEqual(map.getLayer(`${source}-icons`).layout["icon-image"].slice(0, 3), ["concat", "public-transit-", ["get", "kind"]]);
  assert.match(intelFeatureHtml(bus, transit, {}), /Estimated from realtime trip updates/);
  assert.match(intelFeatureHtml(bus, transit, {}), /&lt;Route 64&gt;/);
  installIntelLayers(map, transit, empty);
  assert.equal(map.getSource(source).data, empty);
  removeIntelLayers(map, "transit");
  assert.equal(map.getSource(source), undefined);
});

test("the taxi drawer follows a known cab and routes to its latest reported position", async () => {
  const map = new FakeMap(), controls = new Map(), moves = [], destinations = [];
  const element = () => ({ownerDocument: {}, dataset: {}, setAttribute() {}, remove() {}, contains() { return false; },
    addEventListener(event, fn) { this[event] = fn; },
    querySelector(selector) {
      if (!controls.has(selector)) controls.set(selector, element());
      return controls.get(selector);
    }});
  map.getContainer = () => ({ownerDocument: {createElement: element}, append() {}});
  let center = {lng: 4, lat: 51};
  map.getCenter = () => center;
  map.project = location => {
    const [x, y] = Array.isArray(location) ? location : [location.lng, location.lat];
    return {x, y, dist: other => Math.hypot(x - other.x, y - other.y) * 100000};
  };
  map.jumpTo = ({center: next}) => { center = {lng: next[0], lat: next[1]}; moves.push(next); };
  const now = Math.floor(Date.now() / 1000);
  const anonymous = {...feature("taxi-position"), properties: {kind: "taxi",
    source: "Singapore LTA", observed_at: now, expires_at: now + 120}};
  const cab = {...feature("motion-token"), properties: {...anonymous.properties,
    source: "Joie", taxi_type: "W", passenger_capacity: 5, identity: "hk-joie:motion-token",
    vehicle_timestamp: true, observed_at: now - 12}};
  const expired = {...feature("old-taxi"), properties: {...anonymous.properties, expires_at: now - 1}};
  let features = [anonymous, cab, expired];
  const controller = createIntelPacks({navigateToTaxi: feature => destinations.push(feature.geometry.coordinates),
    fetchImpl: async url => response(url === "/api/intel-packs"
      ? catalogue([pack("transit", false), pack("available-taxis")])
      : {...empty, status: features.length ? "fresh" : "uncovered", features})});
  try {
    await controller.ready;
    controller.attachMap(map);
    await tick();
    const source = map.getSource("public-intel-available-taxis");
    const layer = map.getLayer("public-intel-available-taxis-icons");
    assert.deepEqual(source.data.features, [anonymous, cab]);
    assert.deepEqual(layer.layout["icon-image"].slice(0, 3), ["concat", "public-transit-", ["get", "kind"]]);
    const body = controls.get(".intel-traffic-drawer-body");
    const follow = controls.get("[data-traffic-follow]"), navigate = controls.get("[data-traffic-navigate]");
    const click = feature => { map.rendered = [{...feature, layer}]; map.emit("click", {point: {}}); };
    click(anonymous);
    assert.match(body.innerHTML, /Feed updated.+anonymous positions/s);
    assert.equal(follow.hidden, true);
    assert.equal(moves.length, 0);
    navigate.click();
    assert.deepEqual(destinations, [[4, 51]]);

    click(cab);
    assert.match(body.innerHTML, /Wheelchair-accessible taxi · 5 passenger seats/);
    assert.match(body.innerHTML, /Position reported \d+ s ago/);
    assert.equal(follow.hidden, false);
    assert.equal(follow.textContent, "Pause follow");
    const newPoint = [4.02, 51.01];
    features = [{...cab, properties: {...cab.properties, observed_at: now},
      geometry: {type: "Point", coordinates: newPoint}}];
    await controller.refresh();
    await tick();
    assert.deepEqual(moves.at(-1), newPoint);
    navigate.click();
    assert.deepEqual(destinations.at(-1), newPoint);
    assert.equal(follow.textContent, "Resume follow");
    follow.click();

    // A replacement token at the exact same point must never take over follow.
    features = [{...features[0], id: "new-token", properties: {...cab.properties, identity: "hk-joie:new-token"}}];
    const previousMoves = moves.length;
    await controller.refresh();
    await tick();
    assert.equal(moves.length, previousMoves);
    assert.match(body.innerHTML, /Availability report ended/);
    assert.equal(navigate.disabled, true);
    navigate.click();
    assert.equal(destinations.length, 2);

    features = [];
    await controller.refresh();
    await tick();
    assert.deepEqual(source.data.features, []);
  } finally { controller.destroy(); }
});

test("parked vehicle icons stay visible through collisions and their popup uses the reported point", async () => {
  const map = new FakeMap();
  const point = feature("parked-bike");
  point.properties = {...point.properties, kind: "bicycle", observed_at: Date.now() / 1000};
  const bikes = pack("shared-bikes"), scooters = pack("shared-scooters");
  const controller = createIntelPacks({fetchImpl: async url => response(url === "/api/intel-packs"
    ? catalogue([bikes, scooters])
    : {...empty, status: "fresh", features: url.includes("shared-bikes") ? [point] : []})});
  let anchor;
  class Popup {
    setLngLat(value) { anchor = value; return this; }
    setHTML() { return this; }
    addTo() { return this; }
    remove() {}
  }
  try {
    await controller.ready;
    controller.attachMap(map, {Popup});
    await tick();
    for (const id of ["shared-bikes", "shared-scooters"]) {
      const {layout} = map.getLayer(`public-intel-${id}-icons`);
      assert.equal(layout["icon-allow-overlap"], true);
      assert.equal(layout["icon-ignore-placement"], true);
    }
    map.rendered = [{...point, layer: map.getLayer("public-intel-shared-bikes-icons")}];
    map.emit("click", {point: {x: 4, y: 4}, lngLat: {lng: 4.0001, lat: 51.0001}});
    assert.deepEqual(anchor, point.geometry.coordinates);
  } finally { controller.destroy(); }
});

test("clicking a bus draws its trip and follows new reported fixes until the map is dragged", async () => {
  const map = new FakeMap(), moves = [], views = [];
  map.bounds = {west: 3.9999, south: 50.9999, east: 4.0001, north: 51.0001};
  let bus = feature("bus", "Route 64");
  const now = Date.now()/1000 - 5;
  bus.properties = {...bus.properties, trip_ref: "20261125_12:00_us-ma-mbta_trip_1", observed_at: now,
    position_time: now, traffic_pack: "transit", kind: "bus", identity: "bus"};
  map.getCenter = () => ({lng: 4, lat: 51});
  map.project = () => ({dist: () => 10});
  map.jumpTo = ({center}, options) => { assert.equal(options.trafficFollow, true); moves.push(center); };
  const route = [[4, 51], [4.001, 51], [4.002, 51]];
  const controller = createIntelPacks({fetchImpl: async url => {
    if (url === "/api/intel-packs") return response(catalogue([pack("transit")]));
    if (url.startsWith("/api/intel-packs/transit/route?")) return response({points: route});
    views.push(new URL(url, "http://localhost").searchParams);
    return response({...empty, status: "fresh", features: [bus]});
  }});
  try {
    await controller.ready;
    controller.attachMap(map);
    await tick();
    map.rendered = [{...bus, layer: map.getLayer("public-intel-transit-icons")}];
    map.emit("click", {point: {}});
    await tick();
    assert.deepEqual(map.getSource("public-traffic-track").data.features[0].geometry.coordinates, [route]);
    bus = {...bus, geometry: {...bus.geometry, coordinates: [4.001, 51]}, properties: {...bus.properties, position_time: now + 3}};
    await controller.refresh();
    await tick();
    assert.deepEqual(moves.at(-1), [4.001, 51]);
    assert.ok(Number(views.at(-1).get("east")) > 4.02, "follow viewport includes a bus that leaves the street-level view");
    map.emit("dragstart");
    const movesBefore = moves.length;
    await controller.refresh();
    await tick();
    assert.equal(moves.length, movesBefore);
  } finally { controller.destroy(); }
});

test("traffic navigation centers, frames the path and resumes follow for every traffic layer", async () => {
  for (const [id, identity] of [["flights", "abc123"], ["vessels", "123456789"], ["transit", "bus"]]) {
    const map = new FakeMap(), controls = new Map(), moves = [], fits = [], requests = [];
    const element = () => ({dataset: {}, setAttribute() {}, remove() {}, contains() { return false; },
      addEventListener(event, fn) { this[event] = fn; },
      querySelector(selector) {
        if (!controls.has(selector)) controls.set(selector, element());
        return controls.get(selector);
      }});
    const container = {ownerDocument: {createElement: element}, append(child) { child.offsetHeight = 100; }, clientHeight: 500};
    map.getContainer = () => container;
    map.bounds = {west: 3.999, south: 50.999, east: 4.001, north: 51.001};
    map.getCenter = () => ({lng: 4, lat: 51});
    map.project = () => ({dist: () => 10});
    map.jumpTo = ({center}) => moves.push(center);
    map.fitBounds = (bounds, options) => fits.push({bounds, options});
    const now = Math.floor(Date.now() / 1000) - 5;
    const trip = id === "transit" ? "20261125_12:00_us-ma-mbta_trip_1" : undefined;
    const vehicle = {...feature(identity), properties: {identity, traffic_pack: id, position_time: now, observed_at: now,
      kind: "bus", trip_ref: trip}};
    const points = [[3.997, 51], [3.998, 51], [4, 51]];
    const controller = createIntelPacks({fetchImpl: async url => {
      if (url === "/api/intel-packs") return response(catalogue([pack(id)]));
      if (url.includes("/transit/route?")) return response({points});
      if (url.endsWith("/route")) return response({points: points.map((point, i) => ({point, time: now - 20 + i * 5}))});
      if (url.endsWith("/photo") || url.endsWith("/profile")) return {ok: false, status: 404, json: async () => ({})};
      requests.push(new URL(url, "http://localhost").searchParams);
      return response({...empty, status: "fresh", features: [vehicle]});
    }});
    try {
      await controller.ready;
      controller.attachMap(map);
      await tick();
      map.rendered = [{...vehicle, layer: map.getLayer(`public-intel-${id}-icons`)}];
      map.emit("click", {point: {}});
      await tick();
      assert.equal(moves.length > 0, true, id);
      const follow = controls.get("[data-traffic-follow]");
      const path = controls.get("[data-traffic-track]");
      assert.equal(follow.textContent, "Pause follow", id);
      assert.equal(path.disabled, false, id);
      assert.equal(path.textContent, id === "transit" ? "Show route" : "Show track");
      await controller.refresh();
      await tick();
      const bounds = requests.at(-1);
      assert.ok(Number(bounds.get("east")) - Number(bounds.get("west")) >= (id === "flights" ? .19 : .079), id);
      path.click();
      assert.equal(fits.length, 1, id);
      assert.ok(Math.abs(fits[0].bounds[0][0] - points[0][0]) < 1e-6);
      assert.equal(fits[0].options.padding.bottom, 140);
      assert.equal(follow.textContent, "Resume follow", id);
      const beforeCenter = moves.length;
      controls.get("[data-traffic-center]").click();
      assert.equal(moves.length, beforeCenter + 1, id);
      assert.equal(follow.textContent, "Resume follow", id);
      follow.click();
      assert.equal(follow.textContent, "Pause follow", id);
      map.emit("dragstart");
      assert.equal(follow.textContent, "Resume follow", id);
    } finally { controller.destroy(); }
  }
});

test("a host disabling provider sharing clears previously loaded FIRMS detections", async () => {
  const map = new FakeMap();
  const detection = feature("firms:shared");
  let shared = true;
  const source = {...pack("firms"), host_access: true};
  const controller = createIntelPacks({fetchImpl: async url => response(url === "/api/intel-packs" ? catalogue([source]) : shared
    ? {...empty, status: "cached", features: [detection]} : {...empty, status: "disabled", error: "The team host has turned off provider sharing."})});
  try {
    await controller.ready;
    controller.attachMap(map);
    await tick();
    assert.deepEqual(map.getSource("public-intel-firms").data.features, [detection]);
    shared = false;
    await controller.refresh();
    await tick();
    assert.deepEqual(map.getSource("public-intel-firms").data.features, []);
    assert.match(intelLayerWarning(source, controller.getState().results.firms), /turned off provider sharing/);
  } finally { controller.destroy(); }
});

test("viewport queries wrap the world and split the antimeridian without oversized boxes", () => {
  assert.deepEqual(intelViewportBoxes({west: 179, south: 10, east: 181, north: 11}), [{west: 179, south: 10, east: 180, north: 11}, {west: -180, south: 10, east: -179, north: 11}]);
  assert.deepEqual(intelViewportBoxes({west: 539, south: 10, east: 541, north: 11}), intelViewportBoxes({west: 179, south: 10, east: 181, north: 11}));
  assert.deepEqual(intelViewportBoxes({west: 170, south: 10, east: -170, north: 11}), [{west: 170, south: 10, east: 180, north: 11}, {west: -180, south: 10, east: -170, north: 11}]);
  assert.deepEqual(intelViewportBoxes({west: -240, south: -90, east: 200, north: 90}), [{west: -180, south: -85, east: 180, north: 85}]);
  assert.deepEqual(intelViewportBoxes({west: 1, south: 50, east: 1, north: 51}), []);
  assert.deepEqual(intelViewportBoxes({west: NaN, south: 50, east: 1, north: 51}), []);
  assert.deepEqual(intelPackUrls("../../secret", {west: 0, south: 0, east: 1, north: 1}, 12), []);
  assert.match(intelPackUrls("military", {west: 0, south: 0, east: 1, north: 1}, 12)[0], /^\/api\/intel-packs\/military\?west=0\.00000&south=0\.00000&east=1\.00000&north=1\.00000&zoom=12\.00$/);
  assert.deepEqual(intelPackUrls("trails", {west: 0, south: 0, east: 1, north: 1}, 12), []);
});

test("Local and All NOTAM views share a one-hour filter and use outlines", async () => {
  const notams = {...pack("notams"), notam_categories: {airspace: "Airspace", runway: "Runways"}};
  const settings = catalogue([notams]);
  const now = Date.now() / 1000;
  const notices = [
    ["a", "airspace", "drones", now - 60, null],
    ["r", "runway", "", now - 60, null],
    ["p", "airspace", "parachuting", now + 3599, now + 4200],
    ["f", "airspace", "fireworks", now + 3610, now + 4200],
    ["x", "runway", "", now - 60, now - 10],
  ].map(([id, kind, local_activity, start, end]) => ({
    ...feature(id), properties: {id, title: `Notice ${id}`, kind, local_activity, notam_periods: [[start, end]], notice_text: "<em>provider text</em>",
      category_label: notams.notam_categories[kind], geometry_note: "Approximate position from the Q-line"},
  }));
  let downloads = 0, html;
  const controller = createIntelPacks({fetchImpl: async (url, options) => {
    if (url === "/api/intel-packs") return response(settings);
    if (url.endsWith("/settings")) {
      Object.assign(settings.settings, JSON.parse(options.body));
      return response(settings);
    }
    downloads++;
    return response({...empty, features: notices, status: "fresh", fetched_at: Date.now() / 1000});
  }});
  class Popup {
    setLngLat() { return this; }
    setHTML(value) { html = value; return this; }
    addTo() { return this; }
    remove() {}
  }
  const map = new FakeMap();
  try {
    await controller.ready;
    controller.attachMap(map, {Popup});
    await tick();
    const source = map.getSource("public-intel-notams");
    assert.deepEqual(source.data.features.map(item => item.id), ["a", "p"]);
    assert.equal(source.data.features[1].properties.notam_phase, "upcoming");
    assert.equal(map.getLayer("public-intel-notams-areas"), undefined);
    assert.equal(map.getLayer("public-intel-notams-local-lines").minzoom, 10);
    map.rendered = notices.map(item => ({...item, layer: map.getLayer("public-intel-notams-points")}));
    map.emit("click", {point: {}, lngLat: [4, 51]});
    assert.match(html, /2 notices here/);
    assert.match(html, /Approximate position/);
    assert.match(html, /&lt;em&gt;provider text/);
    assert.match(html, /Starts within an hour/);
    assert.doesNotMatch(html, /Notice x/);
    assert.equal(await controller.setNotamView("all"), true);
    assert.deepEqual(source.data.features.map(item => item.id), ["a", "r", "p"]);
    assert.equal(settings.settings.notam_view, "all");
    assert.equal(await controller.setNotamCategories(["runway"]), true);
    assert.deepEqual(source.data.features.map(item => item.id), ["r"]);
    assert.equal(await controller.setNotamCategories([]), true);
    assert.deepEqual(source.data.features, []);
    assert.deepEqual(settings.settings.notam_categories, []);
    await tick();
    assert.equal(downloads, 1);
  } finally {
    controller.destroy();
  }
});

test("merged antimeridian results deduplicate features and retain partial-source warnings", () => {
  const data = mergeIntelResults([{...empty, features: [feature("same"), feature("west")], status: "fresh", fetched_at: 1000}, {...empty, features: [feature("same"), feature("east")], status: "cached", fetched_at: 900}]);
  assert.equal(data.features.length, 3);
  assert.equal(data.fetched_at, 900);
  assert.equal(data.status, "fresh");
  const partial = mergeIntelResults([data, {...empty, status: "error", error: "Provider unavailable"}]);
  assert.equal(partial.status, "stale"); assert.equal(partial.error, "Provider unavailable");
  assert.equal(mergeIntelResults([{...empty, status: "needs_key"}]).status, "needs_key");
  assert.equal(mergeIntelResults([data, {...empty, status: "fresh", truncated: true}]).truncated, true);
  assert.equal(mergeIntelResults([data, {...empty, status: "fresh", capped: true}]).capped, true);
});

test("public feature popups escape provider text and reject unsafe source links", () => {
  const html = intelFeatureHtml({properties: {title: '<img src=x onerror="hack()">', detail: "<script>bad()</script>", source_url: "javascript:alert(1)", observed_at: 1234, confidence: "nominal"}}, pack("firms"), {status: "stale", fetched_at: 1234});
  assert.match(html, /&lt;img/); assert.match(html, /&lt;script/);
  assert.doesNotMatch(html, /<img|<script|javascript:/);
  assert.match(html, /not a confirmed fire/);
  assert.match(html, /Not a verified team report/);
  assert.match(html, /stale cached data/);
  const military = intelFeatureHtml(feature("base"), pack("military"), {});
  assert.match(military, /Boundaries and access may be incomplete/);
});

test("aircraft popup keeps the essential picture compact and protects its photo route", () => {
  const html = intelFeatureHtml({properties: {title: "FIX123", identity: "abcdef", registration: "PH-TEST", aircraft_registration: "PH-TEST", aircraft_manufacturer: "Airbus", aircraft_model: "A320-232", aircraft_type_code: "A320", aircraft_photo_url: "/api/intel-packs/live/flights/abcdef/thumbnail", altitude_m: 9144, speed_knots: 440, position_time: Date.now()/1000 - 8, source_url: "https://www.adsb.lol/"}}, pack("flights"), {});
  assert.match(html, /Airbus · A320-232/);
  assert.match(html, /intel-aircraft-photo/);
  assert.match(html, /Flight details/);
  assert.match(html, /9144 m/);
  assert.match(html, /icao=abcdef&amp;showTrace=\d{4}-\d{2}-\d{2}/);
  assert.doesNotMatch(html.split("<details")[0], /<img|Airbus|ADSBDB/);
  const vessel = intelFeatureHtml({properties: {title: "MV EXAMPLE", vessel_type: "Cargo", speed_knots: 12}}, pack("vessels"), {});
  assert.match(vessel, /Vessel details/);
  assert.doesNotMatch(vessel, /Flight details/);
  const unsafe = intelFeatureHtml({properties: {title: "FIX", identity: "abcdef", aircraft_photo_url: "https://evil.example/image.jpg"}}, pack("flights"), {});
  assert.doesNotMatch(unsafe, /<img/);
  const css = readFileSync(new URL("../src/retium/static/intel-packs.css", import.meta.url), "utf8");
  assert.match(css, /\.intel-feature-popup\s*\{[^}]*max-block-size[^}]*overflow-y:\s*auto/s);
});

test("live traffic refresh leaves the open disclosure and its scroll anchors mounted", () => {
  const node = (tagName, textContent = "", children = []) => {
    children.forEach((child, index) => { child.nextElementSibling = children[index + 1] || null; });
    return {
      tagName, className: "", textContent, children, firstElementChild: children[0], lastElementChild: children.at(-1),
      matches: selectors => selectors.split(", ").includes(tagName.toLowerCase()),
      isEqualNode(other) { return !children.length && tagName === other.tagName && this.textContent === other.textContent; },
    };
  };
  const age = node("DD", "4s old");
  const row = node("DIV", "", [node("DT", "Age"), age]);
  const picture = node("IMG");
  const details = {...node("DETAILS", "", [node("DL", "", [row]), picture]), open: true};
  const card = node("ARTICLE", "", [details]);
  const next = node("ARTICLE", "", [node("DETAILS", "", [node("DL", "", [node("DIV", "", [node("DT", "Age"), node("DD", "9s old")])]), node("IMG")])]);
  const body = {
    firstElementChild: card, scrollTop: 120,
    ownerDocument: {createElement: () => ({content: {firstElementChild: next}})},
    set innerHTML(value) { assert.fail("A refresh must not replace the mounted card"); },
  };
  replaceTrafficDetails(body, "updated traffic card");
  assert.equal(age.textContent, "9s old");
  assert.equal(details.open, true);
  assert.equal(details.children[1], picture);
  assert.equal(body.scrollTop, 120);
});

test("vessel popups show a local thumbnail and escaped attribution only when present", () => {
  const info = {title: "Fishing vessel", vessel_photo_url: "/api/intel-packs/live/vessels/227101600/thumbnail/1",
    vessel_photo_credit: "Photo by A & B · CC BY 4.0", vessel_photo_source: "https://openvesselphotos.org/"};
  const render = props => intelFeatureHtml({properties: props}, pack("vessels"), {});
  assert.match(render(info), /<img src="\/api\/intel-packs\/live\/vessels\/227101600\/thumbnail\/1"/);
  assert.doesNotMatch(render(info).split("<details")[0], /<img/);
  assert.match(render(info), /Photo by A &amp; B · CC BY 4\.0/);
  assert.doesNotMatch(render({...info, vessel_photo_url: "https://example.com/photo.jpg"}), /<img/);
  assert.doesNotMatch(render({...info, vessel_photo_credit: ""}), /<img/);
});

test("status copy separates missing access, zoom, empty results and stale context", () => {
  assert.equal(intelStatusText({...pack("firms"), configured: false}, null), "Source access required in Settings → Data source settings");
  assert.match(intelStatusText(pack("trails"), {status: "zoom_in"}), /Zoom in/);
  assert.match(intelStatusText(pack("gdacs"), {...empty, status: "fresh"}), /No public features in this view/);
  assert.match(intelStatusText(pack("gdacs"), {features: [feature("one")], status: "stale", fetched_at: 1234}), /1 public feature · stale cache/);
  assert.equal(intelStatusText(pack("trails", false), {status: "error"}), "Off");
});

test("contour lines and metre labels remain below team data without changing camera", () => {
  const map = new FakeMap();
  installIntelLayers(map, pack("military"), {...empty, features: [feature("base")]});
  assert.equal(map.getSource("public-intel-military").data.features.length, 1);
  assert.equal(map.added.length, 5);
  assert.ok(map.added.every(item => item.before === "base-labels"));
  installIntelLayers(map, pack("military"), empty);
  assert.equal(map.added.length, 5); assert.equal(map.getSource("public-intel-military").data.features.length, 0);
  installIntelLayers(map, pack("elevation"), empty, contourUrl);
  const dem = map.getSource("public-intel-elevation");
  assert.equal(dem.type, "vector"); assert.equal(dem.minzoom, 9); assert.equal(dem.maxzoom, 15);
  assert.equal(dem.tiles[0], contourUrl);
  assert.equal(map.getLayer("public-intel-elevation-lines").type, "line");
  assert.deepEqual(map.getLayer("public-intel-elevation-labels").layout["text-field"], ["concat", ["to-string", ["get", "ele"]], " m"]);
  assert.ok(map.added.every(item => item.before === "base-labels"));
  assert.ok(map.added.every(item => item.layer.type !== "hillshade"));
  removeIntelLayers(map, "elevation");
  assert.equal(map.getSource("public-intel-elevation"), undefined);
  assert.equal(map.getLayer("public-intel-elevation-labels"), undefined);
  removeIntelLayers(map, "military");
  assert.equal(map.getSource("public-intel-military"), undefined);
  assert.equal(map.getLayer("public-intel-military-points"), undefined);
  assert.ok(map.getLayer("verified-points"));
});

test("aircraft and vessel icons stay above contours even when contours install last", () => {
  for (const order of [["elevation", "flights", "vessels"], ["vessels", "flights", "elevation"]]) {
    const map = new FakeMap();
    for (const id of order) installIntelLayers(map, pack(id), empty, contourUrl);
    const checkOrder = () => {
      const ids = [...map.layers.keys()];
      for (const id of ["flights", "vessels"]) {
        const icon = ids.indexOf(`public-intel-${id}-icons`);
        assert.ok(icon >= 0);
        for (const layer of ["lines", "labels", "minor-labels"]) {
          const contour = ids.indexOf(`public-intel-elevation-${layer}`);
          assert.ok(contour >= 0 && contour < icon);
        }
        assert.ok(icon < ids.indexOf("base-labels"));
      }
    };
    checkOrder();
    removeIntelLayers(map, "elevation");
    installIntelLayers(map, pack("elevation"), empty, contourUrl);
    checkOrder();
  }
});

test("military land use, airfields and police fall back to the existing basemap until complete coverage is available", () => {
  const map = new FakeMap();
  map.addSource("offline", {type: "vector"});
  const id = "public-intel-military-basemap";
  installIntelLayers(map, pack("military"), empty);
  assert.equal(map.getLayer(id)["source-layer"], "landuse");
  assert.deepEqual(map.getLayer(id).filter, ["==", ["get", "class"], "military"]);
  assert.equal(map.getLayer(`${id}-airfield`)["source-layer"], "aeroway");
  const fallback = map.getLayer(`${id}-police`);
  const stations = map.getLayer("public-intel-military-police-stations");
  assert.equal(fallback["source-layer"], "poi");
  assert.equal(fallback.type, "symbol");
  assert.equal(stations.type, "symbol");
  assert.equal(stations.layout["icon-image"], "public-police-shield");
  assert.equal(fallback.layout["icon-image"], stations.layout["icon-image"]);
  assert.deepEqual(stations.filter, ["==", ["get", "kind"], "police_station"]);
  installIntelLayers(map, pack("military"), {...empty, worldwide_snapshot: true});
  assert.equal(map.getLayer(id), undefined);
  installIntelLayers(map, pack("military"), empty);
  removeIntelLayers(map, "military");
  assert.equal(map.getLayer(id), undefined);
  assert.equal(map.getLayer(`${id}-airfield`), undefined);
  assert.equal(map.getLayer(`${id}-police`), undefined);
  assert.equal(map.getLayer("public-intel-military-police-stations"), undefined);
  assert.ok(map.getSource("offline"));
});

test("AHN installs a bounded PDOK raster in DSM mode without a generic feature source", () => {
  const map = new FakeMap();
  installIntelLayers(map, pack("ahn"), empty, null, "dsm");
  const source = map.getSource("public-intel-ahn");
  assert.equal(source.type, "raster");
  assert.deepEqual(source.bounds, [3, 50.65, 7.5, 53.7]);
  assert.match(source.tiles[0], /layers=dsm_05m/);
  assert.equal(map.getLayer("public-intel-ahn-raster").type, "raster");
  assert.equal(map.getLayer("public-intel-ahn-raster").minzoom, 12);
  removeIntelLayers(map, "ahn");
  assert.equal(map.getSource("public-intel-ahn"), undefined);
});

test("international LiDAR switches raster providers with the viewport", () => {
  const map = new FakeMap();
  map.bounds = {west: -1.5, south: 51.3, east: -1.2, north: 51.6};
  installIntelLayers(map, pack("ahn"), empty, null, "dsm");
  assert.match(map.getSource("public-intel-ahn").tiles[0], /Lidar_Composite_LZ_DSM_1m/);
  map.bounds = {west: -100.2, south: 35.0, east: -99.8, north: 35.3};
  installIntelLayers(map, pack("ahn"), empty, null, "dsm");
  assert.match(map.getSource("public-intel-ahn").tiles[0], /layers=3DEPElevation/);
  assert.doesNotMatch(map.getSource("public-intel-ahn").tiles[0], /Lidar_Composite/);
});

test("environment rasters install as bounded client-only map layers", () => {
  for (const id of ["bathymetry", "nightlights"]) {
    const map = new FakeMap();
    installIntelLayers(map, pack(id), empty);
    assert.equal(map.getSource(`public-intel-${id}`).type, "raster");
    assert.equal(map.getLayer(`public-intel-${id}-raster`).type, "raster");
    if (id === "bathymetry") {
      assert.equal(map.getSource(`public-intel-${id}`).maxzoom, 9);
      assert.equal(map.getLayer(`public-intel-${id}-raster`).maxzoom, undefined);
    }
    removeIntelLayers(map, id);
    assert.equal(map.getSource(`public-intel-${id}`), undefined);
  }
});

test("daylight hiking styles military areas from either source in dark red", () => {
  const map = new FakeMap();
  map.getStyle = () => ({name: DAYLIGHT_HIKING_NAME, layers: [...map.layers.values()]});
  map.addSource("offline", {type: "vector"});
  installIntelLayers(map, pack("military"), empty);
  const base = map.getLayer("public-intel-military-basemap");
  const areas = map.getLayer("public-intel-military-areas");
  assert.equal(base.paint["fill-color"], "#762b2e");
  assert.equal(areas.paint["fill-color"].at(-1), base.paint["fill-color"]);
  assert.notEqual(areas.paint["fill-color"][3], base.paint["fill-color"], "police remains visually distinct");
});

test("the Malta contour source is selected for close views and released on zoom-out", async () => {
  const map = new FakeMap();
  map.bounds = {west: 14.49, south: 35.89, east: 14.51, north: 35.90};
  map.zoom = 17;
  const calls = [];
  const controller = createIntelPacks({prepareContours: async malta => { calls.push(malta); return contourUrl; },
    fetchImpl: async () => response(catalogue([pack("elevation")]))});
  try {
    await controller.ready; controller.attachMap(map); await tick();
    assert.deepEqual(calls, [true]);
    assert.equal(map.getSource("public-intel-elevation").maxzoom, 18);
    assert.match(controller.getState().results.elevation.note, /^2 m/);
    map.zoom = 15;
    map.emit("moveend");
    await new Promise(resolve => setTimeout(resolve, 720));
    assert.deepEqual(calls, [true, false]);
    assert.equal(map.getSource("public-intel-elevation").maxzoom, 15);
  } finally { controller.destroy(); }
});

test("AHN uses only its raster source and waits for the close zoom", async () => {
  const map = new FakeMap();
  const requests = [];
  const controller = createIntelPacks({fetchImpl: async url => {
    requests.push(url);
    return response(url === "/api/intel-packs" ? catalogue([pack("ahn")]) : {...empty, status: "fresh"});
  }});
  try {
    await controller.ready; controller.attachMap(map); await tick();
    assert.deepEqual(requests, ["/api/intel-packs"]);
    assert.equal(map.getSource("public-intel-ahn").type, "raster");
    assert.match(controller.getState().results.ahn.note, /AHN · Netherlands.*0\.5 m raster/);
    map.zoom = 10; map.emit("moveend"); await new Promise(resolve => setTimeout(resolve, 700));
    assert.match(controller.getState().results.ahn.note, /Zoom in/);
  } finally { controller.destroy(); }
});

test("explicitly disabled packs make no provider requests, while minimum zoom and missing keys are explicit", async () => {
  const map = new FakeMap(), requests = [];
  const controller = createIntelPacks({fetchImpl: async url => { requests.push(url); return response(url === "/api/intel-packs" ? catalogue([pack("trails", false), {...pack("firms"), configured: false}, {...pack("military"), min_zoom: 14}]) : {...empty,status:"zoom_in"}); }});
  try {
    await controller.ready; controller.attachMap(map); await tick();
    assert.equal(requests.length, 2, "A wide enabled view may read locally cached areas; disabled packs never load");
    assert.equal(controller.getState().results.firms.status, "needs_key");
    assert.equal(controller.getState().results.military.status, "zoom_in");
    assert.equal(map.getSource("public-intel-trails"), undefined);
    assert.equal(map.getSource("public-intel-firms"), undefined);
  } finally { controller.destroy(); }
});

test("terrain waits for persisted enable before MapLibre may request tiles", async () => {
  const map = new FakeMap(); let commit;
  const controller = createIntelPacks({prepareContours, fetchImpl: async (url, options) => {
    if (options?.method === "PATCH") return new Promise(resolve => { commit = resolve; });
    return response(catalogue([pack("elevation", false)]));
  }});
  try {
    await controller.ready; controller.attachMap(map); await tick();
    const pending = controller.setEnabled("elevation", true);
    await tick();
    assert.equal(map.getSource("public-intel-elevation"), undefined, "no premature tile requests against disabled endpoint");
    commit(response(catalogue([pack("elevation", true)])));
    await pending;
    await tick();
    assert.equal(map.getSource("public-intel-elevation").type, "vector");
  } finally { controller.destroy(); }
});

test("terrain refresh recreates failed contour sources without moving the camera", async () => {
  const map = new FakeMap();
  const controller = createIntelPacks({prepareContours, fetchImpl: async () => response(catalogue([pack("elevation")]))});
  try {
    await controller.ready; controller.attachMap(map); await tick();
    const failed = map.getSource("public-intel-elevation");
    map.emit("error", {sourceId: "public-intel-elevation"});
    assert.equal(controller.getState().results.elevation.status, "error");
    await controller.refresh();
    assert.notEqual(map.getSource("public-intel-elevation"), failed);
    assert.equal(controller.getState().results.elevation, undefined);
  } finally { controller.destroy(); }
});

test("source tiles and live team updates do not block public data while isStyleLoaded is false", async () => {
  const map = new FakeMap();
  map.isStyleLoaded = () => false;
  const controller = createIntelPacks({fetchImpl: async url => response(url === "/api/intel-packs" ? catalogue([pack("gdacs")]) : {...empty, status: "fresh", features: [feature("loaded")]})});
  try {
    await controller.ready; controller.attachMap(map); await tick();
    assert.equal(controller.getState().results.gdacs.status, "fresh");
    assert.equal(map.getSource("public-intel-gdacs").data.features[0].id, "loaded");
  } finally { controller.destroy(); }
});

test("a map attached before its style is parsed loads when style.load arrives, without repeated idle requests", async () => {
  const map = new FakeMap(), getStyle = map.getStyle.bind(map); let available = false, calls = 0;
  map.getStyle = () => available ? getStyle() : undefined;
  const controller = createIntelPacks({fetchImpl: async url => { calls++; return response(url === "/api/intel-packs" ? catalogue([pack("gdacs")]) : {...empty, status: "fresh", features: [feature("loaded")]}); }});
  try {
    await controller.ready; controller.attachMap(map); await tick(); assert.equal(calls, 1);
    available = true; map.emit("style.load"); await tick(); assert.equal(calls, 2);
    map.emit("idle"); await tick(); assert.equal(calls, 2);
    assert.equal(map.getSource("public-intel-gdacs").data.features[0].id, "loaded");
  } finally { controller.destroy(); }
});

test("disabling a pack immediately hides it and a late fetch cannot restore it", async () => {
  const map = new FakeMap(); let finish;
  const controller = createIntelPacks({fetchImpl: async (url, options) => {
    if (url === "/api/intel-packs") return response(catalogue([pack("military")]));
    if (options.method === "PATCH") return response(catalogue([pack("military", false)]));
    return new Promise(resolve => { finish = resolve; });
  }});
  try {
    await controller.ready; controller.attachMap(map); await tick();
    assert.ok(finish); assert.ok(map.getSource("public-intel-military"));
    await controller.setEnabled("military", false);
    assert.equal(map.getSource("public-intel-military"), undefined);
    finish(response({...empty, status: "fresh", features: [feature("late")]})); await tick();
    assert.equal(map.getSource("public-intel-military"), undefined);
    assert.equal(controller.getState().packs[0].enabled, false);
  } finally { controller.destroy(); }
});

test("pausing an attached map aborts pending intel and resuming refreshes it", async () => {
  const map = new FakeMap();
  let pending, calls = 0;
  const controller = createIntelPacks({fetchImpl: async (url, options) => {
    if (url === "/api/intel-packs") return response(catalogue([pack("military")]));
    if (++calls > 1) return response({...empty, status: "fresh", features: [feature("resumed")]});
    return new Promise(resolve => { pending = {resolve, signal: options.signal}; });
  }});
  try {
    await controller.ready; controller.attachMap(map); await tick();
    controller.setMapPaused(map, true);
    assert.equal(pending.signal.aborted, true);
    pending.resolve(response({...empty, status: "fresh", features: [feature("late")]}));
    await controller.refresh(); await tick();
    assert.equal(calls, 1);
    assert.deepEqual(map.getSource("public-intel-military").data.features, []);
    controller.setMapPaused(map, false); await tick();
    assert.equal(map.getSource("public-intel-military").data.features[0].id, "resumed");
  } finally { controller.destroy(); }
});

test("legacy enabled hiking intel pack is omitted and never requests duplicate trail data", async () => {
  const requests = [], map = new FakeMap();
  const controller = createIntelPacks({fetchImpl: async url => { requests.push(url); return response(catalogue([pack("trails")])); }});
  try {
    await controller.ready; controller.attachMap(map); await tick();
    assert.deepEqual(controller.getState().packs, []);
    assert.deepEqual(requests, ["/api/intel-packs"]);
    assert.equal(map.getSource("public-intel-trails"), undefined);
  } finally { controller.destroy(); }
});

test("style replacement reattaches enabled data, stale viewport responses cannot win", async () => {
  const map = new FakeMap(); const pending = [];
  const controller = createIntelPacks({fetchImpl: async url => {
    if (url === "/api/intel-packs") return response(catalogue([pack("gdacs")]));
    return new Promise(resolve => pending.push(resolve));
  }});
  try {
    await controller.ready; controller.attachMap(map); await tick();
    map.bounds = {west: 5, south: 51, east: 6, north: 52};
    map.sources.clear(); for (const id of [...map.layers.keys()]) if (id.startsWith("public-intel-")) map.layers.delete(id);
    map.emit("style.load"); await tick();
    assert.equal(pending.length, 2);
    pending[1](response({...empty, status: "fresh", features: [feature("new-view")]})); await tick();
    pending[0](response({...empty, status: "fresh", features: [feature("old-view")]})); await tick();
    assert.equal(map.getSource("public-intel-gdacs").data.features[0].id, "new-view");
    assert.equal(controller.getState().results.gdacs.features[0].id, "new-view");
  } finally { controller.destroy(); }
});

test("aircraft remain visible while a moved viewport waits for its next refresh", async () => {
  const map = new FakeMap(), pending = [];
  const aircraft = feature("abc123", "KLM123");
  aircraft.properties = {title: "KLM123", identity: "abc123", traffic_pack: "flights", position_time: Date.now() / 1000, heading: 90, traffic_type: "medium", affiliation: "commercial"};
  const controller = createIntelPacks({fetchImpl: async url => {
    if (url === "/api/intel-packs") return response(catalogue([pack("flights")]));
    return new Promise(resolve => pending.push(resolve));
  }});
  try {
    await controller.ready; controller.attachMap(map); await tick();
    assert.equal(pending.length, 1);
    pending.shift()(response({...empty, status: "fresh", traffic: true, features: [aircraft]})); await tick();
    assert.equal(map.getSource("public-intel-flights").data.features.length, 1);
    map.bounds = {west: 4, south: 50.95, east: 4.2, north: 51.15};
    map.emit("style.load"); await tick();
    assert.equal(pending.length, 1);
    pending.shift()(response({...empty, status: "waiting", traffic: true, features: [], note: "Map moved · waiting"})); await tick();
    assert.equal(map.getSource("public-intel-flights").data.features.length, 1);
    assert.equal(controller.getState().results.flights.status, "stale");
  } finally { controller.destroy(); }
});

test("military markers and polygons survive zoom limits and returning while a refresh is pending", async () => {
  const map = new FakeMap(), pending=[];
  const polygon={...feature("area"),geometry:{type:"Polygon",coordinates:[[[3.95,50.95],[4.05,50.95],[4.05,51.05],[3.95,51.05],[3.95,50.95]]]}};
  const original=[feature("marker"),polygon];
  const controller=createIntelPacks({fetchImpl:async url=>{
    if(url==="/api/intel-packs") return response(catalogue([{...pack("military"),min_zoom:9}]));
    return new Promise(resolve=>pending.push(resolve));
  }});
  const shown=()=>map.getSource("public-intel-military").data.features;
  try {
    await controller.ready; controller.attachMap(map); await tick();
    pending.shift()(response({...empty,status:"fresh",features:original})); await tick();
    map.zoom=3; map.bounds={west:-10,south:40,east:20,north:60};
    await controller.refresh(); await tick();
    assert.deepEqual(shown(),original,"Already loaded geometry stays visible during the wide request");
    pending.shift()(response({...empty,status:"zoom_in"})); await tick();
    assert.deepEqual(shown(),original,"A zoom restriction cannot erase cached geometry");
    map.zoom=12; map.bounds={west:3.9,south:50.9,east:4.1,north:51.1};
    await controller.refresh(); await tick();
    assert.deepEqual(shown(),original,"Zooming back needs no provider response to restore the area");
    pending.shift()(response({...empty,status:"stale",coverage_complete:false})); await tick();
    assert.deepEqual(shown(),original);
    map.sources.clear(); map.layers.clear(); map.emit("style.load");
    assert.deepEqual(shown(),original,"Style recreation restores retained geometry synchronously");
  } finally {controller.destroy();}
});

test("wide traffic views reuse the last accepted region without repeatedly requesting impossible coverage", async () => {
  const map = new FakeMap(), calls=[];
  const aircraft=feature("abc123");
  aircraft.properties={identity:"abc123",traffic_pack:"flights",position_time:Date.now()/1000};
  const controller=createIntelPacks({fetchImpl:async url=>{
    if(url==="/api/intel-packs") return response(catalogue([pack("flights")]));
    calls.push(url);
    return response({...empty,status:url.includes("west=-100")?"zoom_in":"fresh",features:url.includes("west=-100")?[]:[aircraft]});
  }});
  try {
    await controller.ready; controller.attachMap(map); await tick();
    const regional=calls[0];
    map.bounds={west:-100,south:-60,east:100,north:60}; map.zoom=6;
    await controller.refresh(); await tick();
    assert.equal(calls.length,3,"One rejected wide view immediately falls back to the accepted region");
    assert.equal(calls[2],regional);
    await controller.refresh(); await tick();
    assert.equal(calls.length,4); assert.equal(calls[3],regional);
    assert.equal(map.getSource("public-intel-flights").data.features.length,1);
  } finally {controller.destroy();}
});

test("panning lets an in-flight traffic response populate the cache", async () => {
  const map=new FakeMap(), pending=[];
  const aircraft=feature("abc123");
  aircraft.properties={identity:"abc123",traffic_pack:"flights",position_time:Date.now()/1000};
  const controller=createIntelPacks({fetchImpl:async (url,options)=>{
    if(url==="/api/intel-packs") return response(catalogue([pack("flights")]));
    return new Promise((resolve,reject)=>{
      pending.push({resolve,signal:options.signal});
      options.signal.addEventListener("abort",()=>reject(Object.assign(new Error("Aborted"),{name:"AbortError"})),{once:true});
    });
  }});
  try {
    await controller.ready; controller.attachMap(map); await tick();
    map.bounds={west:4,south:51,east:5,north:52}; map.emit("moveend");
    assert.equal(pending[0].signal.aborted,false);
    pending[0].resolve(response({...empty,status:"fresh",features:[aircraft]})); await tick();
    assert.equal(map.getSource("public-intel-flights").data.features.length,1);
  } finally {controller.destroy();}
});

test("failed refresh keeps previous data visibly stale; failed setting saves roll back", async () => {
  const map = new FakeMap(); let fail = false;
  const controller = createIntelPacks({fetchImpl: async (url, options) => {
    if (url === "/api/intel-packs") return response(catalogue([pack("gdacs")]));
    if (options.method === "PATCH" || fail) throw new Error("Offline");
    return response({...empty, status: "fresh", features: [feature("cached")], fetched_at: 1234});
  }});
  try {
    await controller.ready; controller.attachMap(map); await tick();
    fail = true; map.emit("style.load"); await tick();
    assert.equal(controller.getState().results.gdacs.status, "stale");
    assert.equal(map.getSource("public-intel-gdacs").data.features[0].id, "cached");
    assert.equal(await controller.setEnabled("gdacs", false), false);
    assert.equal(controller.getState().packs[0].enabled, true);
    assert.ok(map.getSource("public-intel-gdacs"));
  } finally { controller.destroy(); }
});

test("public feature click never intercepts signed team features", async () => {
  const map = new FakeMap(), popups = [];
  class Popup { constructor() { popups.push(this); } setLngLat() { return this; } setHTML(html) { this.html = html; return this; } addTo() { return this; } remove() {} }
  const controller = createIntelPacks({fetchImpl: async url => response(url === "/api/intel-packs" ? catalogue([pack("gdacs")]) : empty)});
  try {
    await controller.ready; controller.attachMap(map, {Popup}); await tick();
    const publicFeature = {...feature("flood"), layer: {id: "public-intel-gdacs-points", type: "circle"}};
    map.rendered = [publicFeature, {layer: {id: "verified-points", source: "verified-events"}}];
    map.emit("click", {point: {}, lngLat: [4, 51]}); assert.equal(popups.length, 0);
    map.rendered = [publicFeature];
    map.emit("click", {point: {}, lngLat: [4, 51]}); assert.equal(popups.length, 1); assert.match(popups[0].html, /PUBLIC SOURCE/);
  } finally { controller.destroy(); }
});

test("UI keeps readable sources, blank password inputs and 44px mobile controls", () => {
  const js = readFileSync(new URL("../src/retium/static/intel-packs.js", import.meta.url), "utf8");
  const css = readFileSync(new URL("../src/retium/static/intel-packs.css", import.meta.url), "utf8");
  assert.match(js, /type=\\?"password\\?"/);
  assert.match(js, /Google 3D Tiles uses a key visible to the viewer/);
  assert.match(js, /Other access keys stay on this device/);
  assert.match(js, /Not a verified team report/);
  assert.match(js, /Sentinel-1 TomoSAR analysis/);
  assert.match(js, /ids-dinamis\.data-terra\.org\/tomosar-services/);
  assert.match(js, /prefers-reduced-motion|setInterval/);
  assert.match(css, /\.intel-packs-head button[\s\S]*?place-items: center[\s\S]*?width: 44px; height: 44px/);
  assert.match(css, /prefers-reduced-motion: reduce/);
});

test("provider key forms live in data source settings and use masked placeholders", () => {
  const js = readFileSync(new URL("../src/retium/static/intel-packs.js", import.meta.url), "utf8");
  assert.match(js, /sources\?\.querySelector\("\[data-source-settings\]"\)/);
  assert.match(js, /data-intel-access-form="\$\{key\}"/);
  assert.match(js, /input.placeholder = configured \? catalogue.credential_previews/);
  assert.doesNotMatch(js, /<details class="intel-source-access">/);
});

test("military areas expose a durable current-view download control", () => {
  const source = readFileSync(new URL("../src/retium/static/intel-packs.js", import.meta.url), "utf8");
  assert.match(source, /data-intel-download/);
  assert.match(source, /Save this view offline/i);
  assert.match(source, /\/api\/intel-packs\/\$\{encodeURIComponent\(id\)\}\/download/);
});


test("FIRMS window changes persist and reject unsupported ranges", async () => {
  let days = 3;
  const changes = [];
  const controller = createIntelPacks({fetchImpl: async (url, options) => {
    if (options.method === "PATCH") { days = JSON.parse(options.body).firms_days; changes.push(days); }
    return response({...catalogue([pack("firms")]), settings: {enabled: ["firms"], firms_days: days}});
  }});
  try {
    await controller.ready;
    for (const value of [1, 7, 3]) {
      assert.equal(await controller.setFirmsDays(value), true);
      assert.equal(controller.getState().settings.firms_days, value);
    }
    assert.equal(await controller.setFirmsDays(2), false);
    assert.deepEqual(changes, [1, 7, 3]);
  } finally { controller.destroy(); }
});
