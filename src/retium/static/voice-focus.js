const WORKLET_URL = new URL("./voice-focus-worklet.js?v=20261202-1", import.meta.url);
const MODEL_URL = new URL("./vendor/rnnoise/rnnoise.wasm", import.meta.url);
const STARTUP_LIMIT_MS = 750;
const INPUT_CONSTRAINTS = {
  channelCount: {ideal: 1},
  echoCancellation: {ideal: true},
  autoGainControl: {ideal: true},
};

let modelPromise;

function loadModel() {
  modelPromise ||= fetch(MODEL_URL, {signal: AbortSignal.timeout(3000)}).then(async response => {
    if (!response.ok) throw new Error("RNNoise model unavailable");
    return WebAssembly.compile(await response.arrayBuffer());
  }).catch(error => {
    modelPromise = null;
    throw error;
  });
  return modelPromise;
}

async function microphone(noiseSuppression) {
  try {
    return await navigator.mediaDevices.getUserMedia({audio: {...INPUT_CONSTRAINTS, noiseSuppression: {ideal: noiseSuppression}}});
  } catch (error) {
    if (!["OverconstrainedError", "ConstraintNotSatisfiedError", "TypeError"].includes(error.name)) throw error;
    return navigator.mediaDevices.getUserMedia({audio: true});
  }
}

async function prepareFocus() {
  let context, node, destination, timer;
  const close = () => {
    destination?.stream.getTracks().forEach(track => track.stop());
    node?.port.close();
    if (context && context.state !== "closed") void context.close().catch(() => {});
  };
  try {
    context = new AudioContext({sampleRate: 48000});
    destination = new MediaStreamAudioDestinationNode(context, {channelCount: 1});
    const ready = Promise.all([loadModel(), context.audioWorklet.addModule(WORKLET_URL), context.resume()]).then(([model]) => {
      if (context.state !== "running") throw new Error("Voice Focus audio is suspended");
      node = new AudioWorkletNode(context, "reticom-voice-focus", {
        channelCount: 1, channelCountMode: "explicit", outputChannelCount: [1], processorOptions: {model},
      });
      return new Promise((resolve, reject) => {
        node.port.onmessage = ({data}) => { if (data === "ready") resolve(); };
        node.onprocessorerror = reject;
      });
    });
    await Promise.race([ready, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("Voice Focus startup timed out")), STARTUP_LIMIT_MS);
    })]);
    return {context, node, destination, close};
  } catch {
    close();
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function openPttCapture(voiceFocus, onFallback = () => {}) {
  const useFocus = voiceFocus && typeof AudioContext === "function" && typeof AudioWorkletNode === "function"
    && typeof MediaStreamAudioDestinationNode === "function";
  const pendingFocus = useFocus ? prepareFocus() : null;
  let mic;
  try {
    mic = await microphone(!useFocus);
  } catch (error) {
    void pendingFocus?.then(focus => focus?.close());
    throw error;
  }
  const focus = await pendingFocus;
  const restoreNoiseSuppression = () => {
    void mic.getAudioTracks()[0]?.applyConstraints?.({...INPUT_CONSTRAINTS, noiseSuppression: {ideal: true}}).catch(() => {});
  };
  const closeMic = () => mic.getTracks().forEach(track => track.stop());
  if (focus) {
    const {context, node, destination, close} = focus;
    try {
      const source = context.createMediaStreamSource(mic);
      source.connect(node).connect(destination);
      node.onprocessorerror = () => {
        node.onprocessorerror = null;
        source.disconnect(node);
        node.disconnect();
        source.connect(destination);
        restoreNoiseSuppression();
        onFallback();
      };
      return {stream: destination.stream, close() {
        closeMic();
        close();
      }};
    } catch { close(); }
  }
  if (useFocus) restoreNoiseSuppression();
  if (voiceFocus) onFallback();
  return {stream: mic, close: closeMic};
}
