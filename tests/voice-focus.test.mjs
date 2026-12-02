import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {runInNewContext} from "node:vm";
import {openPttCapture} from "../src/retium/static/voice-focus.js";

test("the shipped RNNoise module filters live PCM across render quanta", () => {
  const model = new WebAssembly.Module(readFileSync(new URL("../src/retium/static/vendor/rnnoise/rnnoise.wasm", import.meta.url)));
  const code = readFileSync(new URL("../src/retium/static/voice-focus-worklet.js", import.meta.url), "utf8");
  const ready = [];
  let Processor;
  runInNewContext(code, {
    AudioWorkletProcessor: class { port = {postMessage: message => ready.push(message)}; },
    sampleRate: 48000,
    registerProcessor: (name, implementation) => { Processor = implementation; },
  });
  const processor = new Processor({processorOptions: {model}});
  assert.deepEqual(ready, ["ready"]);
  let samples = 0, seed = 1, rumble = 0, inputPower = 0, outputPower = 0;
  for (let quantum = 0; quantum < 750; quantum += 1) {
    const input = Float32Array.from({length: quantum % 2 ? 128 : 96}, () => {
      samples += 1;
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
      const noise = seed / 2147483648;
      rumble = rumble * 0.99 + noise * 0.01;
      return 0.18 * rumble + 0.035 * Math.sin(samples * 2 * Math.PI * 50 / 48000) + 0.003 * noise;
    });
    const output = new Float32Array(input.length);
    assert.equal(processor.process([[input]], [[output]]), true);
    assert.ok(output.every(value => Number.isFinite(value) && Math.abs(value) <= 1));
    if (quantum > 350) {
      inputPower += input.reduce((power, sample) => power + sample ** 2, 0);
      outputPower += output.reduce((power, sample) => power + sample ** 2, 0);
    }
  }
  assert.ok(outputPower > 0 && outputPower < inputPower / 2, `steady noise power ratio: ${outputPower / inputPower}`);
});

test("Voice Focus falls back to the standard microphone stream when Web Audio is unavailable", async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  let stopped = 0, fallbacks = 0;
  const stream = {getTracks: () => [{stop: () => { stopped += 1; }}]};
  Object.defineProperty(globalThis, "navigator", {configurable: true, value: {mediaDevices: {
    async getUserMedia({audio}) {
      assert.equal(audio.noiseSuppression.ideal, true);
      return stream;
    },
  }}});
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "navigator", previous);
    else delete globalThis.navigator;
  });
  const capture = await openPttCapture(true, () => { fallbacks += 1; });
  assert.equal(capture.stream, stream);
  assert.equal(fallbacks, 1);
  capture.close();
  assert.equal(stopped, 1);
});
