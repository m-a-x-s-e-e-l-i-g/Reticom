import assert from "node:assert/strict";
import test from "node:test";

import {createOperatorMapFocus, latestOperatorMapTarget, mapClickTarget, mapTargetCapabilities} from "../src/retium/static/map-target.js";

test("field waypoints offer both navigation modes but no chat", () => {
  assert.deepEqual(mapTargetCapabilities({role: "field", kind: "marker", markerType: "waypoint"}), {
    navigate: true,
    follow: false,
    privateChat: false,
    targetKind: "waypoint",
  });
});

test("another field operator offers navigation and private chat", () => {
  assert.deepEqual(mapTargetCapabilities({
    role: "field",
    kind: "operator",
    senderHash: "peer",
    localIdentityHash: "self",
  }), {
    navigate: true,
    follow: true,
    privateChat: true,
    targetKind: "operator",
  });
});

test("own operator marker offers neither private chat nor follow", () => {
  const capabilities = mapTargetCapabilities({
    role: "field",
    kind: "operator",
    senderHash: "self",
    localIdentityHash: "self",
  });
  assert.equal(capabilities.privateChat, false);
  assert.equal(capabilities.follow, false);
});

test("Command can navigate to and follow an operator", () => {
  const capabilities = mapTargetCapabilities({
    role: "gateway", kind: "operator", senderHash: "peer", localIdentityHash: "self",
  });
  assert.equal(capabilities.navigate, true);
  assert.equal(capabilities.follow, true);
});

test("operator direct navigation follows the latest verified displayed fix", () => {
  assert.deepEqual(latestOperatorMapTarget([
    {type: "position.updated", callsign: "VIPER", lat: 52.1, lon: 4.3, created_at: 300, network: {sender_hash: "peer"}},
  ], "peer"), {
    target: [4.3, 52.1],
    label: "VIPER",
    observedAt: 300,
  });
});

test("a shared route above an operator yields the click to the operator", () => {
  const route = {properties: {kind: "shared-navigation-target"}};
  const operator = {properties: {kind: "operator"}};
  const marker = {properties: {kind: "marker"}};
  assert.equal(mapClickTarget([route, operator]), operator);
  assert.equal(mapClickTarget([route, marker]), route);
  assert.equal(mapClickTarget([marker, operator]), marker);
});

test("map focus follows the selected operator and pauses on a drag", () => {
  const listeners = new Map(), centers = [], popupPoints = [];
  let center = {lng: 4.3, lat: 52.1}, close, click;
  const map = {
    getCenter: () => center, isMoving: () => false,
    jumpTo({center: point}) { centers.push(point); center = {lng: point[0], lat: point[1]}; },
    on: (event, fn) => listeners.set(event, fn),
    off: event => listeners.delete(event),
  };
  const popup = {once: (event, fn) => { close = fn; }, setLngLat: point => popupPoints.push(point)};
  const button = {addEventListener: (event, fn) => { click = fn; }};
  const timestamp = {};
  const focus = createOperatorMapFocus(map, popup, button, timestamp, "selected", [4.3, 52.1]);
  const report = (lon, sender_hash) => ({type: "position.updated", lon, lat: 52.1, callsign: "VALYA",
    created_at: Math.floor(Date.now() / 1000), network: {sender_hash}});
  click();
  assert.equal(button.textContent, "Pause follow");
  focus.update([report(4.5, "other"), report(4.4, "selected")]);
  assert.deepEqual(centers, [[4.4, 52.1]]);
  assert.equal(timestamp.textContent, "Position updated just now");

  listeners.get("dragstart")();
  focus.update([report(4.6, "selected")]);
  assert.deepEqual(popupPoints.at(-1), [4.6, 52.1]);
  assert.equal(focus.following, false);
  assert.equal(centers.length, 1);
  assert.equal(button.textContent, "Follow");
  click();
  assert.deepEqual(centers.at(-1), [4.6, 52.1]);

  close();
  assert.equal(listeners.size, 0);
});
