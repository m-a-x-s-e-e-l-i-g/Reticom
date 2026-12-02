import test from "node:test";
import assert from "node:assert/strict";
import {createFieldBack} from "../src/retium/static/field-back.js";

test("Field Back closes the visible view before stepping through visited tabs", () => {
  let page = "map", commsOnly = false;
  const controls = new Map(), closed = [];
  function show(selector, name) {
    controls.set(selector, {getClientRects: () => [1], click() {
      closed.push(name);
      controls.delete(selector);
    }});
  }
  const doc = {
    querySelector(selector) {
      return controls.get(selector) || (selector.startsWith("[data-field-page]") ? {dataset: {fieldPage: page}} : null);
    },
    getElementById: () => ({getClientRects: () => [1]}),
    body: {classList: {contains: () => commsOnly}},
  };
  const back = createFieldBack(doc, next => { page = next; }, () => false);
  back.visit("feed");
  back.visit("ops");
  back.visit("ops");
  show("#userSettingsPanel #closeUserSettings", "settings");
  show("dialog[open] [data-back]", "3D");
  show("dialog[open] .terrain-report-wheel:not(.hidden) [data-close-map-radial]", "3D report wheel");
  show("dialog[open] .map-marker-palette:not(.hidden) [data-close-map-radial]", "3D report types");
  show("dialog[open] .map-report-composer:not(.hidden) [data-report-cancel]", "3D report draft");
  show("dialog[open] .cesium-credit-lightbox-close", "3D attribution");
  for (let i = 0; i < 6; i++) assert.equal(back.goBack(), true);
  assert.deepEqual(closed, ["3D attribution", "3D report draft", "3D report types", "3D report wheel", "3D", "settings"]);
  assert.equal(page, "ops");
  commsOnly = true;
  assert.equal(back.goBack(), false);
  assert.equal(page, "ops");
  commsOnly = false;
  assert.equal(back.goBack(), true);
  assert.equal(page, "feed");
  assert.equal(back.goBack(), true);
  assert.equal(page, "map");
  assert.equal(back.goBack(), false);
});
