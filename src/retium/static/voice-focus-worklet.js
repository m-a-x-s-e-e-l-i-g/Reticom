class VoiceFocusProcessor extends AudioWorkletProcessor {
  constructor({processorOptions: {model}}) {
    super();
    if (sampleRate !== 48000) throw new Error("RNNoise requires 48 kHz audio");
    let wasm;
    wasm = new WebAssembly.Instance(model, {env: {
      emscripten_memcpy_big(destination, source, length) {
        new Uint8Array(wasm.memory.buffer).copyWithin(destination, source, source + length);
        return destination;
      },
      emscripten_resize_heap() { return 0; },
      __assert_fail() { throw new Error("RNNoise assertion failed"); },
    }}).exports;
    wasm.emscripten_stack_init();
    wasm.__wasm_call_ctors();
    this.wasm = wasm;
    this.state = wasm.rnnoise_create(0);
    const frameSize = wasm.rnnoise_get_frame_size();
    this.inputPointer = wasm.malloc(frameSize * Float32Array.BYTES_PER_ELEMENT);
    this.outputPointer = wasm.malloc(frameSize * Float32Array.BYTES_PER_ELEMENT);
    if (!this.state || !this.inputPointer || !this.outputPointer) throw new Error("RNNoise allocation failed");
    this.input = new Float32Array(wasm.memory.buffer, this.inputPointer, frameSize);
    this.output = new Float32Array(wasm.memory.buffer, this.outputPointer, frameSize);
    this.output.fill(0);
    this.offset = 0;
    this.port.postMessage("ready");
  }

  process(inputs, outputs) {
    const input = inputs[0]?.[0], output = outputs[0]?.[0];
    if (!input || !output) return true;
    // Queue one RNNoise frame so render quanta can cross frame boundaries without dropping samples.
    for (let index = 0; index < output.length; index += 1) {
      const sample = this.output[this.offset] / 32768;
      output[index] = Math.max(-1, Math.min(1, sample));
      this.input[this.offset] = input[index] * 32768;
      this.offset += 1;
      if (this.offset === this.input.length) {
        this.wasm.rnnoise_process_frame(this.state, this.outputPointer, this.inputPointer);
        this.offset = 0;
      }
    }
    return true;
  }
}

registerProcessor("reticom-voice-focus", VoiceFocusProcessor);
