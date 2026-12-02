import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {mapLocationInfo} from "../src/retium/static/map-location-info.js";
import {distanceMeters} from "../src/retium/static/location-filter.js";
import mgrs from "../src/retium/static/vendor/geographiclib-mgrs/index.mjs";

const html = readFileSync(new URL("../src/retium/static/index.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/retium/static/styles.css", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/retium/static/app.js", import.meta.url), "utf8");

test("comms-only selects the regular Feed tab and shares its PTT control", () => {
  const mode = app.slice(app.indexOf("function updateCommsMode("), app.indexOf('$("commsOnlyToggle").addEventListener'));
  assert.match(mode, /setFieldPage\("feed"\)/);
  assert.doesNotMatch(html, /id="(?:fieldRadioPage|radioPttButton)"/);
  assert.match(between('id="fieldFeedPage"', 'id="fieldOpsPage"'), /id="feedPttButton"/);
});

test("PTT returns after review is saved or discarded", () => {
  assert.match(css, /\.map-draw-controls\.is-reviewing:not\(\.hidden\) ~ \.map-actions \.ptt-button/);
  const stop = app.slice(app.indexOf("function stopMapDrawing"), app.indexOf("function addMapDrawPoint"));
  assert.match(stop, /classList\.remove\("is-reviewing"\)/);
});

function between(start, end) {
  const startIndex = html.indexOf(start);
  const endIndex = html.indexOf(end, startIndex);
  assert.notEqual(startIndex, -1, `missing ${start}`);
  assert.notEqual(endIndex, -1, `missing ${end}`);
  return html.slice(startIndex, endIndex);
}

test("Field and Command expose Tactical and keep Draw focused", () => {
  const menus = [
    between('id="commandMapRadialMenu"', 'id="commandMapContextMenu"'),
    between('id="mapRadialMenu"', 'id="mapContextMenu"'),
  ];

  for (const menu of menus) {
    assert.match(menu, /data-map-marker-palette/);
    assert.match(menu, /data-map-location-info/);
    assert.equal((menu.match(/data-map-draw="area"/g) || []).length, 1);
    assert.match(menu, /data-map-radial-page="draw"/);
    assert.match(menu, /<span>DRAW<\/span>/);
    assert.doesNotMatch(menu, /data-quick-marker="(?:car|tank|helicopter|airplane)"/);
    assert.doesNotMatch(menu, /<span>TOOLS<\/span>/);
  }
});

test("desktop context menus share compact map actions and a drawing submenu", () => {
  const menu = between('id="mapContextMenuActions"', "</template>");
  const [primary, draw] = menu.split('data-context-panel="draw"');
  for (const action of ["data-map-location-info", "data-command-position", 'data-quick-marker="waypoint"',
    'data-quick-marker="note"', "data-map-marker-palette", 'data-context-page="draw"']) assert.ok(primary.includes(action));
  assert.doesNotMatch(primary, /data-map-draw=|data-map-text|data-quick-marker="(?:casualty|road-blocked)"/);
  assert.match(draw, /^[^>]*hidden/);
  for (const action of ['data-context-page="primary"', 'data-map-draw="trace"', 'data-map-draw="arrow"',
    'data-map-draw="area"', "data-map-text"]) assert.ok(draw.includes(action));
  assert.match(app, /editor\.contextMenu\.append\(\$\("mapContextMenuActions"\)\.content\.cloneNode\(true\)\)/);
  assert.match(app, /scope !== "command"\) editor\.contextMenu\.querySelector\("\[data-command-position\]"\)\.remove/);
});

test("location info formats the clicked point for GPS, MGRS and Google Maps", () => {
  const point = mapLocationInfo({lat: -33.8569, lon: 511.2152}, mgrs);
  assert.equal(point.gps, "-33.856900, 151.215200");
  assert.equal(point.mgrs, mgrs.forward([151.2152, -33.8569], 5));
  assert.equal(point.mgrs.length, 15);
  const link = new URL(point.mapsUrl);
  assert.equal(link.origin + link.pathname, "https://www.google.com/maps/search/");
  assert.equal(link.searchParams.get("api"), "1");
  assert.equal(link.searchParams.get("query"), "-33.856900,151.215200");
  assert.equal(mapLocationInfo({lat: 0, lon: 0}).gps, "0.000000, 0.000000");
  assert.equal(mapLocationInfo({lat: 91, lon: 0}, mgrs), null);
});

test("location info measures from the device or its own Command position", () => {
  const distance = app.slice(app.indexOf("function renderMapLocationDistance("), app.indexOf("async function openMapLocationInfo("));
  const format = app.slice(app.indexOf("function formatNavigationDistance("), app.indexOf("function readIncomingAlertPreference("));
  const output = {};
  const editor = {scope: "field", location: {lat: 0, lon: 0.01}, locationInfo: {querySelector: () => output}};
  const fix = {coords: {latitude: 0, longitude: 0, approximate: true}};
  const commandMarker = {type: "marker.created", marker_type: "command-post", label: "Command position", lat: 0, lon: 0};
  const render = runInNewContext(`${format}\n${distance}\nrenderMapLocationDistance`, {
    distanceMeters, cachedLocationPosition: () => null, localIdentityHash: "me",
    commandEvents: [{...commandMarker, lon: 1, network: {sender_hash: "other"}}, {...commandMarker, network: {sender_hash: "me"}}],
  });
  render(editor, fix);
  assert.equal(output.textContent, "Straight-line distance · ≈ 1.1 km");
  render(editor);
  assert.match(output.textContent, /no current position/i);
  render({...editor, scope: "command"});
  assert.equal(output.textContent, "From Command position · 1.1 km");
  render({...editor, location: {lat: -2.5, lon: 180}}, {coords: {latitude: 2.5, longitude: 0}});
  assert.equal(output.textContent, "Straight-line distance · 20015 km");
});
