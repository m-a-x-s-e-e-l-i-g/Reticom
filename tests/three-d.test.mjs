import test from "node:test";
import assert from "node:assert/strict";
import {rangeAtZoomZero} from "../src/retium/static/three-d.js";
import {labelOffset, operatorLocations} from "../src/retium/static/three-d-markers.js";
import {mapAreas, mapPaths} from "../src/retium/static/three-d-paths.js";
import {placeGeometry, placeViewport} from "../src/retium/static/three-d-places.js";

test("3D camera scale accounts for latitude and the longer field-of-view axis", () => {
  const scale = rangeAtZoomZero(0, 1024, 512, Math.PI / 2);
  assert.ok(Math.abs(scale - 40075016.69) < 1e-6);
  assert.equal(rangeAtZoomZero(0, 512, 1024, Math.PI / 2), scale);
  assert.ok(Math.abs(rangeAtZoomZero(Math.PI / 3, 1024, 512, Math.PI / 2) - scale / 2) < 1e-6);
});

test("3D labels rise only when their screen-space boxes collide", () => {
  const occupied = [];
  assert.equal(labelOffset({x: 100, y: 120}, 80, 14, occupied), 24);
  assert.equal(labelOffset({x: 110, y: 120}, 80, 14, occupied), 48);
  assert.equal(labelOffset({x: 250, y: 120}, 80, 14, occupied), 24);
  assert.equal(labelOffset({x: 110, y: 30}, 80, 14, occupied), undefined);
});

test("3D follows each operator across position events and distinguishes teams", () => {
  const fix = (teamId, eventId, lon) => ({
    geometry: {coordinates: [lon, 35]},
    properties: {kind: "operator", senderHash: "sam", callsign: "Sam", teamId, teamName: teamId, eventId},
  });
  const initial = operatorLocations([fix("Team A", "event-1", 14)]);
  const [id] = initial.keys();
  const updated = operatorLocations([fix("Team A", "event-2", 15), fix("Team B", "event-1", 16)]);
  assert.equal(updated.size, 2);
  assert.deepEqual(updated.get(id), {name: "Sam · Team A", coordinates: [15, 35]});
});

test("3D paths keep separate line segments and only display routes and trails in All Teams", () => {
  const coordinates = [[[14, 35, 40], [15, 35, 40]], [[16, 36], [17, 36]]];
  const geometry = {type: "MultiLineString", coordinates};
  const features = [
    {geometry, properties: {kind: "shared-navigation-route", color: "#abcd00", opacity: 0.6}},
    {geometry, properties: {kind: "drawing"}},
  ];
  assert.deepEqual(mapPaths("all-teams", {features}), [
    {coordinates: [[14, 35], [15, 35]], color: "#abcd00", opacity: 0.6, width: 4},
    {coordinates: coordinates[1], color: "#abcd00", opacity: 0.6, width: 4},
  ]);
  assert.equal(mapPaths("field-navigation", {features: [{
    geometry: {type: "LineString", coordinates: coordinates[1]}, properties: {mode: "route"},
  }]})[0].width, 6);
});

test("3D drawing areas preserve the outline, color and fill style", () => {
  const ring = [[14, 35], [15, 35], [15, 36], [14, 35]];
  const area = {geometry: {type: "Polygon", coordinates: [ring]},
    properties: {drawingType: "area", fillStyle: "crosses", color: "#b8a16d"}};
  assert.deepEqual(mapPaths("field-drawings", {features: [area]}), [
    {coordinates: ring, color: "#b8a16d", width: 3, opacity: 0.95},
  ]);
  assert.deepEqual(mapAreas({features: [area]}), [{ring, color: "#b8a16d", fill: "crosses"}]);
  assert.deepEqual(mapAreas({features: [{...area, properties: {...area.properties, fillStyle: "none"}}]}), []);
});

test("3D places render point symbols, lines, and multipart areas with holes", () => {
  const outer = [[14, 35], [15, 35], [15, 36], [14, 36], [14, 35]];
  const hole = [[14.2, 35.2], [14.3, 35.2], [14.3, 35.3], [14.2, 35.2]];
  const points = [14.5, 35.5];
  const feature = (kind, title, type, coordinates) => ({geometry: {type, coordinates}, properties: {kind, title}});
  const model = placeGeometry([
    feature("police_station", "Police", "Point", points),
    feature("airstrip", "Airstrip", "LineString", outer.slice(0, 2)),
    feature("military_area", "Public area", "MultiPolygon", [[outer, hole], [outer]]),
  ], true);
  assert.equal(model.markers[0].properties.markerType, "public-police");
  assert.deepEqual(model.markers[0].geometry.coordinates, points);
  assert.equal(model.areas.length, 2);
  assert.deepEqual(model.areas[0].holes, [hole]);
  assert.equal(model.areas[0].color, "#762b2e");
  assert.equal(model.paths.length, 4);
});

test("3D Places viewport stays local when the camera sees across the antimeridian", () => {
  const view = placeViewport([[179.9, 36], [-179.9, 36.1]], {lng: 179.99}, 13.6);
  assert.equal(view.zoom, 13);
  assert.ok(view.bounds.east > 180 && view.bounds.west < 179.9);
  assert.ok(view.bounds.east - view.bounds.west < .3);
  assert.equal(placeViewport([], {lng: 179.99}, 13.6), undefined);
});
