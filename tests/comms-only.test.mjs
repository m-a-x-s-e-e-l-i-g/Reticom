import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {commsPositionEvent, locateForTransmission} from "../src/retium/static/comms-only.js";
import {locationTime} from "../src/retium/static/location-filter.js";

test("radio reports a recent cached fix with its original time", () => {
  const fix = {latitude: 52.1, longitude: 4.31, accuracy: 16, timestamp: 1_000_000};
  const event = commsPositionEvent(fix, 1_300_000);
  assert.deepEqual(event, {type: "position.updated", lat: 52.1, lon: 4.31, accuracy: 16, created_at: 1000});
  assert.equal(locationTime({...event, network: {received_at: 1300}}), 1000);
});

test("radio defaults to voice only for absent, expired, future or invalid fixes", () => {
  const fix = {latitude: 52.1, longitude: 4.31, accuracy: 16, timestamp: 1_000_000};
  assert.equal(commsPositionEvent(null, 1_100_000), null);
  assert.equal(commsPositionEvent(fix, 1_300_001), null);
  assert.equal(commsPositionEvent(fix, 999_999), null);
  assert.equal(commsPositionEvent({...fix, accuracy: null}, 1_100_000), null);
  assert.equal(commsPositionEvent({...fix, longitude: 999}, 1_100_000), null);
});

test("a transmission reuses a recent fix or asks once for a bounded fresh fix", async () => {
  const now = Date.now();
  const fix = {latitude: 52.1, longitude: 4.31, accuracy: 16, timestamp: now};
  let requests = 0;
  const gps = {getCurrentPosition(ok, fail, options) {
    requests++;
    assert.equal(options.timeout, 12_000);
    ok({coords: fix, timestamp: now});
  }};
  assert.deepEqual(await locateForTransmission(fix, gps, true), commsPositionEvent(fix));
  assert.equal(await locateForTransmission(fix, gps, false), null);
  assert.equal(requests, 0);
  assert.deepEqual(await locateForTransmission(null, gps, true), commsPositionEvent(fix));
  assert.equal(requests, 1);
  assert.equal(await locateForTransmission(null, {getCurrentPosition: (_, fail) => fail()}, true), null);
});

test("PTT shares once after an accepted team clip or live acknowledgement", async () => {
  const app = readFileSync(new URL("../src/retium/static/app.js", import.meta.url), "utf8");
  const deliver = app.slice(app.indexOf("async function deliverPtt()"), app.indexOf('document.querySelectorAll(".ptt-button").forEach', app.indexOf("async function deliverPtt()")));
  const ack = app.slice(app.indexOf("function handleLiveVoiceMessage("), app.indexOf("\n}", app.indexOf("function handleLiveVoiceMessage(")) + 2);
  const shared = [];
  const context = {
    commsOnly: true, commsSession: 1, fieldTeamDestination: "team", commsLivePositions: new Map(),
    liveVoiceSocket: {readyState: 1, send() {}}, WebSocket: {OPEN: 1}, Blob, performance,
    setTimeout: () => 1, clearTimeout() {}, releasePttStream() {}, setPttState() {}, toast() {},
    applyQueuedFieldEvent() {}, showDelivery() {}, refreshFeed() {}, refreshPrivateChat() {},
    sendCommsPosition: destination => shared.push(destination),
    fetch: async () => ({ok: true, json: async () => ({delivery: {status: "queued"}})}),
  };
  runInNewContext(deliver + "\n" + ack, context);
  async function transmit(mode, send = true, recipient = null) {
    Object.assign(context, {pttRecorder: {}, pttMode: mode, pttLiveStreamId: "stream", pttPrivateRecipient: recipient,
      pttStartedAt: performance.now(), pttShouldSend: send, pttChunks: ["audio"], pttLiveFailed: false, pttLiveSendChain: Promise.resolve()});
    await context.deliverPtt();
  }
  const confirm = canceled => context.handleLiveVoiceMessage({data: JSON.stringify({type: "live.ended", stream_id: "stream", canceled})});
  await transmit("recorded", false);
  await transmit("recorded", true, "private-peer");
  await transmit("live"); confirm(true);
  assert.deepEqual(shared, []);
  await transmit("recorded");
  await transmit("live");
  assert.deepEqual(shared, ["team"]);
  confirm(false); confirm(false);
  assert.deepEqual(shared, ["team", "team"]);
});
