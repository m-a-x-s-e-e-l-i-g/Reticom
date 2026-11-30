import test from "node:test";
import assert from "node:assert/strict";
import mgrs from "../src/retium/static/vendor/geographiclib-mgrs/index.mjs";
import {searchMap} from "../src/retium/static/map-search.js";

test("map search decodes GPS and MGRS locally and rejects invalid coordinates", async () => {
  const options = {fetch: () => assert.fail("Coordinate lookups must stay local"), loadMgrs: async () => mgrs};
  assert.deepEqual((await searchMap("35.9, 14.51", options)).coordinate.coordinates, [14.51, 35.9]);
  const {coordinate} = await searchMap("33S VV 54992 72477", options);
  assert.ok(coordinate.coordinates[0] > 14 && coordinate.coordinates[0] < 15);
  assert.ok(coordinate.coordinates[1] > 35 && coordinate.coordinates[1] < 36);
  await assert.rejects(searchMap("95, 14.51", options), /valid latitude/);
});
