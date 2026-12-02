import {addThreeDControl, closeThreeD, SATELLITE_TILE_URL} from "./three-d.js?v=20261202-14";
import {createFieldBack} from "./field-back.js?v=20261202-13";
import {markerTrail, markerTrailLayer} from "./marker-trail.js";
import {createMapFiles} from "./map-files.js";
import {startPointMove, movingMapPoint, cancelPointMove} from "./move-point.js";
import {addMarkerImages, markerSymbolCanvas, markerSymbolLayout, UNIT_MARKER_TYPES} from "./marker-symbols.js";
import {connectivityState} from "./connectivity.js?v=20260905-1";
import {isHardwarePttKeyboardEvent} from "./ptt-input.js?v=20260916-1";
import {openPttCapture} from "./voice-focus.js?v=20261202-1";
import {locateForTransmission} from "./comms-only.js?v=20261130-1";
import {createCommandWorkspace} from "./command-workspace.js?v=20260908-2";
let commandCanvas = null;
import {calculateDeviceRoute, initOfflineRoutingSettings, ROUTING_MODE_KEY} from "./offline-routing.js?v=20261130-1";
const offlineRoutingSettings = initOfflineRoutingSettings();
import {hikingMapStyle, recenterOnFix, roadAndPathLayers, preferredMapStyle, nextMapStyle, satelliteWithTrails, MAP_STYLES, updateMapStyleControl, HIKING_RELIEF} from "./outdoor-map.js?v=20261125-2";
import {createIntelPacks} from "./intel-packs.js?v=20261202-17";
import {createSharedNavigation, navigationSharePayload} from "./shared-navigation.js?v=20261126-1";
import {HeadingTracker, HeadingOverlay, HeadingConnection} from "./live-heading.js?v=20261130-1";
import {reportDraft, reportComposerHtml} from "./map-reports.js?v=20261201-1";
import {reportProperties} from "./marker-catalog.js?v=20261201-1";
import {drawingFeatures, validDrawingArea, addDrawingDecorationLayers, drawingReviewHtml} from "./map-drawings.js?v=20261202-13";
import {teamApiUrl, teamPageUrl} from "./command-teams.js?v=20260908-2";
import {initContinuitySettings} from "./continuity-settings.js?v=20260905-1";
import {initMembershipSettings, membershipRequestLabel} from "./membership-settings.js?v=20261125-1";
import {displayPositionSeries, distanceMeters, locationTime, positionUpdateLabel, MAX_AUTOMATIC_ACCURACY_METERS} from "./location-filter.js?v=20261130-1";
import {nextWaypointLabel, numberedWaypointSequence, withDisplayWaypointLabels} from "./map-labels.js?v=20261126-2";
import {formatMapBytes, packProgress, tileCountForBounds} from "./map-offline.js?v=20260903-1";
import {mapMessageReadStorageKey, mapOverlayMessages, parseReadMessageIds, shouldDismissMapMessage} from "./map-message-read.js?v=20260903-2";
import {captureMapCamera, hasAddedMapMarker, mapMarkerIds, restoreMapCamera, shouldInitiallyFrameMap} from "./map-view.js?v=20260903-3";
import {mapLocationInfo} from "./map-location-info.js?v=20261125-1";
import {initMapSearch} from "./map-search.js?v=20261130-2";
import {createOperatorMapFocus, latestOperatorMapTarget, mapClickTarget, mapTargetCapabilities} from "./map-target.js?v=20261202-1";
import {compassCardinal, compassTargetIndicator, compassTicks, normalizeHeading} from "./compass-tape.js?v=20260903-2";
import {bearingRayEndPixel, bearingRayFeature} from "./bearing-ray.js?v=20260903-1";
import {
  calculatedRouteUrl,
  formatRouteDuration,
  parseCalculatedRoute,
  routeInstruction,
  routeNeedsRefresh,
} from "./route-navigation.js?v=20260909-7";
import {
  automaticReportOrigin,
  activeAutomaticReports,
  buildAutomaticReportFeatures,
  parseAutomaticReport,
} from "./automatic-reports.js?v=20261201-1";
import {resolveReportLandmark, onLandmarkResolved} from "./report-landmarks.js?v=20260908-2";
import {
  TACTICAL_MARKER_TYPES,
  tacticalMarker,
  tacticalMarkerGroups,
} from "./marker-catalog.js?v=20261201-1";

const $ = (id) => document.getElementById(id);
const apiUrl = (url) => teamApiUrl(url, location.href);
const fetch = (url, options) => globalThis.fetch(apiUrl(url), options);
const nativeComms = typeof window.RetiumAndroid?.setCommsOnly === "function" ? window.RetiumAndroid : null;
let commsOnly = nativeComms?.isCommsOnly() === true;
const intelPacks = createIntelPacks({paused: commsOnly, button: $("intelPacksToggle"), panel: $("intelPacksPanel"), sources: $("layerDataSources"), navigateToTaxi, openSources() {
  if ($("userSettingsPanel").classList.contains("hidden")) $("userSettingsToggle").click();
  $("layerDataSources").open = true;
  $("layerDataSources").querySelector("summary").focus();
}, fetchImpl: fetch, getMapStyle: () => mapStyleMode, setMapStyle: mode => toggleMapStyle(mode)});
const mapFiles = createMapFiles($("intelPacksPanel"), fetch, apiUrl, commsOnly);
let commandWorkspace = false;
const commandDisplay = () => commandWorkspace || role === "gateway";
const selectedCommandTeam = new URL(location.href).searchParams.get("team") || "default";
const commandOverview = selectedCommandTeam === "none";
const commandAllTeams = selectedCommandTeam === "all";
let role = null;
let qrStream = null;
let qrScanTimer = null;
let operationalMap = null;
let overviewMap = null;
let mapReady = null;
let lastFieldMapSignature = "";
let commandMapHasFramedData = false;
let fieldMapHasRendered = false;
let fieldMapMarkerIds = new Set();
let mapStyleMode = readMapStylePreference();
let mapStyleSwitching = false;
let mapGridEnabled = readMapGridPreference();
let offlineMapPollTimer = null;
let offlineMapMaxTiles = 2500;
let mgrsLibraryPromise = null;
let currentTeamModules = [];
let currentEveryoneAdmin = false;
let currentTeamAdmin = false;
let currentTeamHosted = false;
let currentTeamJoinCode = "";
let tasksLoading = false;
let currentUser = {callsign: "FIELD-1", icon: "dot", color: "moss"};
let selectedUserIcon = "dot";
let selectedUserColor = "moss";
let fieldMap = null;
let fieldMapReady = null;
let startingFieldMap = null;
let mapMarkerClass = null;
let mapPopupClass = null;
const waypointMarkersByMap = new WeakMap();
const mapFeaturePopups = new WeakMap();
const operatorFocusByMap = new WeakMap();
let fieldMapOnline = false;
let fieldFeedOnline = false;
let fieldTeamDestination = "";
let commandEvents = [];
let fieldEvents = [];
const pointingTracker = new HeadingTracker();
let commandPointing = null, fieldPointing = null, pointingSample = null;
const headingPreference = "reticom-share-facing-direction";
let fieldOperators = new Map();
let operatorStatusSnapshot = null;
let operatorStatusDestination = null;
let sentOperatorStatus = "";
let displayedLocalOperatorStatus = "";
let privateMessages = [];
let activePrivatePeer = null;
let privateChatLoading = false;
let readMapMessageIds = new Set();
let readMapMessageDestination = null;
let mapMessageSwipe = null;
let suppressMapMessageClickUntil = 0;
let commandMapEditor = null;
let fieldMapEditor = null;
let movementWatchId = null;
let movementLastSent = null;
let movementPendingRelocation = null;
let movementSendPending = false;
let nativeMovementTracking = false;
let automaticLocationEnabled = readAutomaticLocationPreference();
let waypointNavigation = null;
let waypointNavigationWatchId = null;
let waypointArrivalReportPending = false;
const sharedNavigation = createSharedNavigation({
  fetchImpl: globalThis.fetch.bind(globalThis), urlFor: apiUrl,
  getIdentity: () => localIdentityHash, getRole: () => role,
  onFollow: followSharedNavigation,
  onStopSharing: stopNavigationSharing,
  onPlans: synchronizeSharedNavigation, toast,
});
let lastCompassHeading = null;
let nativeCompassUpdatedAt = 0;
let fieldBearingOrigin = null;
let fieldBearingFrame = null;
let fieldBearingHasData = false;
let fieldCompassMapTargets = [];
let feedLoading = false;
let pttRecorder = null;
let pttCapture = null;
let pttStarting = false;
let pttFinishing = false;
let pttChunks = [];
let pttStartedAt = 0;
let pttButton = null;
let pttHoldActive = false;
let pttStopTimer = null;
let pttShouldSend = true;
let pttGesture = null;
let pttCancelArmed = false;
let pttMode = "recorded";
let pttLiveStreamId = null;
let pttLiveFailed = false;
let pttLiveSendChain = Promise.resolve();
let pttPrivateRecipient = null;
let hardwarePttActive = false;
let leaveArmed = false;
let localIdentityHash = "";
let teamOperational = false;
let fieldQueuedEvents = 0;
let localMapWatchId = null;
let localMapPosition = null;
let localMapPositionHasCentered = false;
const nativeLocation = typeof window.RetiumAndroid?.setLocationDemand === "function" ? window.RetiumAndroid : null;
let commsSession = 0;
let pageBeforeComms = null;
const commsLivePositions = new Map();
let nativeLocationJoined = false;
let nativeLocateRequest = null;
let nativeLocateId = Date.now();
let liveVoiceSocket = null;
let liveVoiceReady = false;
let liveVoiceReconnectTimer = null;
let incomingLiveVoice = null;
let incomingRecordedClipId = null;
let incomingFeedInitialized = false;
let incomingAudioReady = false;
let incomingAudioUnlock = null;
let incomingAudioUnlockGeneration = 0;
let activeIncomingAudio = null;
let activeIncomingCue = null;
let incomingCuePlaying = false;
let incomingTtsSpeaking = false;
let incomingAlertQueue = Promise.resolve();
let activeVoicePlayer = null;
let nativeTtsSequence = 0;
let ttsVoicesLoaded = false;
const seenIncomingEventIds = new Set();
const nativeTtsWaiters = new Map();
const voicePlayerStates = new WeakMap();
const voiceAssetCache = new Map();
const voiceTranscriptCache = new Map();
const voiceTranscriptRequests = new Set();
let incomingAlertsEnabled = readIncomingAlertPreference();
const INCOMING_MESSAGE_CUE_URL = "/audio/incoming-transmission-start.ogg";
const INCOMING_MESSAGE_END_CUE_URL = "/audio/incomming-transmission-end.ogg";
const SPEECH_READY_TIMEOUT_MS = 2500;
const VOICE_READY_TIMEOUT_MS = 15000;
const VOICE_WAVEFORM_BARS = 36;
const LIVE_VOICE_HEADER_BYTES = 20;
const incomingCuePreloads = [INCOMING_MESSAGE_CUE_URL, INCOMING_MESSAGE_END_CUE_URL].map((source) => {
  const audio = new Audio(source);
  audio.preload = "auto";
  return audio;
});
const MAPLIBRE_URL = "/vendor/maplibre-gl/maplibre-gl.mjs?v=6.6.0";
const MAP_START_TIMEOUT_MS = 8000;
const MGRS_URL = "/vendor/geographiclib-mgrs/index.mjs?v=1.0.5";
const OFFLINE_VECTOR_TILE_URL = `${location.origin}/api/map/tiles/{z}/{x}/{y}.pbf`;
const OFFLINE_VECTOR_MAX_ZOOM = 14;
const OFFLINE_GLYPH_URL = `${location.origin}/api/map/fonts/{fontstack}/{range}.pbf`;
const OPERATOR_GLYPHS = {
  dot: "●", diamond: "◆", triangle: "▲", square: "■", cross: "✚", hex: "⬢",
  star: "★", target: "◎", arrow: "➤", chevron: "⟫", bolt: "ϟ", beacon: "◉",
};
const OPERATOR_COLORS = {
  moss: "#82936f", amber: "#a48d61", rust: "#9a6552",
  steel: "#66818c", teal: "#5f887e", plum: "#806d84",
};
const SYMBOL_MARKER_TYPES = ["text", ...UNIT_MARKER_TYPES, ...TACTICAL_MARKER_TYPES];
const ACTIVE_TRACK_MAX_AGE_SECONDS = 10 * 60;
const TRACK_HISTORY_SECONDS = 30 * 60;
const TRACK_MAX_POINTS = 48;
const AUTOMATIC_REPORT_TRANSCRIPT_LOOKBACK_SECONDS = 12 * 3600;
const WAYPOINT_ARRIVAL_RADIUS_METERS = 35;
const WAYPOINT_MAX_ARRIVAL_ACCURACY_METERS = 75;

function operatorGlyph(icon) {
  return OPERATOR_GLYPHS[icon] || OPERATOR_GLYPHS.dot;
}

function operatorColor(color) {
  return OPERATOR_COLORS[color] || OPERATOR_COLORS.moss;
}

function bearingDegrees(origin, destination) {
  const lat1 = origin[1] * Math.PI / 180;
  const lat2 = destination[1] * Math.PI / 180;
  const deltaLon = (destination[0] - origin[0]) * Math.PI / 180;
  const y = Math.sin(deltaLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(deltaLon);
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}

function cardinalBearing(degrees) {
  const points = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  return points[Math.round(degrees / 45) % points.length];
}

function formatNavigationDistance(metres) {
  return metres >= 1000 ? `${(metres / 1000).toFixed(metres >= 10000 ? 0 : 1)} KM` : `${Math.max(0, Math.round(metres))} M`;
}

function readIncomingAlertPreference() {
  try {
    return localStorage.getItem("retium.incomingAlerts") !== "off";
  } catch {
    return true;
  }
}

function saveIncomingAlertPreference(enabled) {
  try {
    localStorage.setItem("retium.incomingAlerts", enabled ? "on" : "off");
  } catch {
    // Private browsing can disable storage; the current session still works.
  }
  window.RetiumAndroid?.setIncomingAlertsEnabled?.(enabled);
}

function loadReadMapMessages(destination) {
  readMapMessageDestination = destination;
  try {
    const stored = JSON.parse(localStorage.getItem(mapMessageReadStorageKey(destination)) || "[]");
    readMapMessageIds = new Set(parseReadMessageIds(stored));
  } catch {
    readMapMessageIds = new Set();
  }
}

function saveReadMapMessages() {
  try {
    localStorage.setItem(mapMessageReadStorageKey(readMapMessageDestination), JSON.stringify(parseReadMessageIds([...readMapMessageIds])));
  } catch {
    // The current session still behaves correctly when persistent storage is unavailable.
  }
}

function readMapStylePreference() {
  try {
    const mode = localStorage.getItem("retium.mapStyle");
    return preferredMapStyle(mode, navigator.onLine);
  } catch {
    return "hiking";
  }
}

function saveMapStylePreference(mode) {
  try {
    localStorage.setItem("retium.mapStyle", mode);
  } catch {
    // The selected map still remains active for this session.
  }
}

function readMapGridPreference() {
  try {
    return localStorage.getItem("retium.mapGrid") !== "off";
  } catch {
    return true;
  }
}

function saveMapGridPreference(enabled) {
  mapGridEnabled = enabled;
  try {
    localStorage.setItem("retium.mapGrid", enabled ? "on" : "off");
  } catch {
    // The selected grid state still remains active for this session.
  }
}

function readAutomaticLocationPreference() {
  try {
    if (window.RetiumAndroid?.isAutomaticLocationEnabled) {
      return Boolean(window.RetiumAndroid.isAutomaticLocationEnabled());
    }
    return localStorage.getItem("retium.automaticLocation") !== "off";
  } catch {
    return true;
  }
}

function saveAutomaticLocationPreference(enabled) {
  automaticLocationEnabled = enabled;
  try {
    localStorage.setItem("retium.automaticLocation", enabled ? "on" : "off");
  } catch {
    // The current session can still track without persistent browser storage.
  }
  window.RetiumAndroid?.setAutomaticLocationEnabled?.(enabled);
}

function readFieldEventCache(destination) {
  if (!destination) return [];
  try {
    const events = JSON.parse(localStorage.getItem(`retium.fieldEvents.${destination}`) || "[]");
    return withDisplayWaypointLabels(Array.isArray(events) ? events : []);
  } catch {
    return [];
  }
}

function saveFieldEventCache(destination, events) {
  if (!destination) return;
  try {
    localStorage.setItem(`retium.fieldEvents.${destination}`, JSON.stringify(events));
  } catch {
    // Live Reticulum data still works when browser storage is unavailable.
  }
}

function mapStyleDefinition(mode = mapStyleMode) {
  if (mode === "hiking" || mode === "hiking-light") return hikingMapStyle(mapStyleDefinition("dark"), {
    daylight: mode === "hiking-light",
    terrainTiles: `${location.origin}/api/intel-packs/elevation/tiles/{z}/{x}/{y}.png?relief=true`,
  });
  if (mode === "dark") {
    return {
      version: 8,
      glyphs: OFFLINE_GLYPH_URL,
      sources: {
        offline: {
          type: "vector",
          tiles: [OFFLINE_VECTOR_TILE_URL],
          minzoom: 0,
          maxzoom: OFFLINE_VECTOR_MAX_ZOOM,
          attribution: "OpenFreeMap © OpenMapTiles · Data © OpenStreetMap contributors",
        },
      },
      layers: [
        {id: "offline-background", type: "background", paint: {"background-color": "#0b0f0c"}},
        {id: "offline-landcover", type: "fill", source: "offline", "source-layer": "landcover", paint: {"fill-color": "#151b15", "fill-opacity": 0.86}},
        {id: "offline-landuse", type: "fill", source: "offline", "source-layer": "landuse", paint: {"fill-color": "#121712", "fill-opacity": 0.72}},
        {id: "offline-park", type: "fill", source: "offline", "source-layer": "park", paint: {"fill-color": "#182018", "fill-opacity": 0.9}},
        {id: "offline-water", type: "fill", source: "offline", "source-layer": "water", paint: {"fill-color": "#0c1719"}},
        {id: "offline-waterway", type: "line", source: "offline", "source-layer": "waterway", paint: {"line-color": "#1b3134", "line-width": ["interpolate", ["linear"], ["zoom"], 7, 0.4, 14, 1.5]}},
        {id: "offline-buildings", type: "fill", source: "offline", "source-layer": "building", minzoom: 12, paint: {"fill-color": "#222620", "fill-outline-color": "#30342c", "fill-opacity": 0.9}},
        ...roadAndPathLayers(),
        {id: "offline-boundaries", type: "line", source: "offline", "source-layer": "boundary", paint: {"line-color": "#5f6257", "line-opacity": 0.52, "line-dasharray": [3, 2], "line-width": 0.8}},
        {
          id: "offline-road-labels", type: "symbol", source: "offline", "source-layer": "transportation_name", minzoom: 12,
          layout: {"symbol-placement": "line", "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-size": 10, "text-letter-spacing": 0.03},
          paint: {"text-color": "#858a7e", "text-halo-color": "#0b0f0c", "text-halo-width": 1.25},
        },
        {
          id: "offline-place-labels", type: "symbol", source: "offline", "source-layer": "place",
          layout: {"text-field": ["coalesce", ["get", "name:latin"], ["get", "name"]], "text-font": ["Noto Sans Regular"], "text-size": ["interpolate", ["linear"], ["zoom"], 4, 10, 12, 13], "text-letter-spacing": 0.04, "text-max-width": 8},
          paint: {"text-color": "#9b9f91", "text-halo-color": "#0b0f0c", "text-halo-width": 1.4},
        },
      ],
    };
  }
  return satelliteWithTrails({
    version: 8,
    glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
    sources: {
      satellite: {
        type: "raster",
        tiles: [SATELLITE_TILE_URL],
        tileSize: 256,
        maxzoom: 19,
        attribution: "Imagery © Esri",
      },
    },
    layers: [{
      id: "satellite-base",
      type: "raster",
      source: "satellite",
      paint: {
        "raster-brightness-max": 0.68,
        "raster-contrast": 0.14,
        "raster-saturation": -0.16,
        "raster-fade-duration": 0,
      },
    }],
  }, hikingMapStyle(mapStyleDefinition("dark")), {hybrid: mode === "satellite-hybrid"});
}

function updateMapStyleUi() {
  const online = navigator.onLine;
  updateMapStyleControl($("commandMapStyleToggle"), $("commandMapCredit"), mapStyleMode, {online});
  updateMapStyleControl($("fieldMapStyleToggle"), $("fieldMapCredit"), mapStyleMode, {compact: true, online});
}

function updateMapGridUi() {
  const button = $("mapGridSettingsToggle");
  const state = $("mapGridSettingsState");
  if (button) {
    button.textContent = mapGridEnabled ? "TURN OFF" : "TURN ON";
    button.setAttribute("aria-pressed", String(mapGridEnabled));
    button.setAttribute("aria-label", mapGridEnabled ? "Hide MGRS grid" : "Show MGRS grid");
  }
  if (state) state.textContent = mapGridEnabled ? "GRID ON" : "GRID OFF";
  $("commandGridReference")?.classList.toggle("hidden", !mapGridEnabled);
  $("fieldGridReference")?.classList.remove("hidden");
}

function updateIncomingAlertsUi() {
  const button = $("incomingAlertsToggle");
  if (!button) return;
  const ready = incomingAlertsEnabled && incomingAudioReady;
  const playingVoice = ready && activeIncomingAudio && !activeIncomingAudio.paused;
  const playingCue = ready && incomingCuePlaying;
  const readingMessage = ready && incomingTtsSpeaking;
  button.classList.toggle("ready", ready);
  button.classList.toggle("muted", !incomingAlertsEnabled);
  button.setAttribute("aria-pressed", String(ready));
  $("incomingAlertsLabel").textContent = !incomingAlertsEnabled ? "ALERTS OFF" : playingVoice ? "VOICE PLAYING" : playingCue ? "MESSAGE ALERT" : readingMessage ? "READING MESSAGE" : ready ? "ALERTS ON" : "ARM ALERTS";
  const description = !incomingAlertsEnabled
    ? "Incoming text to speech and voice autoplay are muted"
    : playingVoice
      ? "Playing incoming Reticulum voice broadcast"
    : playingCue
      ? "Playing incoming message radio cue"
    : readingMessage
      ? "Reading incoming Reticulum text message"
    : ready
      ? "Incoming text to speech and voice autoplay are active"
      : "Arm incoming text to speech and voice autoplay";
  button.setAttribute("aria-label", description);
  button.title = description;
  publishOperatorStatus();
}

async function armIncomingAlerts({automatic = false} = {}) {
  if (automatic && (!incomingAlertsEnabled || incomingAudioReady)) return;
  if (!automatic) {
    incomingAlertsEnabled = true;
    saveIncomingAlertPreference(true);
  }
  if (incomingAudioUnlock) return incomingAudioUnlock;
  const generation = incomingAudioUnlockGeneration;
  const attempt = (async () => {
    let silent;
    // Silent PCM, but NOT volume=0: muted playback can succeed even when the
    // browser would still block audible incoming transmissions.
    try {
      silent = new Audio("data:audio/wav;base64,UklGRigAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQQAAAAAgICA");
      silent.volume = 1;
      await silent.play();
      if (!incomingAlertsEnabled || generation !== incomingAudioUnlockGeneration) return;
      incomingAudioReady = true;
      if (!automatic) toast("Incoming TTS and voice autoplay enabled");
    } catch {
      if (!incomingAlertsEnabled || generation !== incomingAudioUnlockGeneration) return;
      incomingAudioReady = false;
      if (!automatic) toast("Playback is still blocked · tap ARM ALERTS again", true);
    } finally {
      silent?.pause();
      updateIncomingAlertsUi();
    }
  })();
  incomingAudioUnlock = attempt;
  try { await attempt; }
  finally { if (incomingAudioUnlock === attempt) incomingAudioUnlock = null; }
}

function automaticallyArmIncomingAlerts(event) {
  if (!event.isTrusted || event.target?.closest?.("#incomingAlertsToggle")) return;
  if (event.type === "keydown" && (event.repeat || event.key === "Escape" || event.ctrlKey || event.metaKey || event.altKey)) return;
  void armIncomingAlerts({automatic: true});
}

function muteIncomingAlerts() {
  ++incomingAudioUnlockGeneration;
  incomingAudioUnlock = null;
  incomingAlertsEnabled = false;
  incomingAudioReady = false;
  saveIncomingAlertPreference(false);
  window.speechSynthesis?.cancel();
  window.RetiumAndroid?.stopTts?.();
  incomingTtsSpeaking = false;
  if (activeIncomingCue) {
    activeIncomingCue.pause();
    activeIncomingCue = null;
  }
  incomingCuePreloads[0].pause();
  incomingCuePlaying = false;
  if (activeIncomingAudio) {
    activeIncomingAudio.pause();
    activeIncomingAudio = null;
  }
  updateIncomingAlertsUi();
  toast("Incoming audio muted");
}

function hasNativeTtsBridge() {
  return typeof window.RetiumAndroid?.isTtsReady === "function"
    && typeof window.RetiumAndroid?.speakText === "function";
}

function hasNativeTtsVoiceSettings() {
  return hasNativeTtsBridge()
    && typeof window.RetiumAndroid?.getTtsVoices === "function"
    && typeof window.RetiumAndroid?.setTtsVoice === "function"
    && typeof window.RetiumAndroid?.previewTtsVoice === "function";
}

function ttsVoiceLabel(voice) {
  const source = voice.network ? "NETWORK" : "ON DEVICE";
  const variant = String(voice.id || "").split("-").slice(-2).join("-").toUpperCase();
  return `${voice.language || voice.locale || "VOICE"} · ${source}${variant ? ` · ${variant}` : ""}`;
}

async function loadTtsVoiceSettings(force = false) {
  const section = $("ttsVoiceSettings");
  if (role !== "field" || !hasNativeTtsVoiceSettings()) {
    section.classList.add("hidden");
    return;
  }
  section.classList.remove("hidden");
  if (ttsVoicesLoaded && !force) return;
  const select = $("ttsVoiceSelect");
  const preview = $("previewTtsVoice");
  const status = $("ttsVoiceStatus");
  select.disabled = true;
  preview.disabled = true;
  status.textContent = "Reading voices installed on this phone…";
  if (!await waitForNativeTtsReady()) {
    status.textContent = "Android TTS is not ready. Close settings and try again.";
    return;
  }
  try {
    const payload = JSON.parse(window.RetiumAndroid.getTtsVoices());
    const voices = Array.isArray(payload.voices) ? payload.voices : [];
    if (!voices.length) {
      select.innerHTML = "<option>No installed voices</option>";
      status.textContent = "Install a voice in Android text-to-speech settings.";
      return;
    }
    select.innerHTML = voices.map((voice) => `<option value="${escapeHtml(voice.id)}">${escapeHtml(ttsVoiceLabel(voice))}</option>`).join("");
    if (voices.some((voice) => voice.id === payload.selected)) select.value = payload.selected;
    select.disabled = false;
    preview.disabled = false;
    status.textContent = `${voices.length} installed voice${voices.length === 1 ? "" : "s"} · selection stays on this phone`;
    ttsVoicesLoaded = true;
  } catch {
    status.textContent = "Could not read Android TTS voices.";
  }
}

async function waitForNativeTtsReady(timeoutMs = SPEECH_READY_TIMEOUT_MS) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if (window.RetiumAndroid.isTtsReady()) return true;
    } catch {
      return false;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return false;
}

window.retiumAndroidTtsEvent = (utteranceId, state) => {
  const waiter = nativeTtsWaiters.get(utteranceId);
  if (!waiter) return;
  if (state === "started") {
    waiter.started();
  } else if (state === "done" || state === "error" || state === "stopped") {
    waiter.finished(state);
  }
};

function runNativeSpeech(text, showReadingState = false) {
  return new Promise((resolve) => {
    if (!incomingAlertsEnabled || !text || !hasNativeTtsBridge()) {
      resolve();
      return;
    }
    const utteranceId = `retium-${Date.now()}-${++nativeTtsSequence}`;
    let settled = false;
    const timer = setTimeout(() => finish("timeout"), 60000);
    const finish = (state) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      nativeTtsWaiters.delete(utteranceId);
      if (showReadingState) incomingTtsSpeaking = false;
      updateIncomingAlertsUi();
      if (state === "error" || state === "timeout") {
        toast("Android TTS could not play", true);
      }
      resolve();
    };
    nativeTtsWaiters.set(utteranceId, {
      started: () => {
        if (showReadingState) incomingTtsSpeaking = true;
        updateIncomingAlertsUi();
      },
      finished: finish,
    });
    try {
      if (!window.RetiumAndroid.speakText(utteranceId, text)) finish("error");
    } catch {
      finish("error");
    }
  });
}

async function playIncomingMessageCue(source, volume = 0.82) {
  if (!incomingAlertsEnabled) return;
  const audio = new Audio(source);
  audio.preload = "auto";
  audio.volume = volume;
  activeIncomingCue?.pause();
  activeIncomingCue = audio;
  incomingCuePlaying = true;
  updateIncomingAlertsUi();
  const finished = new Promise((resolve) => {
    audio.addEventListener("ended", resolve, {once: true});
    audio.addEventListener("error", resolve, {once: true});
    audio.addEventListener("pause", resolve, {once: true});
  });
  try {
    await audio.play();
    incomingAudioReady = true;
    await finished;
  } catch (error) {
    if (error?.name === "NotAllowedError") {
      incomingAudioReady = false;
      toast("Message cue blocked · tap ARM ALERTS", true);
    }
  } finally {
    if (activeIncomingCue === audio) {
      activeIncomingCue = null;
      incomingCuePlaying = false;
      updateIncomingAlertsUi();
    }
  }
}

function waitForSpeechVoices() {
  if (!("speechSynthesis" in window)) return Promise.resolve([]);
  const available = window.speechSynthesis.getVoices();
  if (available.length) return Promise.resolve(available);
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.speechSynthesis.removeEventListener("voiceschanged", finish);
      resolve(window.speechSynthesis.getVoices());
    };
    window.speechSynthesis.addEventListener("voiceschanged", finish);
    setTimeout(finish, SPEECH_READY_TIMEOUT_MS);
  });
}

function runSpeechUtterance(utterance, showReadingState = false, timeoutMs = 0) {
  return new Promise((resolve) => {
    if (!incomingAlertsEnabled || !utterance || !("speechSynthesis" in window)) {
      resolve();
      return;
    }
    let settled = false;
    let timer = null;
    const finish = () => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (showReadingState) incomingTtsSpeaking = false;
      updateIncomingAlertsUi();
      resolve();
    };
    utterance.addEventListener("end", finish, {once: true});
    utterance.addEventListener("error", finish, {once: true});
    if (showReadingState) incomingTtsSpeaking = true;
    updateIncomingAlertsUi();
    try {
      if (timeoutMs) {
        timer = setTimeout(() => {
          finish();
          window.speechSynthesis.cancel();
        }, timeoutMs);
      }
      window.speechSynthesis.resume();
      window.speechSynthesis.speak(utterance);
    } catch {
      finish();
    }
  });
}

function incomingSpeechText(event) {
  if (event.type === "private.message") {
    return `${event.callsign} to ${currentUser.callsign}: ${event.message}`;
  }
  if (event.type === "task.created") {
    const assignment = event.assignee ? `Assigned to ${event.assignee}.` : "Open to the team.";
    return `New assignment from ${event.callsign}. ${event.title}. ${assignment}`;
  }
  if (event.type === "waypoint.arrived") {
    return `${event.operator_callsign} reached ${event.waypoint_label}.`;
  }
  return `Message from ${event.callsign}. ${event.message}`;
}

async function prepareIncomingSpeech(event) {
  const text = incomingSpeechText(event);
  if (incomingAlertsEnabled && hasNativeTtsBridge()) {
    return await waitForNativeTtsReady() ? {nativeText: text} : null;
  }
  if (!incomingAlertsEnabled || !("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") return null;
  await waitForSpeechVoices();
  if (!incomingAlertsEnabled) return null;
  const primer = new SpeechSynthesisUtterance("ready");
  primer.volume = 0;
  primer.rate = 2;
  await runSpeechUtterance(primer, false, SPEECH_READY_TIMEOUT_MS);
  if (!incomingAlertsEnabled) return null;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.rate = 0.96;
  utterance.pitch = 0.92;
  utterance.volume = 0.9;
  return utterance;
}

async function playIncomingTextAlert(event) {
  const utterance = await prepareIncomingSpeech(event);
  if (!incomingAlertsEnabled) return;
  await playIncomingMessageCue(INCOMING_MESSAGE_CUE_URL);
  if (incomingAlertsEnabled && utterance?.nativeText) {
    await runNativeSpeech(utterance.nativeText, true);
  } else if (incomingAlertsEnabled) {
    await runSpeechUtterance(utterance, true);
  }
  if (incomingAlertsEnabled) await playIncomingMessageCue(INCOMING_MESSAGE_END_CUE_URL);
}

function waitForIncomingVoiceReady(audio) {
  if (audio.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) return Promise.resolve(true);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ready) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      audio.removeEventListener("loadeddata", onReady);
      audio.removeEventListener("canplay", onReady);
      audio.removeEventListener("error", onError);
      resolve(ready);
    };
    const onReady = () => finish(true);
    const onError = () => finish(false);
    const timer = setTimeout(() => finish(false), VOICE_READY_TIMEOUT_MS);
    audio.addEventListener("loadeddata", onReady, {once: true});
    audio.addEventListener("canplay", onReady, {once: true});
    audio.addEventListener("error", onError, {once: true});
    audio.load();
  });
}

async function playIncomingVoice(event) {
  const clipId = event.clip_id;
  if (!incomingAlertsEnabled || !clipId || incomingVoiceWasHandled(clipId)) return;
  const live = incomingLiveVoice?.streamId === clipId ? incomingLiveVoice : null;
  if (live) {
    let timeout;
    await Promise.race([live.playback, new Promise(resolve => { timeout = setTimeout(resolve, VOICE_READY_TIMEOUT_MS); })]);
    clearTimeout(timeout);
    if (!incomingAlertsEnabled || incomingVoiceWasHandled(clipId)) return;
    disposeIncomingLiveVoice(live);
  }
  const audio = new Audio(apiUrl(`/api/audio/${encodeURIComponent(clipId)}`));
  audio.preload = "auto";
  activeIncomingAudio = audio;
  incomingRecordedClipId = clipId;
  let playbackResult = "error";
  try {
    if (!await waitForIncomingVoiceReady(audio)) {
      toast("Incoming voice could not be loaded", true);
      return;
    }
    if (!incomingAlertsEnabled || incomingVoiceWasHandled(clipId)) return;
    await playIncomingMessageCue(INCOMING_MESSAGE_CUE_URL);
    if (!incomingAlertsEnabled || incomingVoiceWasHandled(clipId)) return;
    const finished = new Promise((resolve) => {
      audio.addEventListener("ended", () => resolve("ended"), {once: true});
      audio.addEventListener("error", () => resolve("error"), {once: true});
      audio.addEventListener("pause", () => resolve("pause"), {once: true});
    });
    await audio.play();
    rememberIncomingVoice(clipId);
    incomingAudioReady = true;
    updateIncomingAlertsUi();
    playbackResult = await finished;
  } catch {
    incomingAudioReady = false;
    updateIncomingAlertsUi();
    toast("Incoming voice blocked · tap ARM ALERTS", true);
  } finally {
    incomingRecordedClipId = null;
    if (activeIncomingAudio === audio) activeIncomingAudio = null;
    updateIncomingAlertsUi();
  }
  if (playbackResult === "ended" && incomingAlertsEnabled) {
    await playIncomingMessageCue(INCOMING_MESSAGE_END_CUE_URL);
  }
}

function uuidFromBytes(bytes) {
  const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function disposeIncomingLiveVoice(session, playEndCue = false) {
  if (!session || session.disposed) return;
  session.disposed = true;
  session.resolvePlayback();
  session.audio?.pause();
  if (session.objectUrl) URL.revokeObjectURL(session.objectUrl);
  if (activeIncomingAudio === session.audio) activeIncomingAudio = null;
  if (incomingLiveVoice === session) incomingLiveVoice = null;
  updateIncomingAlertsUi();
  if (playEndCue && incomingAlertsEnabled) {
    incomingAlertQueue = incomingAlertQueue
      .then(() => playIncomingMessageCue(INCOMING_MESSAGE_END_CUE_URL))
      .catch(() => undefined);
  }
}

async function playIncomingLiveCue() {
  const cue = incomingCuePreloads[0];
  try {
    cue.currentTime = 0;
    cue.volume = window.RetiumAndroid ? .35 : 1;
    await cue.play();
  } catch (error) {
    console.warn("Incoming live PTT beep could not play", error);
  }
}

async function beginIncomingLivePlayback(session) {
  if (session.disposed || session.started || session.starting || !incomingAlertsEnabled) return;
  session.starting = true;
  try {
    if (incomingVoiceWasHandled(session.streamId)) {
      disposeIncomingLiveVoice(session);
      return;
    }
    await session.audio.play();
    if (session.disposed) return;
    session.started = true;
    void playIncomingLiveCue();
    rememberIncomingVoice(session.streamId);
    session.resolvePlayback();
    incomingAudioReady = true;
    activeIncomingAudio = session.audio;
    updateIncomingAlertsUi();
  } catch {
    disposeIncomingLiveVoice(session);
    toast("Live voice blocked · tap ARM ALERTS", true);
  } finally {
    session.starting = false;
  }
}

function completeIncomingLiveBuffer(session) {
  if (!session.ended || session.disposed || session.pending.length || session.sourceBuffer?.updating) return;
  if (session.mediaSource?.readyState === "open") {
    try { session.mediaSource.endOfStream(); } catch { /* The next updateend will retry. */ }
  }
}

function appendIncomingLiveBuffer(session) {
  if (session.disposed || !session.sourceBuffer || session.sourceBuffer.updating) return;
  const chunk = session.pending.shift();
  if (!chunk) {
    completeIncomingLiveBuffer(session);
    return;
  }
  try {
    session.sourceBuffer.appendBuffer(chunk);
  } catch {
    session.pending.unshift(chunk);
    if (session.ended) disposeIncomingLiveVoice(session, session.started);
  }
}

function startIncomingLiveVoice(frame) {
  if (frame.sender_hash === localIdentityHash || !frame.stream_id
      || incomingLiveVoice?.streamId === frame.stream_id || incomingRecordedClipId === frame.stream_id
      || incomingVoiceWasHandled(frame.stream_id)) return;
  if (incomingLiveVoice) disposeIncomingLiveVoice(incomingLiveVoice, false);
  const mimeType = frame.mime_type || "audio/webm;codecs=opus";
  const canStream = typeof MediaSource !== "undefined" && MediaSource.isTypeSupported(mimeType);
  let resolvePlayback;
  const playback = new Promise(resolve => { resolvePlayback = resolve; });
  const session = {
    streamId: frame.stream_id,
    callsign: frame.callsign,
    mimeType,
    audio: new Audio(),
    mediaSource: null,
    sourceBuffer: null,
    objectUrl: null,
    pending: [],
    fallbackChunks: [],
    started: false,
    starting: false,
    ended: false,
    disposed: false,
    playback,
    resolvePlayback,
  };
  incomingLiveVoice = session;
  toast(`Live voice · ${frame.callsign}`);
  if (!incomingAlertsEnabled) return;
  if (!canStream) return;
  session.mediaSource = new MediaSource();
  session.objectUrl = URL.createObjectURL(session.mediaSource);
  session.audio.src = session.objectUrl;
  session.audio.preload = "auto";
  session.audio.addEventListener("ended", () => disposeIncomingLiveVoice(session, true), {once: true});
  session.mediaSource.addEventListener("sourceopen", () => {
    if (session.disposed) return;
    try {
      session.sourceBuffer = session.mediaSource.addSourceBuffer(mimeType);
      session.sourceBuffer.mode = "sequence";
      session.sourceBuffer.addEventListener("updateend", () => {
        if (!session.started) beginIncomingLivePlayback(session);
        appendIncomingLiveBuffer(session);
      });
      appendIncomingLiveBuffer(session);
    } catch {
      session.fallbackChunks.push(...session.pending);
      session.pending = [];
      session.sourceBuffer = null;
      session.mediaSource = null;
      if (session.ended) playCompletedLiveFallback(session);
    }
  }, {once: true});
}

async function playCompletedLiveFallback(session) {
  if (session.disposed || !session.fallbackChunks.length || !incomingAlertsEnabled) {
    disposeIncomingLiveVoice(session, false);
    return;
  }
  const blob = new Blob(session.fallbackChunks, {type: session.mimeType});
  session.objectUrl = URL.createObjectURL(blob);
  session.audio.src = session.objectUrl;
  const ready = await waitForIncomingVoiceReady(session.audio);
  if (!ready || session.disposed) {
    disposeIncomingLiveVoice(session, false);
    return;
  }
  session.audio.addEventListener("ended", () => disposeIncomingLiveVoice(session, true), {once: true});
  await beginIncomingLivePlayback(session);
}

function receiveIncomingLiveChunk(streamId, sequence, audio) {
  const session = incomingLiveVoice;
  if (!session || session.streamId !== streamId || session.disposed) return;
  if (session.sourceBuffer || session.mediaSource) {
    session.pending.push(audio);
    appendIncomingLiveBuffer(session);
  } else {
    session.fallbackChunks.push(audio);
  }
}

function finishIncomingLiveVoice(streamId, canceled = false) {
  const session = incomingLiveVoice;
  if (!session || session.streamId !== streamId) return;
  if (canceled) {
    disposeIncomingLiveVoice(session, false);
    return;
  }
  if (session.ended) return;
  session.ended = true;
  if (!session.mediaSource) {
    playCompletedLiveFallback(session);
    return;
  }
  if (!session.sourceBuffer) return;
  completeIncomingLiveBuffer(session);
}

function setLiveVoiceAvailability(ready, peers = 0) {
  liveVoiceReady = Boolean(ready);
  updateLocalOperatorIcons();
  document.querySelectorAll(".ptt-button").forEach((button) => {
    if (button.dataset.privateRecipient) {
      button.classList.remove("live-ready");
      button.dataset.idleHint = "PRIVATE MAILBOX · RECORDED · MAX 8 SEC";
      if (!pttRecorder) setPttState("idle");
      return;
    }
    button.classList.toggle("live-ready", liveVoiceReady);
    button.dataset.idleHint = liveVoiceReady
      ? `LIVE RNS · ${Math.max(1, peers)} LINK · MAX 8 SEC`
      : "RECORDED FALLBACK · MAX 8 SEC";
    if (!pttRecorder) setPttState("idle");
  });
}

function handleLiveVoiceMessage(message) {
  if (typeof message.data !== "string") {
    const packet = new Uint8Array(message.data);
    if (packet.byteLength <= LIVE_VOICE_HEADER_BYTES) return;
    const streamId = uuidFromBytes(packet.slice(0, 16));
    const view = new DataView(packet.buffer, packet.byteOffset + 16, 4);
    receiveIncomingLiveChunk(streamId, view.getUint32(0), packet.slice(LIVE_VOICE_HEADER_BYTES).buffer);
    return;
  }
  let frame;
  try { frame = JSON.parse(message.data); } catch { return; }
  if (frame.type === "live.transport") {
    setLiveVoiceAvailability(frame.ready, frame.peers || 0);
    if (frame.operator_status) setOperatorStatusSnapshot(frame.operator_status);
  } else if (frame.type === "live.start") {
    startIncomingLiveVoice(frame);
  } else if (frame.type === "live.end" || frame.type === "live.cancel") {
    finishIncomingLiveVoice(frame.stream_id, frame.type === "live.cancel");
  } else if (frame.type === "live.ended") {
    const pending = commsLivePositions.get(frame.stream_id);
    if (pending) {
      clearTimeout(pending.expiry);
      commsLivePositions.delete(frame.stream_id);
      if (!frame.canceled) void sendCommsPosition(pending.destination, pending.session);
    }
  } else if (frame.type === "live.error" && (!frame.stream_id || frame.stream_id === pttLiveStreamId)) {
    pttLiveFailed = true;
    setLiveVoiceAvailability(false, 0);
    toast("Live link interrupted · clip fallback armed", true);
  }
}

function connectLiveVoice() {
  if (!teamOperational || liveVoiceSocket?.readyState === WebSocket.OPEN || liveVoiceSocket?.readyState === WebSocket.CONNECTING) return;
  if (liveVoiceReconnectTimer) clearTimeout(liveVoiceReconnectTimer);
  const protocol = location.protocol === "https:" ? "wss" : "ws";
  const socket = new WebSocket(apiUrl(`${protocol}://${location.host}/api/voice/live`));
  liveVoiceSocket = socket;
  sentOperatorStatus = "";
  socket.binaryType = "arraybuffer";
  socket.addEventListener("open", publishOperatorStatus);
  socket.addEventListener("message", message => {
    if (liveVoiceSocket === socket) handleLiveVoiceMessage(message);
  });
  socket.addEventListener("close", () => {
    if (liveVoiceSocket !== socket) return;
    liveVoiceSocket = null;
    setLiveVoiceAvailability(false, 0);
    if (teamOperational) liveVoiceReconnectTimer = setTimeout(connectLiveVoice, 2000);
  });
  socket.addEventListener("error", () => {
    if (liveVoiceSocket === socket) setLiveVoiceAvailability(false, 0);
  });
}

function readNativeIncomingHistory() {
  try {
    const nativeSeen = JSON.parse(window.RetiumAndroid?.getSeenIncomingEventIds?.() || "[]");
    if (Array.isArray(nativeSeen)) nativeSeen.forEach((eventId) => seenIncomingEventIds.add(eventId));
  } catch {
    // The native bridge is Android-only; browser alert tracking remains in-memory.
  }
}

function syncIncomingHistory() {
  window.RetiumAndroid?.syncSeenIncomingEventIds?.(JSON.stringify([...seenIncomingEventIds].slice(-200)));
}

function incomingVoiceWasHandled(clipId) {
  readNativeIncomingHistory();
  return seenIncomingEventIds.has(`voice:${clipId}`);
}

function rememberIncomingVoice(clipId) {
  // Live stream IDs become clip IDs in the feed, which assigns a separate event ID.
  seenIncomingEventIds.add(`voice:${clipId}`);
  syncIncomingHistory();
}

function queueIncomingAlerts(events, joinedAt = null) {
  readNativeIncomingHistory();
  const alertable = events.filter((event) => event?.id && (joinedAt === null || event.created_at > joinedAt) && ["chat.message", "private.message", "private.ptt", "ptt.broadcast", "task.created", "waypoint.arrived"].includes(event.type));
  if (!incomingFeedInitialized) {
    alertable.forEach((event) => seenIncomingEventIds.add(event.id));
    syncIncomingHistory();
    incomingFeedInitialized = true;
    return;
  }
  const incoming = alertable
    .filter((event) => !seenIncomingEventIds.has(event.id))
    .sort((left, right) => left.created_at - right.created_at);
  for (const event of incoming) {
    seenIncomingEventIds.add(event.id);
    const voice = event.type === "ptt.broadcast" || event.type === "private.ptt";
    if (!commsOnly && voice) requestVoiceTranscript(event.clip_id, false);
    if (commsOnly && !voice) continue;
    if (event.network?.sender_hash === localIdentityHash || !incomingAlertsEnabled) continue;
    incomingAlertQueue = incomingAlertQueue
      .then(() => voice ? playIncomingVoice(event) : !commsOnly && playIncomingTextAlert(event))
      .catch(() => undefined);
  }
  syncIncomingHistory();
}

function shortHash(value, length = 10) {
  return value ? `${value.slice(0, length)}…${value.slice(-6)}` : "—";
}

function timeLabel(epoch) {
  return new Date(epoch * 1000).toLocaleTimeString([], {hour: "2-digit", minute: "2-digit", second: "2-digit"});
}

function updateOwnBearingLine() {
  const source = fieldMap?.getSource("field-bearing");
  if (!source) return;
  if (!fieldBearingOrigin || lastCompassHeading === null) {
    if (fieldBearingHasData) source.setData(emptyFeatureCollection());
    fieldBearingHasData = false;
    return;
  }
  const canvas = fieldMap.getCanvas();
  const start = fieldMap.project(fieldBearingOrigin);
  const endPixel = bearingRayEndPixel(start, lastCompassHeading, canvas.clientWidth || canvas.width, canvas.clientHeight || canvas.height);
  if (!endPixel) return;
  const end = fieldMap.unproject([endPixel.x, endPixel.y]);
  const feature = bearingRayFeature(fieldBearingOrigin, [end.lng, end.lat], lastCompassHeading);
  source.setData({type: "FeatureCollection", features: feature ? [feature] : []});
  fieldBearingHasData = Boolean(feature);
}

function scheduleOwnBearingLine() {
  if (fieldBearingFrame !== null) return;
  fieldBearingFrame = requestAnimationFrame(() => {
    fieldBearingFrame = null;
    updateOwnBearingLine();
  });
}

function renderFieldCompassTargets() {
  const layer = $("fieldCompassTargets");
  if (!layer) return;
  if (lastCompassHeading === null) {
    layer.replaceChildren();
    return;
  }
  layer.replaceChildren(...fieldCompassMapTargets.map((target) => {
    const placement = compassTargetIndicator(lastCompassHeading, target.bearing);
    const marker = document.createElement("i");
    marker.className = `compass-target compass-target-${target.kind}${placement?.offscreen ? " offscreen" : ""}`;
    marker.style.left = `${placement?.left ?? 50}%`;
    marker.dataset.side = placement?.side || "center";
    marker.title = `${target.kind === "contact" ? "Contact" : "Waypoint"} · ${target.label} · ${Math.round(target.bearing).toString().padStart(3, "0")}° · ${formatNavigationDistance(target.distance)}`;
    return marker;
  }));
  const waypointCount = fieldCompassMapTargets.filter((target) => target.kind === "waypoint").length;
  const contactCount = fieldCompassMapTargets.length - waypointCount;
  const targetSummary = [
    waypointCount ? `${waypointCount} waypoint${waypointCount === 1 ? "" : "s"}` : "",
    contactCount ? `${contactCount} contact${contactCount === 1 ? "" : "s"}` : "",
  ].filter(Boolean).join(", ");
  $("fieldCompass").setAttribute(
    "aria-label",
    `Heading ${Math.round(lastCompassHeading)} degrees ${compassCardinal(lastCompassHeading)}${targetSummary ? `. ${targetSummary} shown on compass` : ""}`,
  );
}

function updateFieldCompassMapTargets(origin, locations, contactFeatures) {
  if (!origin) {
    fieldCompassMapTargets = [];
    renderFieldCompassTargets();
    return;
  }
  const waypoints = locations
    .filter((event) => event.type === "marker.created" && event.marker_type === "waypoint")
    .map((event) => ({
      id: event.id,
      kind: "waypoint",
      label: event.display_label || event.label || "Waypoint",
      point: [event.lon, event.lat],
    }));
  const contacts = contactFeatures.features
    .filter((feature) => feature.geometry?.type === "Point" && feature.properties?.kind === "contact")
    .map((feature) => ({
      id: feature.properties.reportId || feature.properties.id,
      kind: "contact",
      label: feature.properties.label || "Contact",
      point: feature.geometry.coordinates,
    }));
  fieldCompassMapTargets = [...waypoints, ...contacts]
    .filter((target) => target.point.every(Number.isFinite))
    .map((target) => ({
      ...target,
      bearing: bearingDegrees(origin, target.point),
      distance: distanceMeters(origin, target.point),
    }));
  renderFieldCompassTargets();
}

function renderFieldCompass(value, native = false) {
  if (commsOnly) return;
  const heading = normalizeHeading(value);
  if (heading === null) return;
  if (native) {
    nativeCompassUpdatedAt = performance.now();
    pointingSample = {heading, at: Date.now()};
  }
  if (lastCompassHeading !== null) {
    const change = Math.abs(((heading - lastCompassHeading + 540) % 360) - 180);
    if (change < 0.35) return;
  }
  lastCompassHeading = heading;
  if (native) nativeCompassUpdatedAt = performance.now();
  const compass = $("fieldCompass");
  compass.classList.remove("waiting");
  compass.setAttribute("aria-label", `Heading ${Math.round(heading)} degrees ${compassCardinal(heading)}`);
  $("fieldCompassCardinal").textContent = compassCardinal(heading);
  $("fieldCompassHeading").textContent = String(Math.round(heading) % 360).padStart(3, "0");
  const tape = $("fieldCompassTape");
  tape.replaceChildren(...compassTicks(heading).map((tick) => {
    const marker = document.createElement("span");
    marker.className = `compass-tick${tick.major ? " major" : ""}`;
    marker.style.left = `${tick.left}%`;
    if (tick.label) {
      const label = document.createElement("b");
      label.textContent = tick.label;
      marker.append(label);
    }
    return marker;
  }));
  renderFieldCompassTargets();
  scheduleOwnBearingLine();
}

window.retiumAndroidHeading = (heading) => renderFieldCompass(heading, true);
window.retiumAndroidHeadingPaused = () => { pointingSample = null; pointingConnection.tick(); };

const sharingHeading = $("shareFacingDirection");
sharingHeading.checked = localStorage.getItem(headingPreference) === "true" ||
  (localStorage.getItem(headingPreference) === null && Boolean(window.RetiumAndroid?.isHeadingSharingActive));
const pointingConnection = new HeadingConnection({
  clock: pointingTracker.clock,
  url: () => apiUrl(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/heading/live`),
  operational: () => teamOperational && !commsOnly && window.RetiumAndroid?.isHeadingScreenActive?.() !== false,
  eligible: () => role === "field" && sharingHeading.checked && (!window.RetiumAndroid || window.RetiumAndroid.isHeadingSharingActive?.() === true),
  sample: () => pointingSample,
  receive: frame => {
    if (frame.type === "heading.clear") pointingTracker.clear();
    else pointingTracker.accept(frame);
    commandPointing?.wake(); fieldPointing?.wake();
  },
  status: text => { if ($("facingDirectionStatus").textContent !== text) $("facingDirectionStatus").textContent = text; },
});
sharingHeading.addEventListener("change", () => {
  localStorage.setItem(headingPreference, String(sharingHeading.checked));
  pointingConnection.tick();
});

function browserCompassHeading(event) {
  if (commsOnly) return;
  if (performance.now() - nativeCompassUpdatedAt < 2000) return;
  const alpha = event.webkitCompassHeading ?? event.alpha;
  if (!Number.isFinite(alpha)) return;
  const screenAngle = Number(screen.orientation?.angle ?? window.orientation ?? 0);
  const heading = event.webkitCompassHeading ?? (360 - alpha + screenAngle);
  if (event.absolute === true || Number.isFinite(event.webkitCompassHeading)) pointingSample = {heading: ((heading % 360) + 360) % 360, at: Date.now()};
  renderFieldCompass(heading);
}

function syncCompassMode() {
  pointingConnection.setPaused(commsOnly);
  for (const type of ["deviceorientationabsolute", "deviceorientation"]) {
    if (commsOnly) window.removeEventListener(type, browserCompassHeading);
    else window.addEventListener(type, browserCompassHeading);
  }
}
syncCompassMode();

function escapeHtml(value) {
  return String(value).replace(/[&<>'"]/g, (char) => ({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"})[char]);
}

let connectivitySnapshot = null;
let connectivityProbe = null;

function setNetwork(state) {
  if (state?.team?.destination !== connectivitySnapshot?.team?.destination) connectivityProbe = null;
  connectivitySnapshot = state;
  renderConnectivity();
}

function renderConnectivity() {
  const info = connectivityState(connectivitySnapshot, connectivityProbe);
  const toggle = $("networkToggle");
  toggle.dataset.level = info.bars;
  toggle.title = `${info.label} · connection details`;
  toggle.setAttribute("aria-label", `${info.label}. Open connection details`);
  toggle.querySelectorAll("i").forEach((bar, index) => bar.classList.toggle("active", index < info.bars));
  $("connectivitySummary").textContent = info.label;
  const metrics = [
    ["Active links", `${info.active.length} / ${info.interfaces.length}`],
    ["Team", info.team],
    ["Response", info.latency === null ? "Not measured" : `${Math.round(info.latency)} ms`],
    ["Queued", connectivitySnapshot ? String(fieldQueuedEvents || connectivitySnapshot.network?.queued_events || 0) : "Unknown"],
  ];
  $("connectivityMetrics").innerHTML = metrics.map(([label, value]) => `<div><dt>${label}</dt><dd>${escapeHtml(value)}</dd></div>`).join("");
  $("connectivityLinks").innerHTML = info.interfaces.map((item) => `<li><span>${escapeHtml(item.short_name || item.name || item.type || "Interface")}</span><small>${info.active.includes(item) ? "UP" : "IDLE / DOWN"}</small></li>`).join("");
}

function closeConnectivity() {
  $("connectivityPanel").classList.add("hidden");
  $("networkToggle").setAttribute("aria-expanded", "false");
}
$("networkToggle").addEventListener("click", (event) => {
  event.stopPropagation();
  const opening = $("connectivityPanel").classList.contains("hidden");
  renderConnectivity();
  $("connectivityPanel").classList.toggle("hidden", !opening);
  $("networkToggle").setAttribute("aria-expanded", String(opening));
  if (opening) $("closeConnectivity").focus();
});
$("closeConnectivity").addEventListener("click", () => { closeConnectivity(); $("networkToggle").focus(); });
if (window.RetiumAndroid?.openBluetoothFallback) {
  document.querySelectorAll("[data-bluetooth-fallback]").forEach((button) => {
    button.classList.remove("hidden");
    button.addEventListener("click", () => window.RetiumAndroid.openBluetoothFallback());
  });
}
document.addEventListener("click", (event) => {
  if (!$("connectivityPanel").contains(event.target) && !$("networkToggle").contains(event.target)) closeConnectivity();
});
document.addEventListener("keydown", (event) => {
  if (isHardwarePttKeyboardEvent(event)) {
    event.preventDefault();
    if (!event.repeat) beginHardwarePtt();
    return;
  }
  if (event.key === "Escape" && !$("connectivityPanel").classList.contains("hidden")) {
    closeConnectivity(); $("networkToggle").focus();
  }
});
document.addEventListener("keyup", (event) => {
  if (!isHardwarePttKeyboardEvent(event)) return;
  event.preventDefault();
  endHardwarePtt();
});
window.addEventListener("blur", () => endHardwarePtt());
setInterval(renderConnectivity, 5000);

function voiceTime(seconds, compact = false) {
  const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  if (compact && safe < 10) return `${safe.toFixed(1)}s`;
  const rounded = Math.floor(safe);
  return `${Math.floor(rounded / 60)}:${String(rounded % 60).padStart(2, "0")}`;
}

function voicePlayerMarkup(event) {
  const duration = Math.max(0, Number(event.duration_ms || 0) / 1000);
  const bars = Array.from({length: VOICE_WAVEFORM_BARS}, () => "<i></i>").join("");
  const transcript = voiceTranscriptCache.get(event.clip_id);
  const transcriptText = transcript?.status === "ready"
    ? transcript.text
    : transcript?.status === "no_speech"
      ? "No speech detected."
      : transcript?.status === "processing"
        ? "Transcribing locally…"
        : transcript?.error ? `Transcription failed: ${transcript.error}` : "Loads with audio.";
  const transcriptLanguage = transcript?.status === "ready" && transcript.language
    ? ` · ${String(transcript.language).toUpperCase()}`
    : "";
  return `<div class="voice-message">
    <button type="button" class="voice-player" data-audio-src="${escapeHtml(apiUrl(`/api/audio/${encodeURIComponent(event.clip_id)}`))}" data-clip-id="${escapeHtml(event.clip_id)}" data-duration="${duration}" data-callsign="${escapeHtml(event.callsign)}" aria-label="Play voice transmission from ${escapeHtml(event.callsign)}, ${voiceTime(duration, true)}">
      <span class="voice-control" aria-hidden="true"></span>
      <span class="voice-waveform" aria-hidden="true">${bars}</span>
      <span class="voice-time">${voiceTime(duration, true)}</span>
    </button>
    <span class="voice-transcript ${transcript?.status || "idle"}" data-transcript-id="${escapeHtml(event.clip_id)}" aria-live="polite">
      <b>TRANSCRIPT${transcriptLanguage}</b>
      <span>${escapeHtml(transcriptText)}</span>
    </span>
  </div>`;
}

function calculateWaveform(audioBuffer) {
  const peaks = new Array(VOICE_WAVEFORM_BARS).fill(0);
  for (let channelIndex = 0; channelIndex < audioBuffer.numberOfChannels; channelIndex += 1) {
    const samples = audioBuffer.getChannelData(channelIndex);
    const blockSize = Math.max(1, Math.floor(samples.length / VOICE_WAVEFORM_BARS));
    for (let bar = 0; bar < VOICE_WAVEFORM_BARS; bar += 1) {
      const start = bar * blockSize;
      const end = bar === VOICE_WAVEFORM_BARS - 1 ? samples.length : Math.min(samples.length, start + blockSize);
      const sampleStep = Math.max(1, Math.floor((end - start) / 256));
      let energy = 0;
      let count = 0;
      for (let index = start; index < end; index += sampleStep) {
        energy += samples[index] * samples[index];
        count += 1;
      }
      peaks[bar] = Math.max(peaks[bar], count ? Math.sqrt(energy / count) : 0);
    }
  }
  const strongest = Math.max(...peaks, 0.001);
  return peaks.map((peak) => Math.max(0.12, Math.sqrt(peak / strongest)));
}

function getVoiceAsset(source) {
  if (voiceAssetCache.has(source)) return voiceAssetCache.get(source);
  const request = (async () => {
    const response = await fetch(source);
    if (!response.ok) throw new Error("Voice transmission could not be loaded");
    const blob = await response.blob();
    const asset = {url: URL.createObjectURL(blob), blob, peaks: null, duration: null};
    const AudioDecoder = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (AudioDecoder) {
      try {
        const decoder = new AudioDecoder(1, 1, 44100);
        const decoded = await decoder.decodeAudioData(await blob.arrayBuffer());
        asset.peaks = calculateWaveform(decoded);
        asset.duration = decoded.duration;
      } catch {
        // Playback still works when a browser cannot decode waveform samples.
      }
    }
    return asset;
  })().catch((error) => {
    voiceAssetCache.delete(source);
    throw error;
  });
  voiceAssetCache.set(source, request);
  return request;
}

function updateTranscriptDisplays(clipId, transcript) {
  voiceTranscriptCache.set(clipId, transcript);
  document.querySelectorAll(`[data-transcript-id="${CSS.escape(clipId)}"]`).forEach((element) => {
    element.className = `voice-transcript ${transcript.status}`;
    const language = transcript.status === "ready" && transcript.language
      ? ` · ${String(transcript.language).toUpperCase()}`
      : "";
    element.querySelector("b").textContent = `TRANSCRIPT${language}`;
    element.querySelector("span").textContent = transcript.status === "ready"
      ? transcript.text
      : transcript.status === "no_speech"
        ? "No speech detected."
        : transcript.status === "processing"
          ? "Transcribing locally…"
          : transcript.error ? `Transcription failed: ${transcript.error}` : "Transcript unavailable. Tap audio to retry.";
  });
  if (transcript.interpretation) {
    document.querySelectorAll(`[data-transcript-id="${CSS.escape(clipId)}"]`).forEach(element => {
      const interpretation = transcript.interpretation;
      if (interpretation.state === "created") element.querySelector("b").textContent += " · AI MARKERS ADDED";
      if (interpretation.state === "needs_clarification") element.querySelector("span").textContent += ` — ${interpretation.reason}`;
    });
  }
  if (transcript.status === "ready") updateTranscriptContactVisuals(clipId);
}

function updateTranscriptContactVisuals(clipId) {
  const events = role === "gateway" ? commandEvents : fieldEvents;
  const voiceEvent = events.find((event) => event.type === "ptt.broadcast" && event.clip_id === clipId);
  const interpretation = voiceTranscriptCache.get(clipId)?.interpretation;
  const report = voiceEvent && ["created", "cancelled"].includes(interpretation?.state) ? {action: interpretation.state === "cancelled" ? "cancel-last" : "create"} : null;
  if (!report) return;
  document.querySelectorAll(`[data-clip-id="${CSS.escape(clipId)}"]`).forEach((player) => {
    const card = player.closest(".latest-message");
    if (!card) return;
    card.classList.add("contact-message");
    const label = card.querySelector(".map-message-type");
    if (label) {
      label.classList.add("contact");
      label.textContent = report.action === "cancel-last" ? "MAP CANCEL" : "MAP REPORT";
    }
  });
  if (commandDisplay() && operationalMap) void renderMap(commandEvents);
  if (role === "field" && fieldMap) void renderFieldMap(fieldEvents);
}

function primeRecentVoiceTranscripts(events) {
  const cutoff = Date.now() / 1000 - AUTOMATIC_REPORT_TRANSCRIPT_LOOKBACK_SECONDS;
  events
    .filter((event) => ["ptt.broadcast", "private.ptt"].includes(event.type) && event.created_at >= cutoff)
     .filter((event) => {
      if (voiceTranscriptRequests.has(event.clip_id)) return false;
      const cached = voiceTranscriptCache.get(event.clip_id);
      return !cached || (commandDisplay() && event.type === "ptt.broadcast" &&
        !["created", "cancelled", "no_marker", "needs_clarification"].includes(cached.interpretation?.state));
    })
    .slice(0, 12)
    .forEach((event, index) => setTimeout(() => requestVoiceTranscript(event.clip_id, false), index * 250));
}

async function requestVoiceTranscript(clipId, start = false, attempt = 0) {
  if (!clipId || (commsOnly && !start) || voiceTranscriptRequests.has(clipId)) return;
  voiceTranscriptRequests.add(clipId);
  if (start || voiceTranscriptCache.get(clipId)?.status === "processing") {
    updateTranscriptDisplays(clipId, {status: "processing", clip_id: clipId});
  }
  try {
    const response = await fetch(`/api/transcriptions/${encodeURIComponent(clipId)}?start=${start ? "true" : "false"}`, {cache: "no-store"});
    const transcript = await response.json();
    if (!response.ok) throw new Error(transcript.detail || "Transcript unavailable");
    updateTranscriptDisplays(clipId, transcript);
    const interpreting = ["interpreting", "publishing"].includes(transcript.interpretation?.state);
    const interval = role === "field" ? 4000 : 2000;
    const maxAttempts = interpreting ? 300000 / interval : 40;
    if ((transcript.status === "processing" || interpreting) && attempt < maxAttempts) {
      setTimeout(() => requestVoiceTranscript(clipId, false, attempt + 1), interval);
    }
  } catch (error) {
    updateTranscriptDisplays(clipId, {status: "error", clip_id: clipId, error: error.message});
  } finally {
    voiceTranscriptRequests.delete(clipId);
  }
}

function updateVoicePlayer(button, state) {
  if (!button.isConnected) return;
  const duration = Number.isFinite(state.audio.duration) ? state.audio.duration : state.duration;
  const progress = duration > 0 ? state.audio.currentTime / duration : 0;
  button.classList.toggle("playing", !state.audio.paused && !state.audio.ended);
  button.classList.toggle("loading", state.loading || state.starting);
  button.querySelectorAll(".voice-waveform i").forEach((bar, index) => {
    bar.classList.toggle("played", (index + 0.5) / VOICE_WAVEFORM_BARS <= progress);
  });
  const time = button.querySelector(".voice-time");
  time.textContent = state.audio.currentTime > 0
    ? `${voiceTime(state.audio.currentTime)} / ${voiceTime(duration)}`
    : voiceTime(duration, true);
  const action = state.loading ? "Loading" : state.starting ? "Starting" : button.classList.contains("playing") ? "Pause" : "Play";
  button.setAttribute("aria-label", `${action} voice transmission from ${button.dataset.callsign} · ${voiceTime(duration, true)}`);
}

function applyVoiceWaveform(button, peaks) {
  if (!peaks || !button.isConnected) return;
  button.classList.add("waveform-ready");
  button.querySelectorAll(".voice-waveform i").forEach((bar, index) => {
    bar.style.setProperty("--voice-level", `${Math.round(peaks[index] * 100)}%`);
  });
}

function getVoicePlayerState(button) {
  if (voicePlayerStates.has(button)) return voicePlayerStates.get(button);
  const audio = new Audio();
  audio.preload = "auto";
  const state = {audio, duration: Number(button.dataset.duration) || 0, loading: false, starting: false, sequence: 0};
  voicePlayerStates.set(button, state);
  audio.addEventListener("timeupdate", () => updateVoicePlayer(button, state));
  audio.addEventListener("play", () => updateVoicePlayer(button, state));
  audio.addEventListener("pause", () => updateVoicePlayer(button, state));
  audio.addEventListener("ended", () => {
    if (activeVoicePlayer === state) activeVoicePlayer = null;
    updateVoicePlayer(button, state);
  });
  return state;
}

async function toggleVoicePlayer(button) {
  const state = getVoicePlayerState(button);
  if (state.loading || state.starting) return;
  if (!state.audio.paused && !state.audio.ended) {
    state.audio.pause();
    return;
  }
  if (activeVoicePlayer && activeVoicePlayer !== state) {
    activeVoicePlayer.sequence += 1;
    activeVoicePlayer.starting = false;
    activeVoicePlayer.audio.pause();
  }
  activeVoicePlayer = state;
  const sequence = ++state.sequence;
  if (!state.audio.src) {
    state.loading = true;
    updateVoicePlayer(button, state);
    try {
      const asset = await getVoiceAsset(button.dataset.audioSrc);
      state.audio.src = asset.url;
      if (Number.isFinite(asset.duration)) state.duration = asset.duration;
      applyVoiceWaveform(button, asset.peaks);
      requestVoiceTranscript(button.dataset.clipId, true);
      const ready = await waitForIncomingVoiceReady(state.audio);
      if (!ready) throw new Error("Voice transmission could not be decoded");
    } catch (error) {
      if (activeVoicePlayer === state) activeVoicePlayer = null;
      toast(error.message, true);
      return;
    } finally {
      state.loading = false;
      updateVoicePlayer(button, state);
    }
  }
  if (state.audio.ended) {
    state.audio.currentTime = 0;
    updateVoicePlayer(button, state);
  }
  state.starting = true;
  updateVoicePlayer(button, state);
  if (state.sequence !== sequence || activeVoicePlayer !== state) {
    state.starting = false;
    updateVoicePlayer(button, state);
    return;
  }
  try {
    await state.audio.play();
  } catch {
    if (activeVoicePlayer === state) activeVoicePlayer = null;
    toast("Voice playback was blocked · click again", true);
  } finally {
    state.starting = false;
    updateVoicePlayer(button, state);
  }
}

function eventDescription(event) {
  if (event.type === "navigation.updated") return `Shared route → ${escapeHtml(event.label)}`;
  if (event.type === "navigation.stopped") return "Stopped sharing navigation";
  if (event.type === "chat.message") return escapeHtml(event.message);
  if (event.type === "private.message") {
    return `<span class="private-route">${escapeHtml(privateRouteLabel(event))}</span><br>${escapeHtml(event.message)}`;
  }
  if (event.type === "private.ptt") {
    return `<span class="private-route">${escapeHtml(privateRouteLabel(event))}</span>${voicePlayerMarkup(event)}`;
  }
  if (event.type === "task.created") return `New assignment · ${escapeHtml(event.title)}${event.assignee ? ` · ${escapeHtml(event.assignee)}` : " · OPEN TO TEAM"}`;
  if (event.type === "drawing.created") return `Shared ${event.drawing_type || "trace"}${event.label ? ` · ${event.label}` : ""}`;
  if (event.type === "position.updated" && event.network?.became_active) {
    const minutes = Math.max(60, Math.round(Number(event.network.position_silence_seconds || 3600) / 60));
    const duration = minutes >= 120 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`;
    return `Location sharing resumed after ${duration} without a fix`;
  }
  if (event.type === "position.updated") return "Routine position update";
  if (event.type === "team.joined") return "Joined this team with a verified Reticulum identity";
  if (event.type === "profile.updated") return "Updated callsign, icon, and marker color";
  if (event.type === "task.completed") return `Completed task · ${shortHash(event.task_id, 8)}`;
  if (event.type === "waypoint.arrived") return `${escapeHtml(event.operator_callsign)} reached ${escapeHtml(event.waypoint_label)} · ${Math.round(event.distance_m)} m from marker`;
  if (event.type === "ptt.broadcast") return voicePlayerMarkup(event);
  const report = reportProperties(event);
  if (report.isMapReport) {
    const title = escapeHtml(report.label || event.display_label || event.label);
    const description = event.description && event.description !== event.label ? `<br>${escapeHtml(event.description)}` : "";
    return `${title}${report.reportUrgent ? " · URGENT" : ""}${description}`;
  }
  return `${escapeHtml(event.marker_type.toUpperCase())} · ${escapeHtml(event.display_label || event.label)}<br>${event.lat.toFixed(5)}, ${event.lon.toFixed(5)}`;
}

function intelEvents(events) {
  return events.filter((event) => !event.type.startsWith("navigation.") && (event.type !== "position.updated" || event.network?.became_active === true));
}

function intelEventType(event) {
  if (event.type === "private.message") return "private message";
  if (event.type === "private.ptt") return "private ptt";
  return event.type === "position.updated" && event.network?.became_active ? "operator.active" : event.type;
}

function privateRouteLabel(event) {
  const recipient = event.recipient_hash === localIdentityHash
    ? currentUser.callsign
    : fieldOperators.get(event.recipient_hash)?.callsign || shortHash(event.recipient_hash, 8);
  return `${event.callsign} → ${recipient}`;
}

function combinedCommsEvents(events, mailbox) {
  const personal = localIdentityHash && Array.isArray(mailbox) ? mailbox.filter(event =>
    (event?.type === "private.message" || event?.type === "private.ptt")
    && (event.recipient_hash === localIdentityHash || event.network?.sender_hash === localIdentityHash)) : [];
  return [...events, ...personal].sort((left, right) =>
    Number(right.network?.received_at || right.created_at || 0)
      - Number(left.network?.received_at || left.created_at || 0));
}

function combinedFieldFeedEvents() {
  return combinedCommsEvents(fieldEvents, privateMessages);
}

function arrowGeometry(points) {
  if (!Array.isArray(points) || points.length < 2) return {type: "LineString", coordinates: points || []};
  const start = points[0];
  const end = points[points.length - 1];
  const latitudeScale = Math.max(0.2, Math.cos(((start[1] + end[1]) / 2) * Math.PI / 180));
  const dx = (end[0] - start[0]) * latitudeScale;
  const dy = end[1] - start[1];
  const length = Math.hypot(dx, dy);
  if (length === 0) return {type: "LineString", coordinates: points};
  const head = length * 0.24;
  const ux = dx / length;
  const uy = dy / length;
  const baseX = end[0] * latitudeScale - ux * head;
  const baseY = end[1] - uy * head;
  const wing = head * 0.58;
  const left = [(baseX - uy * wing) / latitudeScale, baseY + ux * wing];
  const right = [(baseX + uy * wing) / latitudeScale, baseY - ux * wing];
  return {type: "MultiLineString", coordinates: [points, [end, left], [end, right]]};
}

function drawingGeometry(event) {
  return event.drawing_type === "arrow"
    ? arrowGeometry(event.points)
    : {type: "LineString", coordinates: event.points};
}

function unitMarkerLayer(id, source) {
  return {
    id,
    type: "symbol",
    source,
    filter: ["in", ["get", "markerType"], ["literal", UNIT_MARKER_TYPES]],
    layout: {
      "icon-image": ["concat", "reticom-", ["get", "markerType"]],
      "icon-size": 1,
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
      "text-field": ["get", "label"],
      "text-size": 11,
      "text-font": ["Noto Sans Regular"],
      "text-offset": [0, 2.05],
      "text-anchor": "top",
    },
    paint: {"text-color": "#d1d0bf", "text-halo-color": "#090c09", "text-halo-width": 1.5},
  };
}

function textMarkerLayer(id, source) {
  return {
    id,
    type: "symbol",
    source,
    filter: ["==", ["get", "markerType"], "text"],
    layout: {"text-field": ["get", "label"], "text-size": 14, "text-font": ["Noto Sans Regular"], "text-allow-overlap": true},
    paint: {"text-color": "#e0dfcf", "text-halo-color": "#090c09", "text-halo-width": 2.5},
  };
}

function tacticalMarkerPointLayer(id, source) {
  return {
    id,
    type: "circle",
    source,
    filter: ["in", ["get", "markerType"], ["literal", TACTICAL_MARKER_TYPES]],
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, ["case", ["has", "markerImage"], 18, 11], 15, ["case", ["has", "markerImage"], 18, 15]],
      "circle-opacity": ["case", ["has", "markerImage"], 0, 1],
      "circle-stroke-opacity": ["case", ["all", ["has", "markerImage"], ["!=", ["get", "reportUrgent"], true]], 0, 1],
      "circle-color": "#090c09",
      "circle-stroke-width": ["case", ["==", ["get", "reportUrgent"], true], 4, 2.5],
      "circle-stroke-color": ["coalesce", ["get", "markerColor"], "#a48d61"],
    },
  };
}

function tacticalMarkerLabelLayer(id, source) {
  return {
    id,
    type: "symbol",
    source,
    filter: ["in", ["get", "markerType"], ["literal", TACTICAL_MARKER_TYPES]],
    layout: {
      ...markerSymbolLayout,
      "text-size": 9,
      "text-font": ["Noto Sans Regular"],
      "text-allow-overlap": true,
      "text-ignore-placement": true,
    },
    paint: {
      "text-color": ["coalesce", ["get", "markerColor"], "#d1d0bf"],
      "text-halo-color": "#090c09",
      "text-halo-width": 1,
    },
  };
}

function tacticalMarkerCaptionLayer(id, source) {
  return {
    id,
    type: "symbol",
    source,
    minzoom: 10,
    filter: ["in", ["get", "markerType"], ["literal", TACTICAL_MARKER_TYPES]],
    layout: {
      "text-field": ["get", "label"],
      "text-size": 11,
      "text-font": ["Noto Sans Regular"],
      "text-offset": [0, 1.8],
      "text-anchor": "top",
      "text-allow-overlap": false,
    },
    paint: {"text-color": "#d1d0bf", "text-halo-color": "#090c09", "text-halo-width": 1.5},
  };
}

let commandAiEnabled = false;
let commandAiReports = {};
let privateAiMarkers = [];
function aiReportLabel(id) {
  const report = commandAiReports[id];
  if (!report) return "";
  if (report.state === "created") return "AI · Marker added";
  if (report.state === "no_marker") return "";
  return `AI · ${report.reason || report.state}`;
}

function feedSummary(event) {
  const type = ({"chat.message": "Message", "ptt.broadcast": "Voice", "private.message": "Private message", "private.ptt": "Private voice"})[event.type] || intelEventType(event).replace(".", " ");
  return `<summary><strong><b class="operator-glyph" style="color:${operatorColor(event.color)}">${operatorGlyph(event.icon)}</b> ${escapeHtml(event.callsign)}</strong>
          <span>${escapeHtml(type)}</span><time>${timeLabel(event.network.received_at)}</time></summary>`;
}

function renderTimeline(events) {
  const visibleEvents = intelEvents(events);
  const expandedProofs = new Set([...$("timeline").querySelectorAll(".event-proof[open]")].map(item => item.dataset.eventId));
  if (!visibleEvents.length) {
    $("timeline").className = "timeline-list empty-copy";
    $("timeline").textContent = "No packets received yet. This view does not seed demo data.";
    return;
  }
  $("timeline").className = "timeline-list";
  $("timeline").innerHTML = visibleEvents.map((event) => `
    <article class="event verified">
      <details class="event-proof feed-proof" data-event-id="${escapeHtml(event.id)}" ${expandedProofs.has(event.id) ? "open" : ""}>
        ${feedSummary(event)}
        <div class="feed-proof-body"><small>Verified · ${shortHash(event.network.sender_hash)}<br>Packet ${shortHash(event.network.packet_hash || "", 8)} · ${escapeHtml(event.network.interface || "Reticulum")}</small>${ownMessageRemoveButton(event)}</div>
      </details>
      <div class="event-body">${eventDescription(event)}</div>
      <div class="event-meta" data-ai-report-id="${escapeHtml(event.id)}">${escapeHtml(aiReportLabel(event.id))}</div>
    </article>`).join("");
}

function currentLocations(events) {
  if (commandDisplay() && activePrivatePeer) events = [...events, ...privateAiMarkers.filter(marker => marker.private_peer === activePrivatePeer.hash).map(marker => ({...marker, display_label: `DM · ${marker.label}`}))];
  const positions = new Map();
  const profiles = new Map();
  const markers = [];
  for (const event of events) {
    const identity = event.network?.sender_hash || event.callsign;
    if (!profiles.has(identity)) profiles.set(identity, {callsign: event.callsign, icon: event.icon || "dot", color: event.color || "moss"});
    if (!Number.isFinite(event.lat) || !Number.isFinite(event.lon)) continue;
    if (event.type === "position.updated") {
      if (!positions.has(identity)) positions.set(identity, []);
      positions.get(identity).push(event);
    } else if (event.type === "marker.created") {
      markers.push(event);
    }
  }
  const current = [];
  positions.forEach((operatorPositions, identity) => {
    const series = displayPositionSeries(operatorPositions);
    if (!series.length) return;
    current.push({...series[series.length - 1], ...profiles.get(identity)});
  });
  return [...current, ...markers];
}

function fieldMapEvents(events) {
  if (!localMapPosition || !localIdentityHash) return events;
  return [
    ...events.filter((event) => !(
      event.type === "position.updated"
      && event.network?.sender_hash === localIdentityHash
    )),
    localMapPosition,
  ];
}

function updateLocalMapPosition(position) {
  const lat = Number(position?.coords?.latitude);
  const lon = Number(position?.coords?.longitude);
  const accuracy = Number(position?.coords?.accuracy);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
  window.RetiumAndroid?.setCompassLocation?.(lat, lon, Number(position.coords.altitude) || 0);
  const now = Math.floor((position.timestamp || Date.now()) / 1000);
  localMapPosition = {
    id: "local-device-position",
    type: "position.updated",
    callsign: currentUser?.callsign || "THIS DEVICE",
    icon: currentUser?.icon || "dot",
    color: currentUser?.color || "moss",
    created_at: now,
    lat,
    lon,
    approximate: Boolean(position.coords.approximate),
    ...(Number.isFinite(accuracy) ? {accuracy} : {}),
    network: {
      verified: false,
      local: true,
      sender_hash: localIdentityHash,
      received_at: now,
      interface: "Device location",
    },
  };
  updateFieldLocationAccuracy();
  if (fieldMapEditor && !fieldMapEditor.locationInfo.classList.contains("hidden")) {
    renderMapLocationDistance(fieldMapEditor, position);
  }
  if (fieldMap) {
    void renderFieldMap(fieldEvents, {preserveView: localMapPositionHasCentered});
    localMapPositionHasCentered = true;
  }
}

function updateFieldLocationAccuracy() {
  const label = $("fieldLocationAccuracy");
  const position = localMapPosition;
  const stale = position && Date.now() / 1000 - position.created_at > 90;
  label.hidden = !nativeLocation || !position || (!position.approximate && !stale && position.accuracy <= 25);
  label.textContent = position && [stale ? "Last fix" : position.approximate ? "Approximate" : "Location",
    Number.isFinite(position.accuracy) ? `±${Math.round(position.accuracy)} m` : "accuracy unavailable"].join(" · ");
}

function nativeMapVisible() {
  return nativeLocationJoined && !commsOnly && !document.hidden && !$("fieldMapPage").classList.contains("hidden");
}

function syncNativeLocationDemand() {
  if (!nativeLocation) return;
  const navigating = nativeLocationJoined && !commsOnly && !document.hidden && Boolean(waypointNavigation);
  nativeLocation.setLocationDemand(nativeLocationJoined, navigating ? "navigation" : nativeMapVisible() ? "map" : "idle");
}

function nativePosition(coords) {
  return Number.isFinite(coords?.latitude) && Number.isFinite(coords?.longitude) ? {coords, timestamp: coords.timestamp} : null;
}

window.retiumAndroidLocation = coords => {
  if (!nativeLocationJoined || commsOnly || document.hidden) return;
  const position = nativePosition(coords);
  if (!position) return;
  if (nativeMapVisible() || waypointNavigation) updateLocalMapPosition(position);
  if (waypointNavigation) updateWaypointNavigation(position);
};

window.retiumAndroidFreshLocation = (id, coords) => {
  if (nativeLocateRequest?.id !== id) return;
  const {complete} = nativeLocateRequest;
  nativeLocateRequest = null;
  complete(nativePosition(coords));
};

function syncLocalMapPosition(joined) {
  if (nativeLocation) {
    nativeLocationJoined = joined;
    if (!joined) {
      localMapPosition = null;
      localMapPositionHasCentered = false;
    } else if (nativeMapVisible() && !localMapPosition) {
      const cached = cachedLocationPosition();
      if (cached) updateLocalMapPosition(cached);
    }
    updateFieldLocationAccuracy();
    syncNativeLocationDemand();
    return;
  }
  if (!joined || commsOnly || !navigator.geolocation) {
    if (localMapWatchId !== null) navigator.geolocation?.clearWatch(localMapWatchId);
    localMapWatchId = null;
    localMapPosition = null;
    localMapPositionHasCentered = false;
    return;
  }
  if (localMapWatchId !== null) return;
  localMapWatchId = navigator.geolocation.watchPosition(
    updateLocalMapPosition,
    () => {},
    {enableHighAccuracy: true, maximumAge: 10_000, timeout: 20_000},
  );
}

function movementTracks(events) {
  const byOperator = new Map();
  events.forEach((event) => {
    if (event.type !== "position.updated" || !Number.isFinite(event.lat) || !Number.isFinite(event.lon)) return;
    const identity = event.network?.sender_hash || event.callsign;
    if (!byOperator.has(identity)) byOperator.set(identity, []);
    byOperator.get(identity).push(event);
  });
  const now = Date.now() / 1000;
  const features = [];
  for (const event of events) {
    const geometry = markerTrail(event);
    if (geometry) features.push({type: "Feature", geometry,
      properties: {kind: "marker-trail", color: tacticalMarker(event.marker_type)?.color || "#d2c49a"}});
  }
  byOperator.forEach((positions, identity) => {
    const series = displayPositionSeries(positions);
    if (!series.length) return;
    const latest = series[series.length - 1];
    const latestTime = locationTime(latest);
    if (now - latestTime > ACTIVE_TRACK_MAX_AGE_SECONDS) return;
    const recent = series.filter((event) => locationTime(event) >= latestTime - TRACK_HISTORY_SECONDS).slice(-TRACK_MAX_POINTS);
    const coordinates = [];
    recent.forEach((event) => {
      const point = [event.lon, event.lat];
      if (!coordinates.length || distanceMeters(coordinates[coordinates.length - 1], point) >= 3) coordinates.push(point);
      else coordinates[coordinates.length - 1] = point;
    });
    const travelled = coordinates.slice(1).reduce((total, point, index) => total + distanceMeters(coordinates[index], point), 0);
    if (coordinates.length < 2 || travelled < 8) return;
    features.push({
      type: "Feature",
      geometry: {type: "LineString", coordinates},
      properties: {id: identity, callsign: latest.callsign, color: operatorColor(latest.color)},
    });
  });
  return {type: "FeatureCollection", features};
}

function movementTrackLayer(id, source) {
  return {
    id,
    type: "line",
    source,
    filter: ["!=", ["get", "kind"], "marker-trail"],
    layout: {"line-cap": "round", "line-join": "round"},
    paint: {
      "line-color": ["coalesce", ["get", "color"], "#82936f"],
      "line-width": ["interpolate", ["linear"], ["zoom"], 6, 2, 15, 4],
      "line-opacity": 0.68,
      "line-dasharray": [2, 1.4],
    },
  };
}

function contactReportText(event) {
  if (event.type === "chat.message") return event.message;
  if (event.type !== "ptt.broadcast") return null;
  const transcript = voiceTranscriptCache.get(event.clip_id);
  return transcript?.status === "ready" ? transcript.text : null;
}

function contactReportFeatures(events) {
  if (commandDisplay() && commandAiEnabled) return {type: "FeatureCollection", features: []};
  const interpretedSources = new Set(events.filter(event => event.type === "marker.created").map(event => event.source_report_id).filter(Boolean));
  events = events.filter(event => !interpretedSources.has(event.id));
  const positions = new Map();
  events.forEach((event) => {
    if (event.type !== "position.updated" || !Number.isFinite(event.lat) || !Number.isFinite(event.lon)) return;
    const identity = event.network?.sender_hash || event.callsign;
    if (!positions.has(identity)) positions.set(identity, []);
    positions.get(identity).push(event);
  });
  positions.forEach((items, identity) => positions.set(identity, displayPositionSeries(items)));
  const features = [];
  const reports = activeAutomaticReports(events
    .filter((event) => ["chat.message", "ptt.broadcast"].includes(event.type))
    .map((event) => ({
      id: event.id,
      callsign: event.callsign,
      senderHash: event.network?.sender_hash || event.callsign,
      createdAt: event.created_at,
      message: contactReportText(event),
      event,
    })));
  reports.forEach((item) => {
    const {event, report, message: reportMessage} = item;
    const identity = event.network?.sender_hash || event.callsign;
    const originEvent = automaticReportOrigin(report, event, positions);
    if (!originEvent) return;
    const origin = [originEvent.lon, originEvent.lat];
    features.push(...buildAutomaticReportFeatures(report, origin, {
      landmarkLocation: resolveReportLandmark(report, origin),
      id: event.id,
      callsign: event.callsign,
      senderHash: identity,
      createdAt: event.created_at,
      message: reportMessage,
      removable: role === "gateway" || currentTeamAdmin || identity === localIdentityHash,
    }));
  });
  return {type: "FeatureCollection", features};
}

function contactRouteLayer(id, source) {
  return {
    id, type: "line", source,
    filter: ["==", ["get", "kind"], "route"],
    layout: {"line-cap": "round", "line-join": "round"},
    paint: {"line-color": ["get", "color"], "line-width": 4, "line-opacity": 0.92},
  };
}

function contactPointLayer(id, source) {
  return {
    id, type: "symbol", source,
    filter: ["==", ["get", "kind"], "contact"],
    layout: {
      "icon-image": "reticom-contact", "icon-size": 1,
      "icon-allow-overlap": true, "icon-ignore-placement": true,
      "text-field": ["get", "label"], "text-size": 11,
      "text-font": ["Noto Sans Regular"],
      "text-offset": [0, 2.15], "text-anchor": "top",
    },
    paint: {"text-color": ["get", "color"], "text-halo-color": "#090c09", "text-halo-width": 2},
  };
}

function automaticReportAreaLayer(id, source) {
  return {
    id, type: "fill", source,
    filter: ["==", ["get", "kind"], "auto-area"],
    paint: {
      "fill-color": ["coalesce", ["get", "color"], "#c46855"],
      "fill-opacity": ["match", ["get", "areaStyle"], "uncertain", 0.12, "search", 0.08, 0.16],
    },
  };
}

function automaticReportAreaOutlineLayer(id, source) {
  return {
    id, type: "line", source,
    filter: ["==", ["get", "kind"], "auto-area"],
    layout: {"line-cap": "round", "line-join": "round"},
    paint: {
      "line-color": ["coalesce", ["get", "color"], "#c46855"],
      "line-width": 2,
      "line-opacity": 0.82,
      "line-dasharray": [2, 1.5],
    },
  };
}

function automaticReportLineLayer(id, source) {
  return {
    id, type: "line", source,
    filter: ["==", ["get", "kind"], "auto-line"],
    layout: {"line-cap": "round", "line-join": "round"},
    paint: {
      "line-color": ["coalesce", ["get", "color"], "#c46855"],
      "line-width": ["match", ["get", "lineStyle"], "blocked", 5, "phase", 4, 3],
      "line-opacity": 0.9,
      "line-dasharray": [2, 1.25],
    },
  };
}

function automaticReportPointLayer(id, source) {
  return {
    id, type: "circle", source,
    filter: ["==", ["get", "kind"], "auto-point"],
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, 10, 15, 15],
      "circle-color": "#090c09",
      "circle-stroke-width": 2.5,
      "circle-stroke-color": ["coalesce", ["get", "color"], "#c46855"],
      "circle-opacity": ["coalesce", ["get", "fadeOpacity"], 0.94],
    },
  };
}

function automaticReportLabelLayer(id, source) {
  return {
    id, type: "symbol", source,
    filter: ["==", ["get", "kind"], "auto-point"],
    layout: {
      ...markerSymbolLayout,
      "text-font": ["Noto Sans Regular"],
      "text-size": ["interpolate", ["linear"], ["zoom"], 5, 8, 15, 10],
      "text-letter-spacing": -0.04,
      "text-allow-overlap": true,
      "text-ignore-placement": true,
    },
    paint: {
      "text-color": ["coalesce", ["get", "color"], "#c46855"],
      "icon-opacity": ["coalesce", ["get", "fadeOpacity"], 0.94],
      "text-opacity": ["coalesce", ["get", "fadeOpacity"], 0.94],
    },
  };
}

function automaticReportCaptionLayer(id, source) {
  return {
    id, type: "symbol", source,
    filter: ["==", ["get", "kind"], "auto-point"],
    minzoom: 10,
    layout: {
      "text-field": ["get", "label"],
      "text-font": ["Noto Sans Regular"],
      "text-size": 10,
      "text-offset": [0, 1.9],
      "text-anchor": "top",
      "text-allow-overlap": false,
    },
    paint: {
      "text-color": "#d6d4c5",
      "text-opacity": ["coalesce", ["get", "fadeOpacity"], 0.94],
      "text-halo-color": "#090c09",
      "text-halo-width": 2,
    },
  };
}

function emptyFeatureCollection() {
  return {type: "FeatureCollection", features: []};
}

function addMgrsGridLayers(map, prefix) {
  const source = `${prefix}-mgrs-grid`;
  const labels = `${prefix}-mgrs-labels`;
  const daylight = mapStyleMode === "hiking-light";
  map.addSource(source, {type: "geojson", data: emptyFeatureCollection()});
  map.addSource(labels, {type: "geojson", data: emptyFeatureCollection()});
  map.addLayer({
    id: source,
    type: "line",
    source,
    layout: {visibility: mapGridEnabled ? "visible" : "none"},
    paint: {
      "line-color": daylight ? "#747365" : "#8f8b69",
      "line-width": ["interpolate", ["linear"], ["zoom"], 3, 0.55, 15, 1.15],
      "line-opacity": ["interpolate", ["linear"], ["zoom"], 2, 0.34, 15, 0.58],
      "line-dasharray": [2, 2],
    },
  });
  map.addLayer({
    id: labels,
    type: "symbol",
    source: labels,
    layout: {
      visibility: mapGridEnabled ? "visible" : "none",
      "text-field": ["get", "label"],
      "text-size": ["interpolate", ["linear"], ["zoom"], 3, 9, 15, 11],
      "text-font": ["Noto Sans Regular"],
      "text-allow-overlap": false,
      "text-ignore-placement": false,
    },
    paint: {"text-color": daylight ? "#5d5a4d" : "#aaa681", "text-opacity": daylight ? .72 : .4, "text-halo-color": daylight ? "#f5f1e5" : "#090c09", "text-halo-width": 1.4},
  });
}

function formatMgrsReference(reference) {
  const compact = String(reference || "").replaceAll(" ", "").toUpperCase();
  const match = compact.match(/^(\d{1,2}[C-HJ-NP-X]|[ABYZ])([A-HJ-NP-Z]{2})(\d*)$/);
  if (!match) return compact;
  const zone = /^\d/.test(match[1]) ? match[1].replace(/^\d+/, (digits) => digits.padStart(2, "0")) : match[1];
  if (!match[3]) return `${zone} ${match[2]}`;
  const half = match[3].length / 2;
  return `${zone} ${match[2]} ${match[3].slice(0, half)} ${match[3].slice(half)}`;
}

function gridDefinitionForZoom(zoom) {
  if (zoom >= 15) return {meters: 100, precision: 3};
  if (zoom >= 12) return {meters: 1000, precision: 2};
  if (zoom >= 9) return {meters: 10000, precision: 1};
  return {meters: 100000, precision: 0};
}

async function mgrsLibrary() {
  if (!mgrsLibraryPromise) mgrsLibraryPromise = import(MGRS_URL).then((module) => module.default);
  return mgrsLibraryPromise;
}

function mgrsCenterPrecision(zoom) {
  if (zoom >= 16) return 5;
  if (zoom >= 14) return 4;
  if (zoom >= 11) return 3;
  if (zoom >= 8) return 2;
  return 1;
}

function geographicZoneGrid(map, mgrs) {
  const bounds = map.getBounds();
  const west = Math.max(-180, bounds.getWest());
  const east = Math.min(180, bounds.getEast());
  const south = Math.max(-90, bounds.getSouth());
  const north = Math.min(90, bounds.getNorth());
  const lines = [];
  const labels = [];
  for (let longitude = Math.ceil(west / 6) * 6; longitude <= east; longitude += 6) {
    lines.push({type: "Feature", geometry: {type: "LineString", coordinates: [[longitude, south], [longitude, north]]}, properties: {}});
  }
  const bandEdges = [-80, -72, -64, -56, -48, -40, -32, -24, -16, -8, 0, 8, 16, 24, 32, 40, 48, 56, 64, 72, 84];
  bandEdges.filter((latitude) => latitude >= south && latitude <= north).forEach((latitude) => {
    lines.push({type: "Feature", geometry: {type: "LineString", coordinates: [[west, latitude], [east, latitude]]}, properties: {}});
  });
  if (map.getZoom() >= 2.5) {
    const firstZone = Math.max(1, Math.floor((west + 180) / 6) + 1);
    const lastZone = Math.min(60, Math.floor((east + 180) / 6) + 1);
    for (let zone = firstZone; zone <= lastZone && labels.length < 70; zone += 1) {
      const longitude = -180 + (zone - 0.5) * 6;
      for (let latitude = Math.max(-76, Math.ceil((south + 76) / 8) * 8 - 76); latitude <= Math.min(80, north); latitude += 8) {
        try {
          const reference = formatMgrsReference(mgrs.forward([longitude, latitude], 0));
          labels.push({type: "Feature", geometry: {type: "Point", coordinates: [longitude, latitude]}, properties: {label: reference.split(" ")[0]}});
        } catch {
          // Polar UPS references remain available in the center readout.
        }
      }
    }
  }
  return {lines: {type: "FeatureCollection", features: lines}, labels: {type: "FeatureCollection", features: labels}};
}

function projectedMgrsGrid(map, mgrs) {
  const bounds = map.getBounds();
  const center = map.getCenter();
  const projection = mgrs.UTMUPS.forward(center.lat, center.lng, false, false);
  const forcedZone = projection.zone || false;
  const corners = [
    [bounds.getWest(), bounds.getSouth()], [bounds.getWest(), bounds.getNorth()],
    [bounds.getEast(), bounds.getSouth()], [bounds.getEast(), bounds.getNorth()],
  ].map(([longitude, latitude]) => mgrs.UTMUPS.forward(latitude, longitude, forcedZone, false));
  let minX = Math.min(...corners.map((point) => point.x));
  let maxX = Math.max(...corners.map((point) => point.x));
  let minY = Math.min(...corners.map((point) => point.y));
  let maxY = Math.max(...corners.map((point) => point.y));
  let {meters, precision} = gridDefinitionForZoom(map.getZoom());
  while ((maxX - minX + maxY - minY) / meters > 90) {
    meters *= 10;
    precision = Math.max(0, precision - 1);
  }
  minX = Math.floor(minX / meters) * meters;
  maxX = Math.ceil(maxX / meters) * meters;
  minY = Math.floor(minY / meters) * meters;
  maxY = Math.ceil(maxY / meters) * meters;
  const lines = [];
  const labels = [];
  const reverse = (x, y) => {
    const point = mgrs.UTMUPS.reverse(projection.zone, projection.northp, x, y, false);
    return [point.lon, point.lat];
  };
  const sampledLine = (fixed, start, end, vertical) => {
    const coordinates = [];
    for (let index = 0; index <= 12; index += 1) {
      const variable = start + (end - start) * index / 12;
      try { coordinates.push(vertical ? reverse(fixed, variable) : reverse(variable, fixed)); } catch { /* Outside this projection. */ }
    }
    return coordinates;
  };
  for (let x = minX; x <= maxX; x += meters) {
    const coordinates = sampledLine(x, minY, maxY, true);
    if (coordinates.length > 1) lines.push({type: "Feature", geometry: {type: "LineString", coordinates}, properties: {}});
  }
  for (let y = minY; y <= maxY; y += meters) {
    const coordinates = sampledLine(y, minX, maxX, false);
    if (coordinates.length > 1) lines.push({type: "Feature", geometry: {type: "LineString", coordinates}, properties: {}});
  }
  for (let x = minX; x < maxX && labels.length < 36; x += meters) {
    for (let y = minY; y < maxY && labels.length < 36; y += meters) {
      try {
        const point = reverse(x + meters / 2, y + meters / 2);
        if (point[0] < bounds.getWest() || point[0] > bounds.getEast() || point[1] < bounds.getSouth() || point[1] > bounds.getNorth()) continue;
        labels.push({type: "Feature", geometry: {type: "Point", coordinates: point}, properties: {label: formatMgrsReference(mgrs.forward(point, precision))}});
      } catch {
        // A neighbouring projection zone will replace invalid edge cells after panning.
      }
    }
  }
  return {lines: {type: "FeatureCollection", features: lines}, labels: {type: "FeatureCollection", features: labels}};
}

async function refreshMgrsGrid(map, prefix, referenceId) {
  if (!map.getSource(`${prefix}-mgrs-grid`)) return;
  const reference = $(referenceId);
  try {
    const mgrs = await mgrsLibrary();
    const center = map.getCenter();
    const centerReference = mgrs.forward([center.lng, center.lat], mgrsCenterPrecision(map.getZoom()));
    reference.textContent = `MGRS ${formatMgrsReference(centerReference)}`;
    reference.dataset.reference = centerReference;
    reference.title = "Copy MGRS reference at map centre";
    if (!mapGridEnabled) return;
    const bounds = map.getBounds();
    const wideView = map.getZoom() < 6 || bounds.getEast() - bounds.getWest() > 18;
    const data = wideView ? geographicZoneGrid(map, mgrs) : projectedMgrsGrid(map, mgrs);
    map.getSource(`${prefix}-mgrs-grid`)?.setData(data.lines);
    map.getSource(`${prefix}-mgrs-labels`)?.setData(data.labels);
  } catch {
    reference.textContent = "MGRS UNAVAILABLE";
    reference.removeAttribute("data-reference");
  }
}

function installMgrsGrid(map, prefix, referenceId) {
  let timer = null;
  const update = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => refreshMgrsGrid(map, prefix, referenceId), 80);
  };
  map.on("moveend", update);
  map.on("zoomend", update);
  map._reticomGridUpdate = update;
  update();
}

function setMgrsGridVisibility(map, prefix) {
  [`${prefix}-mgrs-grid`, `${prefix}-mgrs-labels`].forEach((layer) => {
    if (map.getLayer(layer)) map.setLayoutProperty(layer, "visibility", mapGridEnabled ? "visible" : "none");
  });
  if (mapGridEnabled) map._reticomGridUpdate?.();
}

function toggleMapGrid() {
  saveMapGridPreference(!mapGridEnabled);
  updateMapGridUi();
  if (operationalMap) setMgrsGridVisibility(operationalMap, "verified");
  if (fieldMap) setMgrsGridVisibility(fieldMap, "field");
  toast(mapGridEnabled ? "MGRS grid active" : "MGRS grid hidden");
}

async function copyGridReference(button) {
  const reference = button.dataset.reference;
  if (!reference) return;
  try {
    await navigator.clipboard.writeText(reference);
    toast(`${formatMgrsReference(reference)} copied`);
  } catch {
    toast("Could not copy MGRS reference", true);
  }
}

function addOperationalMapLayers(map) {
  addMarkerImages(map);
  addMgrsGridLayers(map, "verified");
  map.addSource("verified-events", {type: "geojson", data: {type: "FeatureCollection", features: []}});
  map.addSource("verified-tracks", {type: "geojson", data: {type: "FeatureCollection", features: []}});
  map.addSource("verified-contacts", {type: "geojson", data: {type: "FeatureCollection", features: []}});
  map.addSource("verified-drawings", {type: "geojson", data: {type: "FeatureCollection", features: []}});
  map.addSource("verified-draw-preview", {type: "geojson", data: {type: "FeatureCollection", features: []}});
  addDrawingDecorationLayers(map, "verified-drawings");
  addDrawingDecorationLayers(map, "verified-draw-preview");
  map.addLayer(automaticReportAreaLayer("verified-automatic-areas", "verified-contacts"));
  map.addLayer(automaticReportAreaOutlineLayer("verified-automatic-area-outlines", "verified-contacts"));
  map.addLayer(markerTrailLayer("verified-marker-trails", "verified-tracks"));
  map.addLayer(movementTrackLayer("verified-tracks", "verified-tracks"));
  addNavigationLayers(map);
  map.addLayer({
    id: "verified-drawings",
    type: "line",
    source: "verified-drawings",
    paint: {
      "line-color": ["coalesce", ["get", "color"], "#a48d61"],
      "line-width": 3,
      "line-opacity": 0.9,
    },
    layout: {"line-cap": "round", "line-join": "round"},
  });
  map.addLayer(contactRouteLayer("verified-contact-routes", "verified-contacts"));
  map.addLayer(automaticReportLineLayer("verified-automatic-lines", "verified-contacts"));
  map.addLayer(unitMarkerLayer("verified-unit-symbols", "verified-events"));
  map.addLayer(textMarkerLayer("verified-map-text", "verified-events"));
  map.addLayer(tacticalMarkerPointLayer("verified-tactical-points", "verified-events"));
  map.addLayer(tacticalMarkerLabelLayer("verified-tactical-symbols", "verified-events"));
  map.addLayer(tacticalMarkerCaptionLayer("verified-tactical-captions", "verified-events"));
  map.addLayer(contactPointLayer("verified-contact-points", "verified-contacts"));
  map.addLayer({
    id: "verified-draw-preview",
    type: "line",
    source: "verified-draw-preview",
    paint: {"line-color": ["get", "color"], "line-width": 3, "line-opacity": 0.95, "line-dasharray": [1, 1]},
    layout: {"line-cap": "round", "line-join": "round"},
  });
  map.addLayer({
    id: "verified-points",
    type: "circle",
    source: "verified-events",
    paint: {
      "circle-radius": ["case", ["==", ["get", "kind"], "operator"], 7, 6],
      "circle-color": ["case", ["==", ["get", "kind"], "operator"], ["coalesce", ["get", "color"], "#82936f"], "#a48d61"],
      "circle-stroke-width": 2,
      "circle-stroke-color": "#111711",
    },
    filter: ["all",
      ["!", ["in", ["get", "markerType"], ["literal", SYMBOL_MARKER_TYPES]]],
      ["!=", ["get", "markerType"], "waypoint"],
    ],
  });
  map.addLayer({
    id: "verified-labels",
    type: "symbol",
    source: "verified-events",
    layout: {
      "text-field": ["get", "label"],
      "text-size": 12,
      "text-font": ["Noto Sans Regular"],
      "text-offset": [0, 1.7],
      "text-anchor": "top",
      "text-allow-overlap": false,
    },
    filter: ["all",
      ["!", ["in", ["get", "markerType"], ["literal", SYMBOL_MARKER_TYPES]]],
      ["!=", ["get", "markerType"], "waypoint"],
    ],
    paint: {"text-color": "#d1d0bf", "text-halo-color": "#111711", "text-halo-width": 1.5},
  });
  map.addLayer(automaticReportPointLayer("verified-automatic-points", "verified-contacts"));
  map.addLayer(automaticReportLabelLayer("verified-automatic-symbols", "verified-contacts"));
  map.addLayer(automaticReportCaptionLayer("verified-automatic-captions", "verified-contacts"));
}

function addFieldMapLayers(map) {
  const daylight = mapStyleMode === "hiking-light";
  addMarkerImages(map);
  addMgrsGridLayers(map, "field");
  map.addSource("field-events", {type: "geojson", data: {type: "FeatureCollection", features: []}});
  map.addSource("field-tracks", {type: "geojson", data: {type: "FeatureCollection", features: []}});
  map.addSource("field-contacts", {type: "geojson", data: {type: "FeatureCollection", features: []}});
  map.addSource("field-drawings", {type: "geojson", data: {type: "FeatureCollection", features: []}});
  map.addSource("field-draw-preview", {type: "geojson", data: {type: "FeatureCollection", features: []}});
  addDrawingDecorationLayers(map, "field-drawings");
  addDrawingDecorationLayers(map, "field-draw-preview");
  map.addSource("field-bearing", {type: "geojson", data: {type: "FeatureCollection", features: []}});
  map.addLayer(automaticReportAreaLayer("field-automatic-areas", "field-contacts"));
  map.addLayer(automaticReportAreaOutlineLayer("field-automatic-area-outlines", "field-contacts"));
  map.addLayer({
    id: "field-bearing-aura",
    type: "line",
    source: "field-bearing",
    layout: {"line-cap": "butt"},
    paint: {
      "line-color": daylight ? "#fff8e4" : "#c6c39b",
      "line-width": ["interpolate", ["linear"], ["zoom"], 5, 4, 16, daylight ? 5 : 8],
      "line-opacity": daylight ? 0.9 : 0.08,
      "line-blur": daylight ? 0 : 3,
    },
  });
  map.addLayer({
    id: "field-bearing-ray",
    type: "line",
    source: "field-bearing",
    layout: {"line-cap": "butt"},
    paint: {
      "line-color": daylight ? "#24474b" : "#d2cfaa",
      "line-width": ["interpolate", ["linear"], ["zoom"], 5, daylight ? 2 : 1, 16, daylight ? 2.8 : 1.6],
      "line-opacity": daylight ? 0.94 : 0.42,
    },
  });
  map.addLayer(markerTrailLayer("field-marker-trails", "field-tracks"));
  map.addLayer(movementTrackLayer("field-tracks", "field-tracks"));
  addNavigationLayers(map);
  map.addLayer({
    id: "field-drawings",
    type: "line",
    source: "field-drawings",
    paint: {"line-color": ["coalesce", ["get", "color"], "#a48d61"], "line-width": 3, "line-opacity": 0.9},
    layout: {"line-cap": "round", "line-join": "round"},
  });
  map.addLayer(contactRouteLayer("field-contact-routes", "field-contacts"));
  map.addLayer(automaticReportLineLayer("field-automatic-lines", "field-contacts"));
  map.addLayer(unitMarkerLayer("field-unit-symbols", "field-events"));
  map.addLayer(textMarkerLayer("field-map-text", "field-events"));
  map.addLayer(tacticalMarkerPointLayer("field-tactical-points", "field-events"));
  map.addLayer(tacticalMarkerLabelLayer("field-tactical-symbols", "field-events"));
  map.addLayer(tacticalMarkerCaptionLayer("field-tactical-captions", "field-events"));
  map.addLayer(contactPointLayer("field-contact-points", "field-contacts"));
  map.addLayer({
    id: "field-draw-preview",
    type: "line",
    source: "field-draw-preview",
    paint: {"line-color": ["get", "color"], "line-width": 3, "line-opacity": 0.95, "line-dasharray": [1, 1]},
    layout: {"line-cap": "round", "line-join": "round"},
  });
  map.addLayer({
    id: "field-points",
    type: "circle",
    source: "field-events",
    paint: {
      "circle-radius": ["case", ["==", ["get", "kind"], "operator"], 8, 6],
      "circle-color": ["case", ["==", ["get", "kind"], "operator"], ["coalesce", ["get", "color"], "#82936f"], "#a48d61"],
      "circle-stroke-width": 2,
      "circle-stroke-color": "#090c09",
    },
    filter: ["all",
      ["!", ["in", ["get", "markerType"], ["literal", SYMBOL_MARKER_TYPES]]],
      ["!=", ["get", "markerType"], "waypoint"],
    ],
  });
  map.addLayer({
    id: "field-labels",
    type: "symbol",
    source: "field-events",
    filter: ["all",
      ["!", ["in", ["get", "markerType"], ["literal", SYMBOL_MARKER_TYPES]]],
      ["!=", ["get", "markerType"], "waypoint"],
    ],
    layout: {"text-field": ["get", "label"], "text-size": 12, "text-font": ["Noto Sans Regular"], "text-offset": [0, 1.7], "text-anchor": "top"},
    paint: {"text-color": "#d1d0bf", "text-halo-color": "#090c09", "text-halo-width": 1.5},
  });
  map.addLayer(automaticReportPointLayer("field-automatic-points", "field-contacts"));
  map.addLayer(automaticReportLabelLayer("field-automatic-symbols", "field-contacts"));
  map.addLayer(automaticReportCaptionLayer("field-automatic-captions", "field-contacts"));
}

function addNavigationLayers(map) {
  const source = "field-navigation";
  map.addSource(source, {type: "geojson", data: {type: "FeatureCollection", features: []}});
  const route = ["==", ["get", "mode"], "route"];
  const layout = {"line-cap": "round", "line-join": "round"};
  map.addLayer({id: `${source}-route-casing`, type: "line", source, filter: route, layout,
    paint: {"line-color": "#111711", "line-width": 7, "line-opacity": .88}});
  map.addLayer({id: `${source}-route`, type: "line", source, filter: route, layout,
    paint: {"line-color": "#b4aa73", "line-width": 4, "line-opacity": .98}});
  map.addLayer({id: source, type: "line", source, filter: ["!=", ["get", "mode"], "route"],
    paint: {"line-color": "#b09a62", "line-width": 3, "line-opacity": .95, "line-dasharray": [2, 1.5]},
    layout: {"line-cap": "round"}});
}

function replaceMapStyle(map, addLayers) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => finish(new Error("Map style timed out")), 15000);
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve();
    };
    map.once("style.load", () => {
      try {
        addLayers(map);
        finish();
      } catch (error) {
        finish(error);
      }
    });
    try {
      map.setStyle(mapStyleDefinition(), {diff: false});
    } catch (error) {
      finish(error);
    }
  });
}

async function toggleMapStyle(requestedMode) {
  if (mapStyleSwitching) return;
  const next = nextMapStyle(mapStyleMode, requestedMode, navigator.onLine);
  if (next === mapStyleMode) return;
  mapStyleSwitching = true;
  const operationalCamera = operationalMap ? captureMapCamera(operationalMap) : null;
  const fieldCamera = fieldMap ? captureMapCamera(fieldMap) : null;
  const buttons = [$("commandMapStyleToggle"), $("fieldMapStyleToggle")].filter(Boolean);
  buttons.forEach((button) => { button.disabled = true; });
  mapStyleMode = next;
  saveMapStylePreference(mapStyleMode);
  window.dispatchEvent(new CustomEvent("reticom-map-style", {detail: mapStyleMode}));
  updateMapStyleUi();
  try {
    const replacements = [];
    if (operationalMap) replacements.push(replaceMapStyle(operationalMap, addOperationalMapLayers));
    if (fieldMap) replacements.push(replaceMapStyle(fieldMap, addFieldMapLayers));
    await Promise.all(replacements);
    lastFieldMapSignature = "";
    if (operationalMap) await renderMap(commandEvents, {preserveView: true});
    if (fieldMap) await renderFieldMap(fieldEvents, {preserveView: true});
    restoreMapCamera(operationalMap, operationalCamera);
    restoreMapCamera(fieldMap, fieldCamera);
    operationalMap?._reticomGridUpdate?.();
    fieldMap?._reticomGridUpdate?.();
    updateDrawPreview(commandMapEditor);
    updateDrawPreview(fieldMapEditor);
    toast(`${MAP_STYLES.find(style => style.id === mapStyleMode).label} map active`);
  } catch {
    toast("Map style could not be loaded", true);
  } finally {
    mapStyleSwitching = false;
    buttons.forEach((button) => { button.disabled = false; });
  }
}

async function ensureMap() {
  if (operationalMap) return operationalMap;
  if (mapReady) return mapReady;
  mapReady = (async () => {
    const {Map: LibreMap, Marker, NavigationControl, Popup} = await import(MAPLIBRE_URL);
    mapMarkerClass = Marker;
    mapPopupClass = Popup;
    const map = new LibreMap({
      container: "mapCanvas",
      transformRequest: (url) => ({url: apiUrl(url)}),
      style: mapStyleDefinition(),
      center: [0, 18],
      zoom: 1.25,
      pitchWithRotate: false,
      dragRotate: false,
      attributionControl: false,
      locale: {"NavigationControl.ResetBearing": "North Up"},
    });
    map.addControl(new NavigationControl(), "top-right");
    addThreeDControl(map, "top-right", {pointSource: "verified-events", locate: locateInThreeD,
      places: intelPacks.places,
      pathSources: ["verified-tracks", "shared-navigation", "field-navigation", "verified-drawings", "verified-draw-preview"],
      drawingSources: ["verified-drawings"],
      mountReports: (dialog, feedback, terrain) => mountThreeDMapReports(commandMapEditor, dialog, feedback, terrain),
      addWaypoint: (location, button) => saveWaypoint("command", location, button)});
    await new Promise((resolve, reject) => {
      const onError = event => {
        if (event.sourceId === HIKING_RELIEF) return;
        map.off("error", onError);
        reject(event.error || new Error("Basemap failed to load"));
      };
      map.once("load", () => { map.off("error", onError); resolve(); });
      map.on("error", onError);
    });
    addOperationalMapLayers(map);
    intelPacks.attachMap(map, {Popup});
    mapFiles.attach(map, Popup);
    sharedNavigation.attachMap(map, Popup);
    operationalMap = map;
    commandPointing = new HeadingOverlay(map, pointingTracker, () => localIdentityHash);
    map.on("moveend", updateOfflineMapEstimate);
    installMgrsGrid(map, "verified", "commandGridReference");
    commandMapEditor = createMapEditor(map, {
      menuId: "commandMapRadialMenu",
      contextMenuId: "commandMapContextMenu",
      paletteId: "commandMapMarkerPalette",
      controlsId: "commandMapDrawControls",
      textComposerId: "commandMapTextComposer",
      previewSource: "verified-draw-preview",
      scope: "command",
    });
    installMapFeatureInteractions(map, Popup, ["verified-points", "verified-unit-symbols", "verified-map-text", "verified-tactical-points", "verified-tactical-symbols", "verified-contact-points", "verified-automatic-points", "verified-automatic-areas", "verified-automatic-lines"], "verified-drawings");
    installMapEditorGestures(commandMapEditor);
    return map;
  })();
  return mapReady;
}

async function renderMap(events, {preserveView = false} = {}) {
  const locations = currentLocations(events);
  const drawings = events.filter((event) => event.type === "drawing.created");
  const contacts = contactReportFeatures(events);
  const verifiedCount = locations.length + drawings.length;
  $("mapEmpty").classList.toggle("hidden", verifiedCount > 0);
  $("mapBounds").textContent = verifiedCount ? `${verifiedCount} VERIFIED` : "WORLD";
  try {
    const map = await ensureMap();
    syncWaypointMarkers(map, locations);
    commandPointing?.setOperators(locations.map(event => ({...event, headingColor: operatorColor(event.color)})));
    const features = locations.map((event) => {
      const marker = tacticalMarker(event.marker_type);
      return {
        type: "Feature",
        geometry: {type: "Point", coordinates: [event.lon, event.lat]},
        properties: {
        id: event.id,
        kind: event.type === "position.updated" ? "operator" : "marker",
        ...(event.type === "position.updated" ? {observedAt: locationTime(event)} : {}),
        label: event.type === "position.updated" ? `${operatorGlyph(event.icon)} ${event.callsign}` : event.display_label || event.label,
        color: operatorColor(event.color),
        mapKind: event.type === "marker.created" ? "marker" : "operator",
        markerType: event.marker_type || "",
        symbol: marker?.symbol || "",
        markerColor: marker?.color || "",
        senderHash: event.network?.sender_hash || "",
        callsign: event.callsign || "",
        movable: event.movable === true, moveId: event.position_view?.update_id || "",
        removable: event.type === "marker.created" && !event.private_ai && (currentTeamAdmin || event.network?.sender_hash === localIdentityHash),
        ...reportProperties(event),
        },
      };
    });
    map.getSource("verified-events").setData({type: "FeatureCollection", features});
    operatorFocusByMap.get(map)?.update(locations);
    if (waypointNavigation?.targetKind === "operator") updateOperatorNavigationTarget(locations);
    if (waypointNavigation && commandDisplay()) renderWaypointNavigationLine();
    map.getSource("verified-tracks").setData(movementTracks(events));
    map.getSource("verified-contacts").setData(contacts);
    map.getSource("verified-drawings").setData({
      type: "FeatureCollection",
      features: drawings.flatMap((event) => drawingFeatures(event, {
          id: event.id,
          color: operatorColor(event.color),
          kind: "drawing",
          mapKind: "drawing",
          drawingType: event.drawing_type || "trace",
          label: event.drawing_type === "arrow" ? "DIRECTION ARROW" : "FREEHAND TRACE",
          removable: currentTeamAdmin || event.network?.sender_hash === localIdentityHash,
        }, drawingGeometry(event))),
    });
    const coordinates = [
      ...locations.map((event) => [event.lon, event.lat]),
      ...drawings.flatMap((event) => event.points),
      ...contacts.features.filter((feature) => feature.geometry.type === "Point").map((feature) => feature.geometry.coordinates),
    ];
    if (!preserveView && shouldInitiallyFrameMap(commandMapHasFramedData, coordinates.length)) {
      commandMapHasFramedData = true;
      if (commandMapEditor?.drawMode || movingMapPoint(map) || operatorFocusByMap.get(map)?.following || waypointNavigation) return;
      const lons = coordinates.map((point) => point[0]);
      const lats = coordinates.map((point) => point[1]);
      const bounds = [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]];
      map.fitBounds(bounds, {padding: 72, maxZoom: 15, duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 500});
    }
  } catch (error) {
    $("mapEmpty").classList.remove("hidden");
    $("mapEmpty").querySelector("b").textContent = "BASEMAP OFFLINE";
    $("mapEmpty").querySelector("span").textContent = "Reticulum remains active. Reconnect to load geographic tiles; offline map packages are not installed yet.";
  }
}

async function ensureFieldMap() {
  if (commsOnly) throw new Error("Map paused");
  if (fieldMap) return fieldMapReady || fieldMap;
  if (fieldMapReady) return fieldMapReady;
  fieldMapReady = (async () => {
    const {Map: LibreMap, Marker, NavigationControl, Popup} = await import(MAPLIBRE_URL);
    if (commsOnly) throw new Error("Map paused");
    mapMarkerClass = Marker;
    mapPopupClass = Popup;
    const createMap = (style) => new LibreMap({
        container: "fieldMapCanvas",
        transformRequest: (url) => ({url: apiUrl(url)}),
        style,
        center: [4.3, 51.5],
        zoom: 9,
        pitchWithRotate: false,
        dragRotate: false,
        attributionControl: false,
        locale: {"NavigationControl.ResetBearing": "North Up"},
      });
    const waitForMap = (candidate) => new Promise((resolve, reject) => {
      startingFieldMap = candidate;
      let settled = false;
      const finish = (callback, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        candidate.off("style.load", onStyleLoad);
        candidate.off("error", onError);
        candidate.off("remove", onRemove);
        startingFieldMap = null;
        callback(value);
      };
      const onStyleLoad = () => finish(resolve, candidate);
      const onRemove = () => finish(reject, new Error("Map paused"));
      const onError = (event) => { if (event.sourceId !== HIKING_RELIEF) finish(reject, event.error || new Error("Basemap failed to load")); };
      const timeout = setTimeout(
        () => finish(reject, new Error("Basemap startup timed out")),
        MAP_START_TIMEOUT_MS,
      );
      candidate.on("style.load", onStyleLoad);
      candidate.on("error", onError);
      candidate.on("remove", onRemove);
    });
    let map = createMap(mapStyleDefinition());
    try {
      await waitForMap(map);
    } catch (error) {
      if (commsOnly) throw error;
      map.remove();
      const fallback = navigator.onLine && !MAP_STYLES.find(style => style.id === mapStyleMode)?.imagery ? "satellite" : "hiking";
      if (mapStyleMode === fallback) throw error;
      map = createMap(mapStyleDefinition(fallback));
      await waitForMap(map);
      mapStyleMode = fallback;
      saveMapStylePreference(mapStyleMode);
      updateMapStyleUi();
    }
    map.addControl(new NavigationControl(), "top-right");
    addThreeDControl(map, "top-right", {pointSource: "field-events", locate: locateInThreeD,
      places: intelPacks.places,
      pathSources: ["field-tracks", "shared-navigation", "field-navigation", "field-drawings", "field-draw-preview"],
      drawingSources: ["field-drawings"],
      mountReports: (dialog, feedback, terrain) => mountThreeDMapReports(fieldMapEditor, dialog, feedback, terrain),
      addWaypoint: (location, button) => saveWaypoint("field", location, button)});
    addFieldMapLayers(map);
    intelPacks.attachMap(map, {Popup});
    mapFiles.attach(map, Popup);
    if (commsOnly) intelPacks.setMapPaused(map, true);
    sharedNavigation.attachMap(map, Popup);
    fieldMap = map;
    fieldPointing = new HeadingOverlay(map, pointingTracker, () => localIdentityHash);
    map.on("moveend", updateOfflineMapEstimate);
    map.on("move", scheduleOwnBearingLine);
    map.on("resize", scheduleOwnBearingLine);
    fieldMapOnline = true;
    installMgrsGrid(map, "field", "fieldGridReference");
    fieldMapEditor = createMapEditor(map, {
      menuId: "mapRadialMenu",
      contextMenuId: "mapContextMenu",
      paletteId: "mapMarkerPalette",
      controlsId: "mapDrawControls",
      textComposerId: "mapTextComposer",
      previewSource: "field-draw-preview",
      scope: "field",
    });
    installMapFeatureInteractions(map, Popup, ["field-points", "field-unit-symbols", "field-map-text", "field-tactical-points", "field-tactical-symbols", "field-contact-points", "field-automatic-points", "field-automatic-areas", "field-automatic-lines"], "field-drawings");
    installMapEditorGestures(fieldMapEditor);
    return map;
  })();
  return fieldMapReady;
}

function syncWaypointMarkers(map, locations) {
  if (!mapMarkerClass || !mapPopupClass) return;
  if (!waypointMarkersByMap.has(map)) waypointMarkersByMap.set(map, new Map());
  const markers = waypointMarkersByMap.get(map);
  const waypoints = locations.filter((event) => event.type === "marker.created" && event.marker_type === "waypoint");
  const activeIds = new Set(waypoints.map((event) => event.id));
  markers.forEach((entry, id) => {
    if (activeIds.has(id)) return;
    entry.marker.remove();
    markers.delete(id);
  });
  waypoints.forEach((event) => {
    const label = event.display_label || event.label;
    let entry = markers.get(event.id);
    if (!entry) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "field-waypoint-marker";
      const caption = document.createElement("span");
      caption.textContent = label;
      button.append(caption);
      button.addEventListener("click", (clickEvent) => {
        clickEvent.stopPropagation();
        const current = entry.event;
        showMapFeaturePopup(map, mapPopupClass, {
          type: "Feature",
          geometry: {type: "Point", coordinates: [current.lon, current.lat]},
          properties: {
            id: current.id,
            kind: "marker",
            mapKind: "marker",
            markerType: "waypoint", movable: current.movable === true, moveId: current.position_view?.update_id || "",
            label: current.display_label || current.label,
            removable: role === "gateway" || currentTeamAdmin || current.network?.sender_hash === localIdentityHash,
          },
        }, [current.lon, current.lat]);
      });
      entry = {button, caption, marker: new mapMarkerClass({element: button, anchor: "center"}).setLngLat([event.lon, event.lat]).addTo(map)};
      markers.set(event.id, entry);
    }
    entry.event = event;
    entry.button.setAttribute("aria-label", `Navigate to ${label}`);
    entry.caption.textContent = label;
    entry.marker.setLngLat([event.lon, event.lat]);
  });
}

async function renderFieldMap(events, {preserveView = localMapPositionHasCentered} = {}) {
  if (commsOnly) return;
  try {
    const map = await ensureFieldMap();
    if (commsOnly) return;
    fieldMapOnline = true;
    $("fieldMapFallback").classList.add("hidden");
    const mapEvents = fieldMapEvents(events);
    const locations = currentLocations(mapEvents);
    fieldPointing?.setOperators(locations.map(event => ({...event, headingColor: operatorColor(event.color)})));
    const ownLocation = locations.find((event) => (
      event.type === "position.updated"
      && event.network?.sender_hash === localIdentityHash
    ));
    fieldBearingOrigin = ownLocation ? [ownLocation.lon, ownLocation.lat] : null;
    scheduleOwnBearingLine();
    const drawings = events.filter((event) => event.type === "drawing.created");
    const contacts = contactReportFeatures(events);
    updateFieldCompassMapTargets(fieldBearingOrigin, locations, contacts);
    syncWaypointMarkers(map, locations);
    const mapSignature = [
      ...locations.map((event) => `${event.id}:${event.lat}:${event.lon}:${event.type === "position.updated" ? locationTime(event) : ""}:${event.display_label || event.label || event.callsign}:${JSON.stringify(reportProperties(event))}:${JSON.stringify(event.position_view?.trail || [])}`),
      ...drawings.map((event) => `${event.id}:${event.points.length}:${event.points[0]?.join(":")}:${event.points[event.points.length - 1]?.join(":")}`),
      ...contacts.features.map((feature) => `${feature.properties.id}:${feature.properties.kind}:${feature.geometry.coordinates.flat().join(":")}`),
    ].join("|");
    const mapDataChanged = mapSignature !== lastFieldMapSignature;
    const nextMarkerIds = new Set([
      ...mapMarkerIds(locations),
      ...contacts.features.filter((feature) => feature.geometry.type === "Point").map((feature) => `auto:${feature.properties.id}`),
    ]);
    const markerWasAdded = hasAddedMapMarker(fieldMapMarkerIds, nextMarkerIds, fieldMapHasRendered);
    if (mapDataChanged) {
      map.getSource("field-tracks").setData(movementTracks(events));
      map.getSource("field-contacts").setData(contacts);
      map.getSource("field-events").setData({
        type: "FeatureCollection",
        features: locations.map((event) => {
          const marker = tacticalMarker(event.marker_type);
          return {
            type: "Feature",
            geometry: {type: "Point", coordinates: [event.lon, event.lat]},
            properties: {
            kind: event.type === "position.updated" ? "operator" : "marker",
            ...(event.type === "position.updated" ? {observedAt: locationTime(event)} : {}),
            label: event.type === "position.updated" ? `${operatorGlyph(event.icon)} ${event.callsign}` : event.display_label || event.label,
            color: operatorColor(event.color),
            id: event.id,
            mapKind: event.type === "marker.created" ? "marker" : "operator",
            markerType: event.marker_type || "",
            symbol: marker?.symbol || "",
            markerColor: marker?.color || "",
            senderHash: event.network?.sender_hash || "",
            callsign: event.callsign || "",
            movable: event.movable === true, moveId: event.position_view?.update_id || "",
            removable: event.type === "marker.created" && !event.private_ai && (currentTeamAdmin || event.network?.sender_hash === localIdentityHash),
            queued: event.network?.queued === true,
            ...reportProperties(event),
            },
          };
        }),
      });
      map.getSource("field-drawings").setData({
        type: "FeatureCollection",
        features: drawings.flatMap((event) => drawingFeatures(event, {
            id: event.id,
            color: operatorColor(event.color),
            kind: "drawing",
            mapKind: "drawing",
            drawingType: event.drawing_type || "trace",
            label: event.drawing_type === "arrow" ? "DIRECTION ARROW" : "FREEHAND TRACE",
            removable: currentTeamAdmin || event.network?.sender_hash === localIdentityHash,
          }, drawingGeometry(event))),
      });
      lastFieldMapSignature = mapSignature;
    }
    operatorFocusByMap.get(map)?.update(locations);
    if (waypointNavigation?.targetKind === "operator") {
      updateOperatorNavigationTarget(locations);
      renderWaypointNavigationLine();
    } else {
      if (waypointNavigation?.targetKind === "waypoint" && !waypointNavigation.pinnedRoute && mapDataChanged) {
        const waypoints = locations.filter(event => event.type === "marker.created" && event.marker_type === "waypoint");
        const current = waypoints.find(event => event.id === waypointNavigation.id);
        if (current) {
          if (current.lon !== waypointNavigation.target[0] || current.lat !== waypointNavigation.target[1]) {
            waypointNavigation.routeAbortController?.abort();
            Object.assign(waypointNavigation, {target: [current.lon, current.lat], routeCoordinates: null,
              routeAbortController: null, routeLoading: false, routeOrigin: null, lastRouteAttempt: 0,
              routeError: "", roadCheck: null, shareDirty: true, shareGeneration: (waypointNavigation.shareGeneration || 0) + 1});
            if (waypointNavigation.currentPoint && waypointNavigation.mode === "route") {
              void requestCalculatedRoute(waypointNavigation.currentPoint);
            } else if (waypointNavigation.sharing) {
              void publishNavigation(waypointNavigation);
            }
          }
          updateNavigationWaypoints(waypointNavigation, waypoints);
          $("waypointNavigationLabel").textContent = navigationWaypointLabel(waypointNavigation);
        } else {
          stopWaypointNavigation(false);
          toast("Waypoint was removed · navigation ended", true);
        }
      }
      renderWaypointNavigationLine();
    }
    const coordinates = [
      ...locations.map((event) => [event.lon, event.lat]),
      ...drawings.flatMap((event) => event.points),
      ...contacts.features.filter((feature) => feature.geometry.type === "Point").map((feature) => feature.geometry.coordinates),
    ];
    if (!preserveView && coordinates.length && mapDataChanged && !markerWasAdded && !fieldMapEditor?.drawMode
        && !movingMapPoint(map) && !waypointNavigation && !operatorFocusByMap.get(map)?.following) {
      const lons = coordinates.map((point) => point[0]);
      const lats = coordinates.map((point) => point[1]);
      map.fitBounds(
        [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]],
        {padding: 88, maxZoom: 15, duration: 350},
      );
    }
    fieldMapMarkerIds = nextMarkerIds;
    fieldMapHasRendered = true;
    if (localMapPosition) localMapPositionHasCentered = true;
    if (!fieldFeedOnline) $("fieldFeedSync").textContent = fieldQueuedEvents
      ? `LOCAL READY · ${fieldQueuedEvents} QUEUED`
      : "LOCAL READY · TEAM OFFLINE";
    return true;
  } catch {
    fieldMapOnline = false;
    if (!fieldMap) fieldMapReady = null;
    $("fieldMapFallback").classList.remove("hidden");
    $("fieldMapFallback").querySelector("b").textContent = "BASEMAP UNAVAILABLE";
    $("fieldMapFallback").querySelector("span").textContent = "Reticulum remains available. Check the mobile data connection and retry the Map tab.";
    $("fieldFeedSync").textContent = fieldFeedOnline ? "RNS ONLINE · MAP OFFLINE" : "MAP + RNS OFFLINE";
    return false;
  }
}

function sampleDrawing(points, maximum = 48) {
  if (points.length <= maximum) return points;
  return Array.from({length: maximum}, (_, index) => points[Math.round(index * (points.length - 1) / (maximum - 1))]);
}

function createMapEditor(map, {menuId, contextMenuId, paletteId, controlsId, textComposerId, previewSource, scope}) {
  const editor = {
    map,
    menu: $(menuId),
    contextMenu: $(contextMenuId),
    palette: $(paletteId),
    controls: $(controlsId),
    textComposer: $(textComposerId),
    previewSource,
    scope,
    location: null,
    longPressTimer: null,
    longPressStart: null,
    longPressPointerId: null,
    activeTouchPointers: new Set(),
    ignoreRadialClick: false,
    drawMode: false,
    reviewing: false,
    drawShape: "trace",
    drawing: false,
    points: [],
    lastScreenPoint: null,
    lastPointerType: "mouse",
  };
  editor.contextMenu.append($("mapContextMenuActions").content.cloneNode(true));
  if (scope !== "command") editor.contextMenu.querySelector("[data-command-position]").remove();
  editor.controls.innerHTML = drawingReviewHtml();
  editor.contextMenu.querySelector("[data-command-position]")?.addEventListener("click", async () => {
    const location = editor.location;
    if (!location) return;
    try {
      const response = await fetch(apiUrl("/api/command/position"), {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(location)});
      if (!response.ok) throw new Error((await response.json()).detail || "Could not set Command position");
      if (editor.location === location) closeMapRadial(editor);
      toast("Command position saved. Relative Command reports use this point.");
    } catch (error) { toast(error.message, true); }
  });
  editor.reportComposer = document.createElement("form");
  editor.reportComposer.className = "map-report-composer hidden";
  editor.reportComposer.setAttribute("aria-label", "Report details");
  editor.reportComposer.innerHTML = reportComposerHtml();
  editor.palette.after(editor.reportComposer);
  editor.locationInfo = document.createElement("section");
  editor.locationInfo.className = "map-report-composer map-location-info hidden";
  editor.locationInfo.setAttribute("role", "dialog");
  editor.locationInfo.setAttribute("aria-label", "Location info");
  editor.locationInfo.innerHTML = `<header><strong>Location info</strong><button type="button" data-location-close aria-label="Close location info">×</button></header>
    <p class="map-report-help" data-location-distance></p>
    <div class="map-coordinate-row"><label>GPS<input data-location-gps readonly></label><button type="button" class="secondary compact" data-location-copy="gps">Copy GPS</button></div>
    <div class="map-coordinate-row"><label>MGRS<input data-location-mgrs readonly></label><button type="button" class="secondary compact" data-location-copy="mgrs">Copy MGRS</button></div>
    <a data-location-maps target="${window.RetiumAndroid ? "_self" : "_blank"}" rel="noopener noreferrer">Open Google Maps ↗</a>`;
  editor.reportComposer.after(editor.locationInfo);
  editor.locationInfo.addEventListener("click", async event => {
    if (event.target.closest("[data-location-close]")) return closeMapRadial(editor);
    const kind = event.target.closest("[data-location-copy]")?.dataset.locationCopy;
    if (!kind) return;
    const input = editor.locationInfo.querySelector(`[data-location-${kind}]`);
    const location = editor.location;
    const label = kind === "gps" ? "GPS coordinates" : "MGRS reference";
    try {
      await navigator.clipboard.writeText(input.value);
    } catch {
      if (editor.location !== location) return;
      input.focus({preventScroll: true});
      input.select();
      try {
        if (!document.execCommand("copy")) throw new Error("Clipboard unavailable");
      } catch {
        toast(`Select Copy to copy the ${label}`, true);
        return;
      }
    }
    toast(`${label} copied`);
  });
  editor.reportComposer.querySelector("[data-report-cancel]").addEventListener("click", () => closeMapRadial(editor));
  editor.reportComposer.querySelector("[data-report-back]").addEventListener("click", () => {
    editor.reportComposer.classList.add("hidden");
    openMapMarkerPalette(editor);
  });
  editor.reportComposer.addEventListener("submit", async event => {
    event.preventDefault();
    const location = editor.location;
    if (!location) return;
    const form = editor.reportComposer;
    const feedback = editor.terrainReports?.feedback || toast;
    let draft;
    try {
      draft = reportDraft(editor.reportType, location, form.querySelector("textarea").value,
        form.querySelector("[data-report-urgent]").checked);
    } catch (error) { return feedback(error.message, true); }
    const camera = editor.terrainReports ? null : captureMapCamera(editor.map);
    const result = await send(draft, form.querySelector('[type="submit"]'));
    if (!result) {
      if (editor.location === location && editor.terrainReports) feedback("Could not share report. Try again.");
      return;
    }
    if (editor.location === location) {
      if (editor.terrainReports) feedback(result.delivery.status === "queued" ? "Report saved locally · queued" : "Report shared");
      closeMapRadial(editor);
    }
    await refreshMapEditor(editor);
    if (camera) restoreMapCamera(editor.map, camera);
  });
  editor.controls.querySelectorAll("[data-drawing-color]").forEach(input => { input.name = `${scope}-drawing-color`; });
  editor.sendButton = editor.controls.querySelector("[data-send-map-drawing]");
  editor.drawLabel = editor.controls.querySelector("[data-draw-heading]");
  editor.review = editor.controls.querySelector("[data-drawing-review]");
  editor.controls.addEventListener("input", () => {
    const shape = editor.controls.querySelector("[data-drawing-shape]");
    editor.drawShape = shape.value;
    const fill = editor.controls.querySelector("[data-drawing-fill]");
    fill.disabled = editor.drawShape !== "area";
    if (fill.disabled) fill.value = "none";
    updateDrawPreview(editor);
  });
  renderMapMarkerPalette(editor.palette);
  for (const surface of [editor.menu, editor.contextMenu, editor.palette]) {
    for (const button of surface.querySelectorAll("[data-quick-marker]")) {
      const canvas = markerSymbolCanvas(button.dataset.quickMarker);
      if (!canvas) continue;
      canvas.className = "report-glyph";
      canvas.setAttribute("aria-hidden", "true");
      button.firstElementChild.replaceWith(canvas);
    }
  }
  [editor.menu, editor.contextMenu, editor.palette].forEach((menu) => {
    menu.addEventListener("click", (event) => {
      if (menu === editor.menu && editor.ignoreRadialClick && event.detail) return;
      handleMapMenuAction(editor, event);
    });
  });
  editor.menu.addEventListener("pointerdown", () => { editor.ignoreRadialClick = false; });
  editor.contextMenu.addEventListener("keydown", (event) => navigateMapContextMenu(editor, event));
  document.addEventListener("pointerdown", (event) => {
    const surfaces = [editor.menu, editor.contextMenu, editor.palette, editor.textComposer, editor.reportComposer, editor.locationInfo];
    if (surfaces.every(surface => surface.classList.contains("hidden"))) return;
    if (surfaces.some(surface => surface.contains(event.target))) return;
    closeMapRadial(editor);
  }, true);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeMapRadial(editor);
  });
  map.on("movestart", () => { if (!editor.terrainReports && editor.locationInfo.classList.contains("hidden")) closeMapRadial(editor); });
  editor.controls.querySelector("[data-clear-map-drawing]").addEventListener("click", () => {
    editor.reviewing = false;
    editor.review.classList.add("hidden");
    editor.controls.classList.remove("is-reviewing");
    setMapDrawingInput(editor, true);
    editor.drawLabel.textContent = "DRAW ON THE MAP";
    editor.points = [];
    editor.lastScreenPoint = null;
    updateDrawPreview(editor);
  });
  editor.controls.querySelector("[data-cancel-map-drawing]").addEventListener("click", () => stopMapDrawing(editor));
  editor.textComposer.querySelector("[data-cancel-map-text]").addEventListener("click", () => closeMapRadial(editor));
  editor.textComposer.addEventListener("submit", async (event) => {
    event.preventDefault();
    const input = editor.textComposer.querySelector("input");
    const label = input.value.trim();
    const feedback = editor.terrainReports?.feedback || toast;
    if (!label) return feedback("Enter map text first", true);
    const location = editor.location;
    if (!location) return closeMapRadial(editor);
    const submit = editor.textComposer.querySelector('button[type="submit"]');
    const result = await send({type: "marker.created", lat: location.lat, lon: location.lon, marker_type: "text", label}, submit);
    if (result) {
      if (editor.location === location) {
        input.value = "";
        closeMapRadial(editor);
        editor.terrainReports?.feedback("Text added to map");
      }
      await refreshMapEditor(editor);
    } else if (editor.location === location) editor.terrainReports?.feedback("Could not add map text. Try again.");
  });
  editor.sendButton.addEventListener("click", async (event) => {
    const draftPoints = editor.points;
    const points = sampleDrawing(editor.points);
    const feedback = editor.terrainReports?.feedback || toast;
    if (points.length < 2) return feedback("Draw a trace first", true);
    const draft = mapDrawingDraft(editor);
    if (draft.drawing_type === "area" && !validDrawingArea(points)) return feedback("Draw an area with at least three corners", true);
    const camera = editor.terrainReports ? null : captureMapCamera(editor.map);
    const result = await send({...draft, points}, event.currentTarget);
    if (result) {
      // Keep drawMode set while refreshing so the first drawing cannot auto-fit.
      await refreshMapEditor(editor);
      if (editor.points === draftPoints) {
        stopMapDrawing(editor);
        editor.terrainReports?.feedback(result.delivery.status === "queued" ? "Drawing saved locally · queued" : "Drawing shared");
      }
      if (camera) restoreMapCamera(editor.map, camera);
    } else if (editor.points === draftPoints) editor.terrainReports?.feedback("Could not share drawing. Try again.");
  });
  return editor;
}

async function handleMapMenuAction(editor, event) {
  const contextPage = event.target.closest("[data-context-page]");
  if (contextPage) {
    setMapContextPage(editor, contextPage.dataset.contextPage);
    return;
  }
  if (event.target.closest("[data-close-map-radial]")) {
    if (editor.menu.dataset.page === "draw") {
      setMapRadialPage(editor, "primary");
      return;
    }
    closeMapRadial(editor);
    return;
  }
  const pageButton = event.target.closest("[data-map-radial-page]");
  if (pageButton) {
    setMapRadialPage(editor, pageButton.dataset.mapRadialPage);
    return;
  }
  if (event.target.closest("[data-map-location-info]")) {
    await openMapLocationInfo(editor);
    return;
  }
  if (event.target.closest("[data-map-marker-palette]")) {
    openMapMarkerPalette(editor);
    return;
  }
  if (event.target.closest("[data-map-text]")) {
    openMapTextComposer(editor);
    return;
  }
  const markerButton = event.target.closest("[data-quick-marker]");
  if (markerButton && editor.location) {
    const location = editor.location;
    const markerType = markerButton.dataset.quickMarker;
    if (markerType !== "waypoint") {
      openMapReportComposer(editor, markerType);
      return;
    }
    const feedback = editor.terrainReports?.feedback;
    closeMapRadial(editor, true);
    const saved = await saveWaypoint(editor.scope, location, markerButton);
    if (editor.location === location) {
      editor.location = null;
      if (feedback) feedback(saved ? "Waypoint added" : "Could not add waypoint. Try again.");
    }
    return;
  }
  const drawButton = event.target.closest("[data-map-draw]");
  if (drawButton) startMapDrawing(editor, drawButton.dataset.mapDraw || "trace");
}

function navigateMapContextMenu(editor, event) {
  const menu = editor.contextMenu;
  const items = [...menu.querySelectorAll('[data-context-panel]:not([hidden]) [role="menuitem"]')];
  const active = document.activeElement;
  const current = items.indexOf(active);
  const inDraw = menu.dataset.page === "draw";
  if ((inDraw && ["ArrowLeft", "Escape"].includes(event.key)) ||
      (event.key === "ArrowRight" && active?.dataset.contextPage === "draw")) {
    event.preventDefault();
    event.stopPropagation();
    setMapContextPage(editor, inDraw ? "primary" : "draw");
    return;
  }
  let next = current;
  if (event.key === "ArrowDown") next = (current + 1) % items.length;
  else if (event.key === "ArrowUp") next = current <= 0 ? items.length - 1 : current - 1;
  else if (event.key === "Home") next = 0;
  else if (event.key === "End") next = items.length - 1;
  else if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    closeMapRadial(editor);
    editor.map.getCanvas().focus({preventScroll: true});
    return;
  } else if (event.key === "Tab") {
    closeMapRadial(editor);
    return;
  } else return;
  event.preventDefault();
  items[next]?.focus({preventScroll: true});
}

async function refreshMapEditor(editor) {
  if (editor.scope === "command") await refresh();
  else await refreshFeed();
}

async function saveWaypoint(scope, {lat, lon}, button) {
  const events = scope === "command" ? commandEvents : fieldEvents;
  const result = await send({type: "marker.created", marker_type: "waypoint", lat, lon, label: nextWaypointLabel(events)}, button);
  if (result) await refreshMapEditor({scope});
  return result;
}

function setMapRadialPage(editor, page) {
  editor.menu.dataset.page = page;
  editor.menu.querySelectorAll(".radial-tool").forEach((button) => button.classList.toggle("hidden", page !== "draw"));
  editor.menu.querySelectorAll(".radial-action:not(.radial-tool)").forEach((button) => button.classList.toggle("hidden", page === "draw"));
  const closeLabel = editor.menu.querySelector(".radial-close small");
  const closeGlyph = editor.menu.querySelector(".radial-close > span");
  closeLabel.textContent = page === "draw" ? "BACK" : "CLOSE";
  closeGlyph.textContent = page === "draw" ? "‹" : "×";
  const focusTarget = page === "draw" ? editor.menu.querySelector(".radial-tool") : editor.menu.querySelector("[data-quick-marker]");
  if (!editor.menu.classList.contains("hidden")) focusTarget?.focus({preventScroll: true});
}

function closeMapRadial(editor, preserveLocation = false) {
  if (!editor) return;
  editor.ignoreRadialClick = false;
  editor.menu.classList.add("hidden");
  editor.contextMenu.classList.add("hidden");
  editor.palette.classList.add("hidden");
  editor.textComposer.classList.add("hidden");
  editor.reportComposer?.classList.add("hidden");
  if (editor.locationInfo?.contains(document.activeElement)) (editor.terrainReports?.canvas || editor.map.getCanvas()).focus({preventScroll: true});
  editor.locationInfo?.classList.add("hidden");
  setMapRadialPage(editor, "primary");
  if (!preserveLocation) editor.location = null;
}

function mountThreeDMapReports(editor, dialog, feedback, terrain) {
  if (!editor) return;
  if (editor.drawMode) stopMapDrawing(editor);
  closeMapRadial(editor);
  const radial = editor.menu;
  const label = radial.getAttribute("aria-label");
  radial.classList.add("terrain-report-wheel");
  radial.setAttribute("aria-label", "3D map actions");
  const panels = [radial, editor.palette, editor.reportComposer, editor.locationInfo, editor.textComposer, editor.controls];
  const anchors = panels.map(panel => [panel, panel.parentNode, panel.nextSibling]);
  // Restore consecutive panels in DOM order even when their next sibling is also moved.
  const restoreOrder = anchors.sort(([left], [right]) => left.compareDocumentPosition(right) & Node.DOCUMENT_POSITION_FOLLOWING ? 1 : -1);
  for (const panel of panels) {
    panel.style.removeProperty("left");
    panel.style.removeProperty("top");
  }
  dialog.append(...panels);
  editor.terrainReports = {...terrain, feedback};
  const onPointer = event => handleMapDrawingPointer(editor, terrain.canvas, event);
  for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel", "lostpointercapture"]) {
    terrain.canvas.addEventListener(type, onPointer, true);
  }
  return {
    open(location, x, y, fromHold) {
      closeMapRadial(editor);
      editor.location = location;
      editor.ignoreRadialClick = fromHold;
      radial.style.left = `${Math.max(140, Math.min(dialog.clientWidth - 140, x))}px`;
      radial.style.top = `${Math.max(140, Math.min(dialog.clientHeight - 140, y))}px`;
      radial.classList.remove("hidden");
      setMapRadialPage(editor, "primary");
    },
    isDrawing: () => editor.drawMode,
    dismiss() {
      if (editor.drawMode) {
        stopMapDrawing(editor);
        return true;
      }
      if (panels.every(panel => panel.classList.contains("hidden"))) return false;
      closeMapRadial(editor);
      return true;
    },
    close() {
      if (editor.drawMode) stopMapDrawing(editor);
      closeMapRadial(editor);
      editor.terrainReports = undefined;
      radial.classList.remove("terrain-report-wheel");
      radial.setAttribute("aria-label", label);
      for (const [panel, origin, next] of restoreOrder) origin.insertBefore(panel, next);
    },
  };
}

function renderMapMarkerPalette(palette) {
  const body = palette.querySelector(".map-marker-palette-body");
  body.innerHTML = tacticalMarkerGroups().map((group) => `
    <section class="map-marker-group">
      <h3>${escapeHtml(group.label)}</h3>
      <div>
        ${group.markers.map((marker) => `
          <button type="button" data-quick-marker="${marker.type}" role="menuitem" style="--marker-color:${marker.color}">
            <b>${escapeHtml(marker.symbol)}</b><span>${escapeHtml(marker.label)}</span>
          </button>
        `).join("")}
      </div>
    </section>
  `).join("");
}

function openMapMarkerPalette(editor) {
  if (!editor.location) return;
  editor.menu.classList.add("hidden");
  editor.contextMenu.classList.add("hidden");
  editor.textComposer.classList.add("hidden");
  const coarse = window.matchMedia("(pointer: coarse), (max-width: 720px)").matches;
  if (coarse || editor.terrainReports) {
    editor.palette.style.removeProperty("left");
    editor.palette.style.removeProperty("top");
  } else {
    const canvas = editor.map.getCanvas();
    const point = editor.map.project([editor.location.lon, editor.location.lat]);
    const width = Math.min(380, canvas.clientWidth - 24);
    const height = Math.min(440, canvas.clientHeight - 24);
    editor.palette.style.left = `${Math.max(12, Math.min(canvas.clientWidth - width - 12, point.x))}px`;
    editor.palette.style.top = `${Math.max(12, Math.min(canvas.clientHeight - height - 12, point.y))}px`;
  }
  editor.palette.classList.remove("hidden");
  editor.palette.querySelector("[data-quick-marker]")?.focus({preventScroll: true});
}

function openMapRadial(editor, x, y) {
  if (editor.drawMode) return;
  closeMapRadial(editor);
  const canvas = editor.map.getCanvas();
  const radius = 140;
  const safeX = Math.max(radius, Math.min(canvas.clientWidth - radius, x));
  const safeY = Math.max(radius, Math.min(canvas.clientHeight - radius, y));
  const coordinate = editor.map.unproject([x, y]);
  editor.location = {lat: coordinate.lat, lon: coordinate.lng};
  editor.menu.style.left = `${safeX}px`;
  editor.menu.style.top = `${safeY}px`;
  editor.menu.classList.remove("hidden");
  setMapRadialPage(editor, "primary");
  navigator.vibrate?.(12);
}

function openMapContextMenu(editor, x, y) {
  if (editor.drawMode) return;
  closeMapRadial(editor);
  const menu = editor.contextMenu;
  delete menu.dataset.page;
  menu.style.left = `${x}px`;
  menu.style.top = `${y}px`;
  const coordinate = editor.map.unproject([x, y]);
  editor.location = {lat: coordinate.lat, lon: coordinate.lng};
  menu.classList.remove("hidden");
  setMapContextPage(editor, "primary");
}

function setMapContextPage(editor, page) {
  const menu = editor.contextMenu;
  const returning = menu.dataset.page === "draw" && page === "primary";
  menu.dataset.page = page;
  for (const panel of menu.querySelectorAll("[data-context-panel]")) panel.hidden = panel.dataset.contextPanel !== page;
  const canvas = editor.map.getCanvas();
  const gutter = 8;
  const x = Math.max(gutter, Math.min(canvas.clientWidth - menu.offsetWidth - gutter, parseFloat(menu.style.left)));
  const y = Math.max(gutter, Math.min(canvas.clientHeight - menu.offsetHeight - gutter, parseFloat(menu.style.top)));
  menu.style.left = `${x}px`;
  menu.style.top = `${y}px`;
  menu.scrollTop = 0;
  const target = returning ? '[data-context-page="draw"]'
    : page === "draw" ? "[data-map-draw]" : '[data-context-panel="primary"] [role="menuitem"]';
  menu.querySelector(target).focus({preventScroll: true});
}

function renderMapLocationDistance(editor, position = cachedLocationPosition()) {
  const commandPoint = editor.scope === "command" && localIdentityHash
    ? commandEvents.find(event => event.type === "marker.created" && event.marker_type === "command-post"
        && event.label === "Command position" && event.network?.sender_hash === localIdentityHash
        && Number.isFinite(event.lon) && Number.isFinite(event.lat))
    : null;
  const origin = commandPoint ? [commandPoint.lon, commandPoint.lat]
    : [position?.coords?.longitude, position?.coords?.latitude];
  const point = editor.location;
  const metres = point && origin.every(Number.isFinite) ? distanceMeters(origin, [point.lon, point.lat]) : NaN;
  const source = commandPoint ? "From Command position" : "Straight-line distance";
  const approximate = !commandPoint && position?.coords?.approximate ? "≈ " : "";
  editor.locationInfo.querySelector("[data-location-distance]").textContent = Number.isFinite(metres)
    ? `${source} · ${approximate}${formatNavigationDistance(metres).toLowerCase()}`
    : "Distance unavailable · no current position";
}

async function openMapLocationInfo(editor) {
  const location = editor.location;
  const info = location && mapLocationInfo(location);
  if (!info) return;
  closeMapRadial(editor, true);
  const panel = editor.locationInfo;
  const gps = panel.querySelector("[data-location-gps]");
  const grid = panel.querySelector("[data-location-mgrs]");
  const copyGrid = panel.querySelector('[data-location-copy="mgrs"]');
  gps.value = info.gps;
  grid.value = "";
  grid.placeholder = "Loading…";
  copyGrid.disabled = true;
  panel.querySelector("[data-location-maps]").href = info.mapsUrl;
  renderMapLocationDistance(editor);
  panel.classList.remove("hidden");
  if (!editor.terrainReports) {
    const canvas = editor.map.getCanvas();
    const point = editor.map.project([location.lon, location.lat]);
    panel.style.left = `${Math.max(12, Math.min(canvas.clientWidth - panel.offsetWidth - 12, point.x - panel.offsetWidth / 2))}px`;
    panel.style.top = `${Math.max(12, Math.min(canvas.clientHeight - panel.offsetHeight - 12, point.y + 12))}px`;
  }
  panel.querySelector('[data-location-copy="gps"]').focus({preventScroll: true});
  try {
    const mgrs = await mgrsLibrary();
    if (editor.location !== location) return;
    grid.value = mapLocationInfo(location, mgrs).mgrs;
    copyGrid.disabled = !grid.value;
  } catch {
    if (editor.location === location) grid.placeholder = "Unavailable";
  }
}

function openMapTextComposer(editor) {
  if (!editor.location) return;
  closeMapRadial(editor, true);
  if (!editor.terrainReports) {
    const canvas = editor.map.getCanvas();
    const point = editor.map.project([editor.location.lon, editor.location.lat]);
    const width = Math.min(320, canvas.clientWidth - 24);
    const height = 126;
    const left = Math.max(12, Math.min(canvas.clientWidth - width - 12, point.x - width / 2));
    const top = Math.max(12, Math.min(canvas.clientHeight - height - 12, point.y + 12));
    editor.textComposer.style.left = `${left}px`;
    editor.textComposer.style.top = `${top}px`;
  }
  editor.textComposer.classList.remove("hidden");
  editor.textComposer.querySelector("input").focus({preventScroll: true});
}

function openMapReportComposer(editor, type) {
  if (!editor.location || !tacticalMarker(type)) return;
  closeMapRadial(editor, true);
  editor.reportType = type;
  const form = editor.reportComposer;
  form.reset();
  form.querySelector("[data-report-heading]").textContent = tacticalMarker(type).label;
  const required = ["note", "other"].includes(type);
  form.querySelector("textarea").required = required;
  form.querySelector("[data-report-description-hint]").textContent = required ? "required" : "optional";
  if (!editor.terrainReports) {
    const canvas = editor.map.getCanvas();
    const point = editor.map.project([editor.location.lon, editor.location.lat]);
    form.style.left = `${Math.max(12, Math.min(canvas.clientWidth - 348, point.x - 168))}px`;
    form.style.top = `${Math.max(12, Math.min(canvas.clientHeight - 310, point.y))}px`;
  }
  form.classList.remove("hidden");
  // Don't summon the phone keyboard for reports that need no description.
  form.querySelector(required ? "textarea" : "[data-report-urgent]").focus({preventScroll: true});
}

function clearMapLongPress(editor) {
  if (editor.longPressTimer) clearTimeout(editor.longPressTimer);
  editor.longPressTimer = null;
  editor.longPressStart = null;
  editor.longPressPointerId = null;
}

function mapDrawingDraft(editor) {
  return {type: "drawing.created", drawing_type: editor.drawShape, points: editor.points,
    label: editor.controls.querySelector("[data-drawing-name]").value.trim(),
    drawing_color: editor.controls.querySelector("[data-drawing-color]:checked")?.value || "amber",
    fill_style: editor.drawShape === "area" ? editor.controls.querySelector("[data-drawing-fill]").value : "none"};
}

function updateDrawPreview(editor) {
  if (!editor) return;
  const draft = mapDrawingDraft(editor);
  editor.map.getSource(editor.previewSource)?.setData({
    type: "FeatureCollection",
    features: editor.points.length >= 2 ? drawingFeatures(draft, {}, drawingGeometry(draft)) : [],
  });
  const invalidArea = editor.drawShape === "area" && !validDrawingArea(editor.points);
  editor.sendButton.disabled = !editor.reviewing || editor.points.length < 2 || invalidArea;
  editor.controls.querySelector("[data-drawing-feedback]").textContent = invalidArea
    ? "Area needs at least three corners enclosing space" : "Preview only · not shared yet";
}

function setMapDrawingInput(editor, active) {
  if (editor.terrainReports) {
    editor.terrainReports.setDrawingInput(active);
    return;
  }
  if (active) editor.map.dragPan.disable();
  else editor.map.dragPan.enable();
  editor.map.getCanvas().classList.toggle("free-draw-active", active);
}

function startMapDrawing(editor, shape = "trace") {
  if (!editor?.map) return;
  closeMapRadial(editor);
  editor.drawMode = true;
  editor.drawShape = shape;
  editor.reviewing = false;
  editor.review.classList.add("hidden");
  editor.controls.classList.remove("is-reviewing");
  editor.controls.querySelector("[data-drawing-name]").value = "";
  editor.controls.querySelector("[data-drawing-shape]").value = shape;
  editor.controls.querySelector('[data-drawing-color][value="amber"]').checked = true;
  editor.controls.querySelector("[data-drawing-fill]").value = shape === "area" ? "lines" : "none";
  editor.controls.querySelector("[data-drawing-fill]").disabled = shape !== "area";
  editor.drawing = false;
  editor.points = [];
  editor.lastScreenPoint = null;
  setMapDrawingInput(editor, true);
  editor.controls.classList.remove("hidden");
  editor.drawLabel.textContent = `DRAW ${shape.toUpperCase()}`;
  updateDrawPreview(editor);
  const feedback = editor.terrainReports?.feedback || toast;
  feedback(shape === "arrow" ? "Drag from the arrow start to its point" : "Draw, then lift to name and style it");
}

function stopMapDrawing(editor) {
  if (!editor) return;
  editor.drawMode = false;
  editor.reviewing = false;
  editor.controls.classList.remove("is-reviewing");
  editor.drawShape = "trace";
  editor.drawing = false;
  editor.points = [];
  editor.lastScreenPoint = null;
  setMapDrawingInput(editor, false);
  editor.controls.classList.add("hidden");
  updateDrawPreview(editor);
  editor.terrainReports?.feedback();
}

function addMapDrawPoint(editor, canvas, event) {
  const rect = canvas.getBoundingClientRect();
  const screen = [event.clientX - rect.left, event.clientY - rect.top];
  if (editor.lastScreenPoint && Math.hypot(screen[0] - editor.lastScreenPoint[0], screen[1] - editor.lastScreenPoint[1]) < 5) return;
  const terrain = editor.terrainReports;
  const point = terrain ? terrain.pickDrawingPoint(...screen) : editor.map.unproject(screen).toArray();
  if (!point) return;
  point[0] = ((point[0] + 180) % 360 + 360) % 360 - 180;
  if (editor.drawShape === "arrow" && editor.points.length) editor.points = [editor.points[0], point];
  else editor.points.push(point);
  if (terrain) terrain.stroke(screen, editor.lastScreenPoint, editor.drawShape);
  else updateDrawPreview(editor);
  editor.lastScreenPoint = screen;
}

function handleMapDrawingPointer(editor, canvas, event) {
  if (!editor.drawMode) return false;
  if (event.type === "pointerdown" && !editor.reviewing && !editor.drawing && event.button === 0 && event.isPrimary) {
    editor.drawing = true;
    editor.drawPointerId = event.pointerId;
    editor.points = [];
    editor.lastScreenPoint = null;
    canvas.setPointerCapture(event.pointerId);
  }
  if (!editor.drawing || event.pointerId !== editor.drawPointerId) return false;
  event.preventDefault();
  event.stopPropagation();
  const cancelled = event.type === "pointercancel" || event.type === "lostpointercapture";
  if (!cancelled) addMapDrawPoint(editor, canvas, event);
  if (!cancelled && event.type !== "pointerup") return true;
  editor.drawing = false;
  editor.points = cancelled ? [] : sampleDrawing(editor.points);
  if (editor.points.length >= 2) {
    editor.reviewing = true;
    editor.review.classList.remove("hidden");
    editor.controls.classList.add("is-reviewing");
    editor.drawLabel.textContent = "REVIEW DRAWING";
    setMapDrawingInput(editor, false);
    editor.terrainReports?.feedback();
  } else if (editor.terrainReports) {
    setMapDrawingInput(editor, true);
    if (!cancelled) editor.terrainReports.feedback("Draw on a loaded 3D surface");
  }
  updateDrawPreview(editor);
  return true;
}

function installMapEditorGestures(editor) {
  const canvas = editor.map.getCanvas();
  canvas.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (editor.lastPointerType === "touch") return;
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX ? event.clientX - rect.left : canvas.clientWidth / 2;
    const y = event.clientY ? event.clientY - rect.top : canvas.clientHeight / 2;
    openMapContextMenu(editor, x, y);
  }, true);
  canvas.addEventListener("pointerdown", (event) => {
    if (movingMapPoint(editor.map)) return;
    editor.lastPointerType = event.pointerType;
    if (handleMapDrawingPointer(editor, canvas, event)) return;
    if (event.pointerType !== "touch") return;
    editor.activeTouchPointers.add(event.pointerId);
    clearMapLongPress(editor);
    // A radial action is intentionally single-finger only. Once another
    // finger participates, do not re-arm until every pointer is lifted.
    if (editor.activeTouchPointers.size !== 1) return;
    const rect = canvas.getBoundingClientRect();
    editor.longPressPointerId = event.pointerId;
    editor.longPressStart = {x: event.clientX, y: event.clientY};
    editor.longPressTimer = setTimeout(() => {
      if (editor.activeTouchPointers.size !== 1 || !editor.activeTouchPointers.has(event.pointerId)) {
        clearMapLongPress(editor);
        return;
      }
      openMapRadial(editor, event.clientX - rect.left, event.clientY - rect.top);
      // Releasing the long press can otherwise click the action under the finger.
      editor.ignoreRadialClick = true;
      editor.longPressTimer = null;
    }, 550);
  }, true);
  canvas.addEventListener("pointermove", (event) => {
    if (handleMapDrawingPointer(editor, canvas, event)) return;
    if (event.pointerType === "touch" && editor.activeTouchPointers.size !== 1) clearMapLongPress(editor);
    if (editor.longPressStart && event.pointerId === editor.longPressPointerId
        && Math.hypot(event.clientX - editor.longPressStart.x, event.clientY - editor.longPressStart.y) > 10) clearMapLongPress(editor);
  }, true);
  const endPointer = (event) => {
    handleMapDrawingPointer(editor, canvas, event);
    if (event.pointerType === "touch") editor.activeTouchPointers.delete(event.pointerId);
    clearMapLongPress(editor);
  };
  canvas.addEventListener("pointerup", endPointer, true);
  canvas.addEventListener("pointercancel", endPointer, true);
  canvas.addEventListener("lostpointercapture", endPointer, true);
}

function propertyFlag(value) {
  return value === true || value === "true" || value === 1;
}

async function deleteMapItem(kind, eventId, button, popup) {
  if (button.dataset.confirm !== "true") {
    button.dataset.confirm = "true";
    button.textContent = "CONFIRM REMOVE";
    setTimeout(() => {
      if (button.isConnected) {
        button.dataset.confirm = "false";
        button.textContent = "REMOVE";
      }
    }, 5000);
    return;
  }
  button.disabled = true;
  try {
    const response = await fetch(`/api/map/${encodeURIComponent(kind)}/${encodeURIComponent(eventId)}`, {method: "DELETE"});
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || "Map item removal failed");
    showDelivery(data.delivery);
    popup.remove();
    const queued = data.delivery.status === "queued";
    const item = kind === "drawing" ? "Drawing" : "Marker";
    toast(queued ? `${item} removal queued · awaiting team host`
      : `${item} removed${kind === "automatic-report" ? " · original message kept" : " · signed over Reticulum"}`);
    if (queued && kind !== "automatic-report") {
      fieldEvents = fieldEvents.filter(event => event.id !== eventId);
      saveFieldEventCache(fieldTeamDestination, fieldEvents);
      if (commandDisplay()) renderJoinedCommand(fieldEvents);
      else void renderFieldMap(fieldEvents, {preserveView: true});
    }
    if (role === "gateway") await refresh();
    else if (!queued || kind === "automatic-report") await refreshFeed();
  } catch (error) {
    toast(error.message, true);
    button.disabled = false;
  }
}

function updateOperatorNavigationTarget(locations) {
  const navigation = waypointNavigation;
  const latest = latestOperatorMapTarget(locations, navigation.id);
  if (!latest) return;
  const moved = distanceMeters(navigation.target, latest.target) >= 25;
  navigation.target = latest.target;
  navigation.label = latest.label;
  $("waypointNavigationLabel").textContent = latest.label;
  if (moved) {
    navigation.shareDirty = true;
    navigation.shareGeneration = (navigation.shareGeneration || 0) + 1;
    if (navigation.mode === "route") {
      navigation.routeCoordinates = null;
      navigation.routeOrigin = null;
      navigation.routeError = "";
      navigation.centered = false;
    }
  }
}

function renderWaypointNavigationLine() {
  const map = commandDisplay() ? operationalMap : fieldMap;
  const source = map?.getSource("field-navigation");
  if (!source) return;
  const calculated = waypointNavigation?.mode === "route"
    && Array.isArray(waypointNavigation.routeCoordinates)
    && waypointNavigation.routeCoordinates.length >= 2;
  const points = calculated || waypointNavigation?.pinnedRoute
    ? waypointNavigation.routeCoordinates
    : waypointNavigation?.currentPoint
      ? [waypointNavigation.currentPoint, waypointNavigation.target]
      : [];
  const lines = points.length >= 2 ? [[points, calculated ? "route" : "direct"]] : [];
  if (waypointNavigation?.remainingWaypoints?.length) {
    lines.push([[waypointNavigation.target, ...waypointNavigation.remainingWaypoints.map(stop => stop.target)], "direct"]);
  }
  source.setData({type: "FeatureCollection", features: lines.map(([coordinates, mode]) => ({
    type: "Feature", geometry: {type: "LineString", coordinates}, properties: {mode},
  }))});
}

function fitCalculatedRoute(coordinates, maxZoom = 17) {
  const map = commandDisplay() ? operationalMap : fieldMap;
  if (!map || movingMapPoint(map) || operatorFocusByMap.get(map)?.following || !coordinates?.length || waypointNavigation?.centered) return;
  const points = [...coordinates, ...(waypointNavigation?.remainingWaypoints || []).map(stop => stop.target)];
  const lons = points.map((point) => point[0]);
  const lats = points.map((point) => point[1]);
  map.fitBounds(
    [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]],
    {padding: 80, maxZoom, duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 500},
  );
  waypointNavigation.centered = true;
}

function stopWaypointNavigation(announce = true, {unshare = true} = {}) {
  if (waypointNavigationWatchId !== null) navigator.geolocation?.clearWatch(waypointNavigationWatchId);
  const wasActive = Boolean(waypointNavigation);
  const mode = waypointNavigation?.mode;
  if (unshare && (waypointNavigation?.sharing || waypointNavigation?.sharePending)) {
    void sharedNavigation.write("DELETE").then(() => renderNavigationSharing()).catch(error => {
      toast(`Navigation ended locally; sharing could not be stopped: ${error.message}. Retry in Ops → Shared routes.`, true);
    });
  }
  waypointNavigation?.routeAbortController?.abort();
  waypointNavigationWatchId = null;
  waypointNavigation = null;
  intelPacks.setDrivingRoads(false);
  syncNativeLocationDemand();
  waypointArrivalReportPending = false;
  $("waypointNavigation").classList.add("hidden");
  $("waypointNavigation").classList.remove("arrived", "calculated");
  renderWaypointNavigationLine();
  renderNavigationSharing();
  if (wasActive && announce) toast(mode === "route" ? "Road navigation ended" : "Direct navigation ended");
}

async function reportWaypointArrival(position) {
  if (!waypointNavigation?.reportArrival || waypointArrivalReportPending || role !== "field") return;
  const now = Date.now();
  if (now - waypointNavigation.lastReportAttempt < 30000) return;
  waypointNavigation.lastReportAttempt = now;
  waypointArrivalReportPending = true;
  $("waypointNavigationState").textContent = "ON WAYPOINT · SHARING ARRIVAL";
  try {
    const data = await postJson("/api/send", {
      type: "position.updated",
      lat: Number(position.coords.latitude.toFixed(6)),
      lon: Number(position.coords.longitude.toFixed(6)),
      accuracy: Number(position.coords.accuracy.toFixed(1)),
    });
    if (!waypointNavigation) return;
    waypointNavigation.reported = true;
    $("waypointNavigationState").textContent = "ON WAYPOINT · TEAM NOTIFIED";
    showDelivery(data.delivery);
    await refreshFeed();
  } catch (error) {
    if (waypointNavigation) $("waypointNavigationState").textContent = "ON WAYPOINT · ARRIVAL NOT SENT";
    toast(`Arrival not sent · ${error.message}`, true);
  } finally {
    waypointArrivalReportPending = false;
  }
}

let lastPublicRouteRequest = 0;
async function requestCalculatedRoute(currentPoint) {
  if (commsOnly) return;
  const navigation = waypointNavigation;
  if (!navigation || navigation.pinnedRoute || navigation.mode !== "route" || navigation.routeLoading) return;
  const url = calculatedRouteUrl(currentPoint, navigation.target, undefined, navigation.routeProfile || "driving");
  if (!url) {
    navigation.routeError = "Invalid route coordinates";
    return;
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45000);
  navigation.routeAbortController?.abort();
  navigation.routeAbortController = controller;
  navigation.routeLoading = true;
  navigation.routeError = "";
  navigation.roadCheck = null;
  navigation.lastRouteAttempt = Date.now();
  $("waypointNavigationState").textContent = "CALCULATING ROUTE";
  try {
    // The public walking service permits at most one request/second. Reserve
    // slots across cancelled/replaced navigations as well as automatic reroutes.
    const payload = await calculateDeviceRoute(currentPoint, navigation.target, navigation.routeProfile || "driving", {
      signal: controller.signal,
      offlineOnly: localStorage.getItem(ROUTING_MODE_KEY) === "offline",
      checkClosures: true,
      beforeOnline: async () => {
        const requestAt = Math.max(Date.now(), lastPublicRouteRequest + 1100);
        lastPublicRouteRequest = requestAt;
        await new Promise(resolve => setTimeout(resolve, Math.max(0, requestAt - Date.now())));
      },
    });
    const route = parseCalculatedRoute(payload);
    if (waypointNavigation !== navigation || navigation.routeAbortController !== controller) return;
    navigation.routeCoordinates = route.coordinates;
    navigation.routeDistance = route.distance;
    navigation.routeDuration = route.duration;
    navigation.routeSteps = route.steps;
    navigation.routeSource = payload.source;
    navigation.roadCheck = payload.road_check;
    navigation.routeOrigin = [...currentPoint];
    navigation.shareDirty = true;
    navigation.shareGeneration = (navigation.shareGeneration || 0) + 1;
    renderWaypointNavigationLine();
    fitCalculatedRoute(route.coordinates);
  } catch (error) {
    if (waypointNavigation !== navigation || navigation.routeAbortController !== controller) return;
    navigation.routeCoordinates = null;
    navigation.routeError = error.name === "AbortError" ? "Route request timed out" : error.message;
  } finally {
    clearTimeout(timeout);
    if (waypointNavigation === navigation && navigation.routeAbortController === controller) {
      navigation.routeLoading = false;
      navigation.routeAbortController = null;
      if (navigation.lastPosition) updateWaypointNavigation(navigation.lastPosition);
    }
  }
}

function navigationWaypointLabel(navigation) {
  return navigation.waypointCount
    ? `${navigation.label} · ${navigation.waypointCount - navigation.remainingWaypoints.length}/${navigation.waypointCount}`
    : navigation.label;
}

function updateNavigationWaypoints(navigation, waypoints) {
  const visited = (navigation.waypointCount || 1) - (navigation.remainingWaypoints?.length || 0);
  navigation.remainingWaypoints = numberedWaypointSequence(waypoints, navigation.id).slice(1);
  const count = visited + navigation.remainingWaypoints.length;
  navigation.waypointCount = count > 1 ? count : 0;
}

function updateWaypointNavigation(position) {
  if (commsOnly) return;
  if (!waypointNavigation) return;
  const currentPoint = [Number(position.coords.longitude), Number(position.coords.latitude)];
  const accuracy = Number(position.coords.accuracy);
  if (!currentPoint.every(Number.isFinite)) return;
  waypointNavigation.lastPosition = position;
  waypointNavigation.currentPoint = currentPoint;
  waypointNavigation.currentAccuracy = accuracy;
  const accurate = !position.coords.approximate && Number.isFinite(accuracy) && accuracy > 0 && accuracy <= WAYPOINT_MAX_ARRIVAL_ACCURACY_METERS;
  let directDistance = distanceMeters(currentPoint, waypointNavigation.target);
  let arrived = accurate && position !== waypointNavigation.lastWaypointArrival
    && directDistance <= Math.max(WAYPOINT_ARRIVAL_RADIUS_METERS, accuracy);
  const advancing = arrived && Boolean(waypointNavigation.remainingWaypoints?.length);
  if (advancing) {
    const stop = waypointNavigation.remainingWaypoints.shift();
    waypointNavigation.routeAbortController?.abort();
    Object.assign(waypointNavigation, stop, {
      routeAbortController: null, routeOrigin: null, routeCoordinates: null, routeLoading: false,
      lastRouteAttempt: 0, routeError: "", roadCheck: null, routeSource: null, lastWaypointArrival: position,
      reported: false, lastReportAttempt: 0, shareDirty: true,
      shareGeneration: (waypointNavigation.shareGeneration || 0) + 1,
    });
    directDistance = distanceMeters(currentPoint, stop.target);
    arrived = false;
  }
  $("waypointNavigationLabel").textContent = navigationWaypointLabel(waypointNavigation);
  const bearing = bearingDegrees(currentPoint, waypointNavigation.target);
  const calculated = waypointNavigation.mode === "route" && waypointNavigation.routeCoordinates?.length >= 2;
  const routeLabel = waypointNavigation.pinnedRoute ? "SHARED ROUTE" : `${waypointNavigation.routeSource === "offline" ? "OFFLINE · " : ""}${waypointNavigation.routeProfile === "walking" ? "WALKING ROUTE" : "ROAD ROUTE"}`;
  $("waypointNavigationMode").textContent = waypointNavigation.mode === "route" ? routeLabel : "STRAIGHT LINE";
  $("waypointNavigationDistance").textContent = formatNavigationDistance(calculated ? waypointNavigation.routeDistance : directDistance);
  $("waypointNavigationBearing").textContent = calculated
    ? `${formatRouteDuration(waypointNavigation.routeDuration)} · ${waypointNavigation.pinnedRoute ? "PLAN" : waypointNavigation.routeProfile === "walking" ? "WALK" : "ROAD"}`
    : `${Math.round(bearing).toString().padStart(3, "0")}° ${cardinalBearing(bearing)}`;
  $("waypointNavigation").classList.toggle("arrived", arrived);
  const roadStatus = $("waypointRoadStatus"), roadCheck = waypointNavigation.roadCheck;
  if (roadStatus) {
    roadStatus.hidden = !roadCheck || waypointNavigation.pinnedRoute || !calculated;
    roadStatus.textContent = roadCheck?.warning || (roadCheck?.selected ? "Alternative chosen around reported closures" : "Known closures checked · coverage incomplete");
    roadStatus.title = [roadCheck?.warning, roadCheck?.note, ...(roadCheck?.closures || []).map(c => [c.title, c.reason, c.source].filter(Boolean).join(" · "))].filter(Boolean).join("\n");
    roadStatus.dataset.warning = String(Boolean(roadCheck?.warning));
  }
  if (!arrived) {
    if (waypointNavigation.mode === "route" && waypointNavigation.routeLoading) {
      $("waypointNavigationState").textContent = "CALCULATING ROUTE";
    } else if (waypointNavigation.mode === "route" && waypointNavigation.routeError) {
      $("waypointNavigationState").textContent = `${waypointNavigation.routeError.toUpperCase()} · DIRECT LINE SHOWN`;
    } else if (calculated) {
      const fix = Number.isFinite(accuracy) ? ` · ±${Math.round(accuracy)} M` : "";
      $("waypointNavigationState").textContent = waypointNavigation.pinnedRoute
        ? `FOLLOW SHARED PATH · ${formatNavigationDistance(directDistance)} TO DESTINATION${fix}`
        : `${routeInstruction(waypointNavigation.routeSteps)}${fix}`;
    } else {
      const fix = Number.isFinite(accuracy) ? ` · ±${Math.round(accuracy)} M` : "";
      $("waypointNavigationState").textContent = accurate ? `LIVE POSITION${fix}` : `WAITING FOR ACCURATE FIX${fix}`;
    }
  } else if (!waypointNavigation.reportArrival) {
    $("waypointNavigationState").textContent = waypointNavigation.pinnedRoute ? "AT SHARED DESTINATION" : "AT LAST VERIFIED POSITION";
  } else if (waypointNavigation.reported) {
    $("waypointNavigationState").textContent = "ON WAYPOINT · TEAM NOTIFIED";
  } else {
    void reportWaypointArrival(position);
  }
  renderWaypointNavigationLine();
  if (!waypointNavigation.pinnedRoute && waypointNavigation.mode === "route" && (!nativeLocation || accurate) && !arrived && !waypointNavigation.routeLoading
      && routeNeedsRefresh(
        waypointNavigation.routeOrigin,
        currentPoint,
        Date.now(),
        waypointNavigation.lastRouteAttempt,
        distanceMeters,
      )) {
    void requestCalculatedRoute(currentPoint);
  }
  if (waypointNavigation.mode !== "route" && !waypointNavigation.centered) {
    fitCalculatedRoute([currentPoint, waypointNavigation.target], 16);
  }
  renderNavigationSharing();
  const sharedOrigin = waypointNavigation.lastSharedOrigin;
  const directShareMoved = !waypointNavigation.pinnedRoute && (!sharedOrigin
    || (waypointNavigation.lastSharedMode === "direct" && distanceMeters(sharedOrigin, currentPoint) >= 25));
  const shareRefreshDue = !waypointNavigation.routeLoading && Date.now() - (waypointNavigation.lastSharedAt || 0) >= 20000;
  if (waypointNavigation.sharing && !waypointNavigation.sharePending
      && (advancing || shareRefreshDue && (waypointNavigation.shareDirty || directShareMoved))) {
    void publishNavigation(waypointNavigation);
  }
}

function navigateToTaxi(feature) {
  const [lon, lat] = feature.geometry.coordinates;
  if (role === "field") {
    startNavigation({id: "taxi", label: "Taxi’s reported position"}, [lon, lat], null, "taxi", "route", null, "walking");
    return;
  }
  const query = new URLSearchParams({api: "1", destination: `${lat},${lon}`, travelmode: "walking"});
  window.open(`https://www.google.com/maps/dir/?${query}`, "_blank", "noopener,noreferrer");
}

function startNavigation(properties, target, popup, targetKind, mode, sharedPlan = null, routeProfile = "driving", waypoints = []) {
  if (nativeLocation ? !nativeLocation.hasLocationPermission() : !navigator.geolocation) return toast("Location permission is needed for navigation", true);
  stopWaypointNavigation(false);
  if (commandDisplay()) $("map").append($("waypointNavigation"));
  waypointNavigation = {
    id: String(targetKind === "operator" ? properties.senderHash : properties.id),
    label: String(targetKind === "operator"
      ? properties.callsign || properties.label || "Operator"
      : properties.label || "Waypoint"),
    targetKind,
    reportArrival: targetKind === "waypoint",
    mode,
    routeProfile,
    target: target.map(Number),
    currentPoint: null,
    currentAccuracy: null,
    lastPosition: null,
    centered: false,
    reported: false,
    lastReportAttempt: 0,
    lastRouteAttempt: 0,
    routeOrigin: null,
    routeCoordinates: null,
    routeDistance: 0,
    routeDuration: 0,
    routeSteps: [],
    routeLoading: false,
    routeError: "",
    routeAbortController: null,
    sharing: false,
    sharePending: false,
    shareDirty: false,
    pinnedRoute: Boolean(sharedPlan),
    ...(waypoints.length ? {...waypoints[0], remainingWaypoints: waypoints.slice(1), waypointCount: waypoints.length} : {}),
    ...(sharedPlan ? {
      routeOrigin: sharedPlan.origin,
      routeCoordinates: sharedPlan.coordinates,
      routeDistance: sharedPlan.distance_m,
      routeDuration: sharedPlan.duration_s,
      sharedDirections: sharedPlan.directions || [],
      following: sharedPlan.sender_hash === localIdentityHash ? sharedPlan.following : {
        sender_hash: sharedPlan.sender_hash, route_id: sharedPlan.route_id,
      },
      sourceRevision: sharedPlan.sender_hash === localIdentityHash && sharedPlan.following ? 0 : sharedPlan.revision,
    } : {}),
  };
  $("waypointNavigationMode").textContent = mode === "route" ? routeProfile === "walking" ? "WALKING ROUTE" : "ROAD ROUTE" : "STRAIGHT LINE";
  intelPacks.setDrivingRoads(mode === "route" && routeProfile === "driving" && !sharedPlan);
  $("waypointNavigation").classList.toggle("calculated", mode === "route");
  $("waypointNavigationLabel").textContent = navigationWaypointLabel(waypointNavigation);
  $("waypointNavigationDistance").textContent = "—";
  $("waypointNavigationBearing").textContent = "—";
  $("waypointNavigationState").textContent = "ACQUIRING POSITION";
  $("waypointNavigation").classList.remove("hidden", "arrived");
  popup?.remove();
  renderNavigationSharing();
  if (waypoints.length) renderWaypointNavigationLine();
  if (sharedPlan) {
    $("waypointNavigationMode").textContent = `TEAM · ${mode === "route" ? "SHARED ROUTE" : "STRAIGHT LINE"}`;
    $("waypointNavigationDistance").textContent = formatNavigationDistance(sharedPlan.distance_m);
    $("waypointNavigationBearing").textContent = mode === "route" ? `${formatRouteDuration(sharedPlan.duration_s)} · PLAN` : "SHARED PATH";
    $("waypointNavigationState").textContent = "SHARED PATH · ACQUIRING POSITION";
    renderWaypointNavigationLine();
    fitCalculatedRoute(sharedPlan.coordinates);
  }
  const currentNavigation = waypointNavigation;
  void publishNavigation(currentNavigation);
  if (nativeLocation) syncNativeLocationDemand();
  else waypointNavigationWatchId = navigator.geolocation.watchPosition(
    position => { if (waypointNavigation === currentNavigation) updateWaypointNavigation(position); },
    (error) => {
      if (waypointNavigation !== currentNavigation) return;
      $("waypointNavigationState").textContent = "POSITION UNAVAILABLE";
      toast(error.message, true);
    },
    {enableHighAccuracy: true, maximumAge: 3000, timeout: 20000},
  );
  toast(`${mode === "route" ? routeProfile === "walking" ? "In-app walking route" : "In-app road route" : "Straight-line navigation"} · ${waypointNavigation.label}`);
}

function renderNavigationSharing() {
  const button = $("shareWaypointNavigation");
  const navigation = waypointNavigation;
  button.disabled = !navigation || navigation.sharePending;
  button.textContent = navigation?.sharePending ? "SHARING…" : navigation?.sharing ? "SHARED" : "SHARE";
  button.setAttribute("aria-pressed", String(Boolean(navigation?.sharing)));
  button.setAttribute("aria-label", navigation?.sharing ? "Stop sharing route with team" : "Share route with team");
  const own = sharedNavigation.own();
  $("navigationShareState").textContent = navigation?.sharing
    ? (own?.network?.queued ? "QUEUED · WAITING FOR TEAM" : "SHARED · VISIBLE TO TEAM")
    : "PRIVATE NAVIGATION";
}

async function stopNavigationSharing() {
  const navigation = waypointNavigation;
  const wasSharing = navigation?.sharing;
  if (navigation) {
    navigation.shareEpoch = (navigation.shareEpoch || 0) + 1;
    navigation.sharing = false;
    navigation.sharePending = true;
  }
  renderNavigationSharing();
  try {
    await sharedNavigation.write("DELETE");
    toast("Sharing stopped · navigation stays private");
  } catch (error) {
    if (navigation === waypointNavigation && navigation) navigation.sharing = wasSharing;
    throw error;
  } finally {
    if (navigation) navigation.sharePending = false;
    renderNavigationSharing();
  }
}

async function publishNavigation(navigation) {
  if (navigation !== waypointNavigation || navigation.sharePending) return;
  const generation = navigation.shareGeneration || 0;
  const epoch = navigation.shareEpoch || 0;
  let succeeded = false;
  try {
    const payload = navigationSharePayload(navigation, distanceMeters);
    if (navigation.targetKind === "taxi") payload.target_kind = "waypoint";
    navigation.sharePending = true;
    renderNavigationSharing();
    await sharedNavigation.write("PUT", payload);
    if (navigation !== waypointNavigation || epoch !== (navigation.shareEpoch || 0)) return;
    navigation.sharing = true;
    navigation.shareDirty = (navigation.shareGeneration || 0) !== generation;
    navigation.lastSharedAt = Date.now();
    navigation.lastSharedOrigin = payload.origin === payload.target ? null : payload.origin;
    navigation.lastSharedMode = payload.mode;
    succeeded = true;
  } catch (error) {
    if (navigation === waypointNavigation && epoch === (navigation.shareEpoch || 0)) {
      navigation.lastSharedAt = Date.now();
      toast(`Route not shared: ${error.message}`, true);
    }
  } finally {
    if (epoch === (navigation.shareEpoch || 0)) navigation.sharePending = false;
    renderNavigationSharing();
    if (succeeded && navigation === waypointNavigation && navigation.sharing && navigation.shareDirty) void publishNavigation(navigation);
  }
}

function followSharedNavigation(plan) {
  setFieldPage("map");
  startNavigation({id: plan.target_id || plan.route_id, label: plan.label}, plan.target, null, "shared", plan.mode, plan);
}

function synchronizeSharedNavigation(plans) {
  renderNavigationSharing();
  const navigation = waypointNavigation;
  if (!navigation?.following) return;
  const source = plans.find(plan => plan.sender_hash === navigation.following.sender_hash);
  if (!source) return; // A missing snapshot is not evidence of a stopped route.
  if (!source.active || source.route_id !== navigation.following.route_id) {
    stopWaypointNavigation(false);
    toast("The shared route ended or was replaced. Choose a current route in Ops.");
    return;
  }
  if (source.revision <= navigation.sourceRevision) return;
  navigation.sourceRevision = source.revision;
  navigation.target = source.target;
  navigation.label = source.label;
  navigation.mode = source.mode;
  navigation.routeOrigin = source.origin;
  navigation.routeCoordinates = source.coordinates;
  navigation.routeDistance = source.distance_m;
  navigation.routeDuration = source.duration_s;
  navigation.sharedDirections = source.directions || [];
  navigation.shareDirty = true;
  navigation.shareGeneration = (navigation.shareGeneration || 0) + 1;
  $("waypointNavigationLabel").textContent = source.label;
  renderWaypointNavigationLine();
  if (navigation.lastPosition) updateWaypointNavigation(navigation.lastPosition);
  if (navigation.sharing) void publishNavigation(navigation);
}

function showMapFeaturePopup(map, Popup, feature, lngLat) {
  if (movingMapPoint(map)) return;
  mapFeaturePopups.get(map)?.remove();
  const properties = feature.properties || {};
  if (String(properties.kind).startsWith("shared-navigation-")) {
    sharedNavigation.showFeature(map, Popup, feature, lngLat);
    return;
  }
  const content = document.createElement("div");
  content.className = "map-popup";
  const title = document.createElement("strong");
  title.textContent = properties.label || "MAP ITEM";
  const meta = document.createElement("small");
  const kind = properties.mapKind || properties.kind || "map item";
  meta.textContent = properties.automatic
    ? `${String(properties.markerType || kind).toUpperCase()} · AUTO · SIGNED SOURCE`
    : propertyFlag(properties.queued)
      ? `${String(properties.markerType || kind).toUpperCase()} · LOCAL · QUEUED`
    : `${String(properties.markerType || kind).toUpperCase()} · SIGNED SOURCE`;
  content.append(title, meta);
  let position;
  if (kind === "operator") {
    position = document.createElement("p");
    position.textContent = positionUpdateLabel(properties.observedAt);
    content.append(position);
  }
  const isMapReport = propertyFlag(properties.isMapReport);
  if (isMapReport) {
    if (propertyFlag(properties.reportUrgent)) {
      const urgency = document.createElement("small");
      urgency.className = "map-report-urgency";
      urgency.textContent = "URGENT";
      content.append(urgency);
    }
    if (properties.reportDescription) {
      const detail = document.createElement("p");
      detail.textContent = properties.reportDescription;
      content.append(detail);
    }
    const attribution = document.createElement("small");
    attribution.textContent = `${properties.callsign || "Reporter"} · ${new Date(Number(properties.reportedAt) * 1000).toLocaleString()}`;
    content.append(attribution);
  }
  if (properties.reportMessage) {
    const report = document.createElement("p");
    const projection = properties.approximate
      ? "approximate; anchored to the reporter’s latest verified fix"
      : "derived from the reporter’s latest verified fix";
    report.textContent = `Reported by ${properties.callsign}: “${properties.reportMessage}” · ${projection}`;
    content.append(report);
  }
  if (!isMapReport && (properties.state || properties.landmark || properties.reportedAt)) {
    const detail = document.createElement("small");
    const parts = [];
    if (properties.state) parts.push(properties.state);
    if (properties.landmark) parts.push(`LANDMARK: ${properties.landmarkName || properties.landmark}${properties.landmarkResolved ? " · OPENSTREETMAP" : " (NOT MAP-RESOLVED)"}`);
    if (properties.reportType === "last-seen" && properties.observedAt) {
      parts.push(`LAST SEEN ${new Date(Number(properties.observedAt) * 1000).toLocaleTimeString([], {hour: "2-digit", minute: "2-digit"})}`);
    }
    if (properties.reportedAt) parts.push(new Date(Number(properties.reportedAt) * 1000).toLocaleTimeString([], {hour: "2-digit", minute: "2-digit"}));
    detail.textContent = parts.join(" · ");
    content.append(detail);
  }
  const pixel = map.project(lngLat);
  const below = pixel.y < map.getCanvas().clientHeight / 2;
  const scrollable = isMapReport || kind === "operator" || properties.markerType === "waypoint";
  if (scrollable) {
    content.style.maxHeight = `${Math.max(120, (below ? map.getCanvas().clientHeight - pixel.y : pixel.y) - 48)}px`;
    content.style.overflowY = "auto";
  }
  const popup = new Popup({closeButton: true, offset: 12, ...(scrollable ? {anchor: below ? "top" : "bottom"} : {})}).setLngLat(lngLat).setDOMContent(content).addTo(map);
  mapFeaturePopups.set(map, popup);
  popup.once("close", () => {
    if (mapFeaturePopups.get(map) === popup) mapFeaturePopups.delete(map);
  });
  const capabilities = mapTargetCapabilities({
    role,
    kind,
    markerType: properties.markerType,
    senderHash: properties.senderHash,
    localIdentityHash,
  });
  if (capabilities.navigate) {
    const actions = document.createElement("div");
    actions.className = "map-popup-actions";
    const prompt = document.createElement("span");
    prompt.textContent = kind === "operator" ? "OPERATOR ACTIONS" : "WAYPOINT ACTIONS";
    const sequence = capabilities.targetKind === "waypoint"
      ? numberedWaypointSequence(Array.from(waypointMarkersByMap.get(map)?.values() || [], entry => entry.event), properties.id)
      : [];
    actions.append(prompt);
    if (sequence.length) {
      const note = document.createElement("small");
      note.className = "map-navigation-note";
      note.textContent = `Continues to ${sequence[1].label} on arrival.`;
      actions.append(note);
    }
    const navigate = (mode, profile) => startNavigation(properties, operatorFocusByMap.get(map)?.target || feature.geometry.coordinates, popup, capabilities.targetKind,
      mode, null, profile, sequence);
    const straight = document.createElement("button");
    straight.type = "button";
    straight.className = "map-navigation-choice";
    straight.innerHTML = '<b aria-hidden="true">↗</b><span>DIRECT LINE<small>Bearing + distance in Reticom</small></span>';
    straight.addEventListener("click", () => navigate("direct"));
    const calculated = document.createElement("button");
    calculated.type = "button";
    calculated.className = "map-navigation-choice secondary";
    calculated.innerHTML = '<b aria-hidden="true">⌁</b><span>DRIVING ROUTE<small>Road route inside Reticom</small></span>';
    calculated.addEventListener("click", () => navigate("route", "driving"));
    const walking = document.createElement("button");
    walking.type = "button";
    walking.className = "map-navigation-choice secondary";
    walking.innerHTML = '<b aria-hidden="true">↟</b><span>WALKING ROUTE<small>Footpaths + walkable roads in Reticom</small></span>';
    walking.addEventListener("click", () => navigate("route", "walking"));
    actions.append(straight, walking, calculated);
    if (capabilities.privateChat) {
      const chat = document.createElement("button");
      chat.type = "button";
      chat.className = "map-navigation-choice chat";
      chat.innerHTML = '<b aria-hidden="true">••</b><span>PRIVATE CHAT<small>Encrypted Reticulum link</small></span>';
      chat.addEventListener("click", () => {
        popup.remove();
        setFieldPage("ops");
        openPrivateChat(properties.senderHash);
      });
      actions.append(chat);
    }
    content.append(actions);
  }
  if (capabilities.follow) {
    const follow = document.createElement("button");
    follow.type = "button";
    follow.className = "secondary";
    follow.textContent = "Follow";
    content.append(follow);
    operatorFocusByMap.set(map, createOperatorMapFocus(map, popup, follow, position, properties.senderHash, feature.geometry.coordinates));
    popup.once("close", () => operatorFocusByMap.delete(map));
  }
  if (kind === "marker" && propertyFlag(properties.movable) && propertyFlag(properties.removable)) {
    const move = document.createElement("button");
    move.type = "button";
    move.className = "map-move-action";
    move.textContent = "Move point";
    move.onclick = () => {
      popup.remove();
      const destination = fieldTeamDestination;
      startPointMove(map, feature.geometry.coordinates, properties.label || "point", async position => {
        if (role === "field" && fieldTeamDestination !== destination) throw new Error("The active team changed");
        const response = await fetch(`/api/map/markers/${encodeURIComponent(properties.id)}/position`, {
          method: "PUT", headers: {"content-type": "application/json"},
          body: JSON.stringify({...position, previous: properties.moveId || ""}),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.detail || "Could not move point");
        if (role === "field" && fieldTeamDestination === destination) {
          fieldEvents = fieldEvents.map(event => event.id === properties.id
            ? {...event, ...position, position_view: data.position_view || {revision: data.event.move_revision, update_id: data.event.id,
              updated_at: data.event.created_at, ...position}} : event);
          saveFieldEventCache(destination, fieldEvents);
          if (commandDisplay()) renderJoinedCommand(fieldEvents);
          else void renderFieldMap(fieldEvents, {preserveView: true});
        }
        showDelivery(data.delivery);
        toast(data.delivery?.status === "queued" ? "Point moved locally · queued for team" : "Point moved");
        if (role === "gateway") void refresh();
        else void refreshFeed();
      });
    };
    content.append(move);
  }
  if (kind !== "operator" && propertyFlag(properties.removable)) {
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "map-remove-action";
    remove.textContent = "REMOVE";
    remove.addEventListener("click", () => deleteMapItem(kind, properties.id, remove, popup));
    content.append(remove);
  }
}

function installMapFeatureInteractions(map, Popup, pointLayers, drawingLayer) {
  const interactiveLayers = [...pointLayers, drawingLayer, `${drawingLayer}-names`, `${drawingLayer}-pattern`, `${drawingLayer}-fill`, "shared-navigation-targets", "shared-navigation-lines"];
  map.on("click", (event) => {
    if ((map === operationalMap && commandMapEditor?.drawMode) || (map === fieldMap && fieldMapEditor?.drawMode)) return;
    const radius = matchMedia("(pointer: coarse)").matches ? 18 : 10;
    const feature = mapClickTarget(map.queryRenderedFeatures(
      [[event.point.x - radius, event.point.y - radius], [event.point.x + radius, event.point.y + radius]],
      {layers: interactiveLayers},
    ));
    if (!feature) return;
    const popupPosition = feature.geometry.type === "Point" ? feature.geometry.coordinates : event.lngLat;
    showMapFeaturePopup(map, Popup, feature, popupPosition);
  });
  for (const layer of interactiveLayers) {
    map.on("mouseenter", layer, () => { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", layer, () => { map.getCanvas().style.cursor = ""; });
  }
}

function localOperatorStatus() {
  return {
    linked: liveVoiceReady,
    audio: !incomingAlertsEnabled ? "muted" : incomingAudioReady ? "on" : "blocked",
    location: commsOnly ? "transmit" : (movementWatchId !== null || nativeMovementTracking) ? "sharing" : "off",
  };
}

function operatorStatusIcons(sender) {
  const status = sender === localIdentityHash ? localOperatorStatus() : operatorStatusSnapshot?.[sender];
  const linked = status?.linked ?? (operatorStatusSnapshot ? false : null);
  const icon = (label, path, active = false) => `<svg class="operator-status-icon${active ? " active" : ""}" viewBox="0 0 24 24" role="img" aria-label="${label}"><title>${label}</title><path d="${path}"/></svg>`;
  const link = "m10 13 4-4m-5 7-2 2a3 3 0 0 1-4-4l4-4a3 3 0 0 1 4 0m2-3 2-2a3 3 0 0 1 4 4l-4 4a3 3 0 0 1-4 0";
  const speaker = "M4 10v4h4l4 3V7l-4 3H4";
  const pin = "M12 21s6-6 6-11a6 6 0 0 0-12 0c0 5 6 11 6 11Zm0-9a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z";
  return [
    linked === true ? icon("Live link connected", link, true)
      : linked === false ? icon("No live link", `${link} M4 4l16 16`) : icon("Live link status unknown", link),
    status?.audio === "on" ? icon("Incoming audio active", `${speaker} M15 9a4 4 0 0 1 0 6m2-8a7 7 0 0 1 0 10`, true)
      : status?.audio === "muted" ? icon("Incoming audio muted", `${speaker} M16 9l4 4m0-4-4 4`)
      : status?.audio === "blocked" ? icon("Incoming audio needs to be armed", `${speaker} M17 8v5m0 3h.01`)
      : icon("Incoming audio status unknown", `${speaker} M19 9a2 2 0 0 1-1 2c-.7.5-1 1-1 2m0 3h.01`),
    status?.location === "sharing" ? icon("Automatic location sharing active", pin, true)
      : status?.location === "off" ? icon("Automatic location sharing off", `${pin} M4 4l16 16`)
      : status?.location === "transmit" ? icon("Shares location with team messages and voice broadcasts when a fix is available", "M11 21s5-6 5-11a5 5 0 0 0-10 0c0 5 5 11 5 11Zm0-9a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm7-4a4 4 0 0 1 0 4m2-6a7 7 0 0 1 0 8", true)
      : icon("Location sharing status unknown", pin),
  ].join("");
}

function openRosterRows(list) {
  return new Set([...list.querySelectorAll("[data-roster-peer][open]")].map(row => row.dataset.rosterPeer));
}

function operatorRow(operator, sender, expanded, action = "", position = "") {
  const count = operator.event_count ?? operator.count;
  return `<article class="operator roster-row"><details data-roster-peer="${escapeHtml(sender)}" ${expanded.has(sender) ? "open" : ""}>
    <summary>
      <b class="operator-glyph" style="color:${operatorColor(operator.color)}">${operatorGlyph(operator.icon)}</b>
      <span class="roster-identity"><strong>${escapeHtml(operator.callsign)}</strong><small>Last seen ${timeLabel(operator.last_seen)}</small></span>
      <span class="operator-status" data-operator-status="${escapeHtml(sender)}">${operatorStatusIcons(sender)}</span>
    </summary>
    <div class="roster-details">${position ? `<span>${position}</span>` : ""}<span>${count} verified event${count === 1 ? "" : "s"}</span><code>${escapeHtml(sender)}</code></div>
  </details>${action}</article>`;
}

function setOperatorStatusSnapshot(snapshot) {
  operatorStatusSnapshot = snapshot && typeof snapshot === "object" && !Array.isArray(snapshot) ? snapshot : null;
  document.querySelectorAll("[data-operator-status]").forEach(row => {
    row.innerHTML = operatorStatusIcons(row.dataset.operatorStatus);
  });
}

function updateLocalOperatorIcons() {
  const status = localOperatorStatus();
  const key = JSON.stringify(status);
  if (displayedLocalOperatorStatus !== key) {
    displayedLocalOperatorStatus = key;
    document.querySelectorAll(`[data-operator-status="${CSS.escape(localIdentityHash)}"]`).forEach(row => {
      row.innerHTML = operatorStatusIcons(localIdentityHash);
    });
  }
  return status;
}

function publishOperatorStatus() {
  const {audio, location} = updateLocalOperatorIcons();
  const message = JSON.stringify({action: "operator.status", audio, location});
  if (!teamOperational || liveVoiceSocket?.readyState !== WebSocket.OPEN || sentOperatorStatus === message) return;
  liveVoiceSocket.send(message);
  sentOperatorStatus = message;
}

function renderOperators(operators, events) {
  if (!operators.length) { $("operatorList").className = "operator-list empty-copy"; $("operatorList").textContent = "Waiting for the first verified operator event."; return; }
  const displayedPositions = new Map(
    currentLocations(events)
      .filter((event) => event.type === "position.updated")
      .map((event) => [event.network?.sender_hash || event.callsign, event]),
  );
  $("operatorList").className = "operator-list";
  const expanded = openRosterRows($("operatorList"));
  $("operatorList").innerHTML = operators.map(operator => {
    const position = displayedPositions.get(operator.sender_hash);
    return operatorRow(operator, operator.sender_hash, expanded, "", position ? `${position.lat.toFixed(5)}, ${position.lon.toFixed(5)}` : "No reliable position");
  }).join("");
}

function renderUser(user) {
  if (!user) return;
  const joinCallsign = $("joinCallsign");
  if (joinCallsign.value === currentUser.callsign && joinCallsign.value !== user.callsign) joinCallsign.value = user.callsign;
  currentUser = user;
  $("topbarCallsign").textContent = user.callsign;
  $("settingsProfileName").textContent = user.callsign;
  $("userSettingsToggle").setAttribute("aria-label", `Open user settings for ${user.callsign}`);
}

function renderUserOptions() {
  const user = currentUser;
  $("settingsCallsign").value = user.callsign;
  selectedUserIcon = user.icon;
  selectedUserColor = user.color || "moss";
  document.querySelectorAll(".icon-picker button").forEach((button) => {
    const selected = button.dataset.icon === user.icon;
    button.classList.toggle("selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
  document.querySelectorAll(".color-picker button").forEach((button) => {
    const selected = button.dataset.color === selectedUserColor;
    button.classList.toggle("selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
}

function renderJoinedCommand(events) {
  commandEvents = events;
  const operators = new Map();
  for (const event of [...events].reverse()) {
    const sender = event.network?.sender_hash;
    if (!sender || event.network?.verified === false || event.type.startsWith("private.")) continue;
    const previous = operators.get(sender);
    operators.set(sender, {sender_hash: sender, callsign: event.callsign, icon: event.icon, color: event.color, last_seen: event.network.received_at, event_count: (previous?.event_count || 0) + 1});
  }
  primeRecentVoiceTranscripts(events);
  renderTimeline(combinedCommsEvents(events, privateMessages));
  renderOperators([...operators.values()], events);
  renderMapMessages(events, "commandLatestMessages");
  if (teamOperational) void renderMap(events);
}

function renderCommandUser(user) {
  if (!user) return;
  currentUser = user;
  $("commandSenderBadge").textContent = `${operatorGlyph(user.icon)} ${user.callsign}`;
  $("commandSenderBadge").style.color = operatorColor(user.color);
}

function refreshAiMarkerStatus() {
  if (!commandDisplay()) return;
  fetch(apiUrl("/api/ai/markers"), {cache: "no-store"}).then(response => response.ok ? response.json() : null).then(state => {
    const label = $("commandAiStatus");
    if (!label || !state) return;
    commandAiEnabled = state.enabled;
    commandAiReports = state.reports || {};
    privateAiMarkers = state.private_markers || [];
    document.querySelectorAll("[data-ai-report-id]").forEach(element => {
      element.textContent = aiReportLabel(element.dataset.aiReportId);
    });
    label.hidden = !state.enabled;
    const names = {waiting: "Listening", transcribing: "Transcribing speech", interpreting: "Interpreting speech", publishing: "Adding markers", created: "Markers added", cancelled: "Marker cancelled", no_marker: "No map action", needs_clarification: "Needs clarification", error: "Unavailable"};
    label.textContent = `LOCAL AI · ${names[state.state] || state.state}${state.reason ? " · " + state.reason : ""}`;
    label.title = state.model || "";
  }).catch(() => {});
}

let intelTeamAccess;
function renderTeam(team) {
  if (!commsOnly) refreshAiMarkerStatus();
  currentTeamModules = Array.isArray(team.modules) ? team.modules : [];
  const previousEveryoneAdmin = currentEveryoneAdmin;
  currentEveryoneAdmin = team.everyone_admin === true;
  currentTeamHosted = team.hosted === true;
  currentTeamAdmin = role === "gateway" || team.admin === true || currentTeamHosted;
  currentTeamJoinCode = team.join_code || "";
  if (previousEveryoneAdmin !== currentEveryoneAdmin) lastFieldMapSignature = "";
  const tasksEnabled = currentTeamModules.includes("tasks");
  teamOperational = role === "gateway" ? Boolean(team.created) : Boolean(team.joined);
  const statusDestination = teamOperational ? team.destination : null;
  if (statusDestination !== operatorStatusDestination) {
    operatorStatusDestination = statusDestination;
    setOperatorStatusSnapshot(null);
    if (liveVoiceSocket) {
      liveVoiceSocket.close(1000, "Team changed");
      liveVoiceSocket = null;
      setLiveVoiceAvailability(false, 0);
    }
  }
  const access = JSON.stringify([team.join_code, team.joined, team.hosted, team.membership_status, currentTeamAdmin]);
  if (intelTeamAccess !== access) {
    intelTeamAccess = access;
    void intelPacks.refresh({resetHostData: true});
    mapFiles.accessChanged();
  } else mapFiles.refreshIfOpen();
  updateCommsMode();
  if (teamOperational && (role === "gateway" || team.membership_status === "approved")) connectLiveVoice();
  else if (liveVoiceSocket) liveVoiceSocket.close(1000, "No active team");
  const activeTeam = commandDisplay() ? Boolean(team.created || team.joined) : Boolean(team.joined);
  const canManageTeam = activeTeam && currentTeamAdmin;
  membershipSettings.update(team, localIdentityHash, canManageTeam);
  if (canManageTeam && location.hash === "#membership-requests") {
    history.replaceState(history.state, "", location.href.split("#")[0]);
    membershipSettings.open($("adminSettingsToggle"));
  }
  $("adminSettingsToggle").classList.toggle("hidden", !canManageTeam);
  document.querySelectorAll("[data-open-admin-settings]").forEach(button => {
    button.classList.toggle("hidden", !canManageTeam);
  });
  if (!canManageTeam) {
    $("adminSettingsPanel").classList.add("hidden");
    $("adminSettingsToggle").setAttribute("aria-expanded", "false");
  } else {
    $("adminTeamName").textContent = team.name || "Joined team";
    $("adminJoinCode").textContent = currentTeamJoinCode || "Unavailable";
    $("adminHostState").textContent = currentTeamHosted || role === "gateway"
      ? "This device controls the hosted team directly."
      : "Admin changes use an identified Reticulum Link to the team host.";
    $("fieldToggleTasksModule").textContent = tasksEnabled ? "ON" : "OFF";
    $("fieldToggleTasksModule").setAttribute("aria-pressed", String(tasksEnabled));
    $("fieldToggleEveryoneAdmin").textContent = currentEveryoneAdmin ? "ON" : "OFF";
    $("fieldToggleEveryoneAdmin").setAttribute("aria-pressed", String(currentEveryoneAdmin));
  }
  if (commandDisplay()) {
    const active = activeTeam;
    $("commandSetup").classList.toggle("hidden", active);
    $("commandView").classList.toggle("hidden", !active);
    $("fieldSetup").classList.add("hidden");
    $("fieldView").classList.add("hidden");
    $("fieldBottomNav").classList.add("hidden");
    commandCanvas ||= createCommandWorkspace({
      resizeMap: () => operationalMap?.resize(),
      openDraw: () => {
        if (commandMapEditor) openMapContextMenu(commandMapEditor, 60, 60);
        else toast("Map is still loading", true);
      },
      openMembers: () => document.querySelector("[data-open-membership]")?.click(),
    });
    commandCanvas.update({active, name: team.name, tasks: tasksEnabled, admin: currentTeamAdmin});
    if (active) {
      $("commandTeamName").textContent = team.name || "Joined team · awaiting sync";
      $("commandJoinCode").textContent = team.join_code;
      $("teamQr").src = apiUrl(`/api/team/qr?v=${team.created_at}`);
      $("commandTasksModule").classList.toggle("hidden", !tasksEnabled);
      $("clearMessageHistory").classList.toggle("hidden", !currentTeamAdmin);
      $("commandTasksModule").querySelector(".task-create").classList.toggle("hidden", !currentTeamAdmin);
    }
    return;
  }
  $("fieldSetup").classList.toggle("hidden", team.joined);
  $("fieldView").classList.toggle("hidden", !team.joined);
  $("fieldBottomNav").classList.toggle("hidden", !team.joined);
  $("teamSessionSettings").classList.toggle("hidden", !team.joined);
  if (team.joined) {
    $("fieldTeamName").textContent = team.name || "Joined team";
    $("fieldTeamDestination").textContent = shortHash(team.destination, 12);
    $("settingsTeamName").textContent = team.name || "Joined team";
    $("fieldAdminMode").classList.toggle("hidden", !currentTeamAdmin);
    $("fieldTasksModule").classList.toggle("hidden", !tasksEnabled);
  }
}

function renderTasks(tasks, targetId, field = false) {
  const list = $(targetId);
  const callsign = currentUser.callsign.toLowerCase();
  const visible = field
    ? tasks.filter((task) => !task.assignee || task.assignee.toLowerCase() === callsign)
    : tasks;
  if (!visible.length) {
    list.className = "task-list empty-copy";
    list.textContent = field ? "No assignments for this callsign." : "No tasks yet.";
    return;
  }
  list.className = "task-list";
  list.innerHTML = visible.map((task) => `
    <article class="task ${task.completed_at ? "done" : ""}">
      <div><strong>${escapeHtml(task.title)}</strong><span>${task.assignee ? `FOR ${escapeHtml(task.assignee)}` : "OPEN TO TEAM"}${task.completed_at ? ` · DONE BY ${escapeHtml(task.completed_by || "FIELD")}` : ""}</span></div>
      ${field && !task.completed_at
        ? `<button class="secondary compact task-complete" data-task-id="${escapeHtml(task.id)}">COMPLETE</button>`
        : !field && currentTeamAdmin
          ? `<div class="task-actions"><span class="task-status">${task.completed_at ? "✓ DONE" : "OPEN"}</span><button class="text-button task-delete" data-task-id="${escapeHtml(task.id)}" data-confirm="false" aria-label="Delete ${task.completed_at ? "completed" : "open"} task ${escapeHtml(task.title)}">DELETE</button></div>`
          : `<span class="task-status">${task.completed_at ? "✓ DONE" : "OPEN"}</span>`}
    </article>`).join("");
}

async function refreshTasks() {
  if (!currentTeamModules.includes("tasks") || tasksLoading) return;
  tasksLoading = true;
  try {
    const response = await fetch("/api/tasks", {cache: "no-store"});
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || "Task sync failed");
    renderTasks(data.tasks || [], commandDisplay() ? "commandTaskList" : "fieldTaskList", !commandDisplay());
    if (role === "field") {
      $("taskSyncState").textContent = `RNS · ${Math.round(data.network?.response_ms || 0)} MS`;
      $("taskSyncState").classList.add("synced");
    }
  } catch (error) {
    if (role === "field") {
      $("taskSyncState").textContent = "SYNC FAILED";
      $("taskSyncState").classList.remove("synced");
      $("fieldTaskList").className = "task-list empty-copy";
      $("fieldTaskList").textContent = error.message;
    }
  } finally {
    tasksLoading = false;
  }
}

function renderMapMessages(events, containerId) {
  const container = $(containerId);
  const isFieldOverlay = containerId === "latestMessages";
  const latest = mapOverlayMessages(events, {
    localIdentityHash,
    readIds: readMapMessageIds,
  });
  if (!latest.length) {
    container.replaceChildren();
    container.classList.add("hidden");
    return;
  }
  container.classList.remove("hidden");
  container.innerHTML = latest.map((event) => {
    const automaticReport = event.type === "ptt.broadcast" ? null : parseAutomaticReport(contactReportText(event));
    const contact = automaticReport?.type === "contact";
    const typeLabel = event.type === "ptt.broadcast" ? "VOICE" : automaticReport ? (automaticReport.action === "cancel-last" ? "MAP CANCEL" : "MAP REPORT") : "MESSAGE";
    return `
      <article class="latest-message ${automaticReport ? "contact-message" : ""}" data-map-message-id="${escapeHtml(event.id)}" data-map-message-team="${escapeHtml(readMapMessageDestination || "")}">
        <div><span class="map-message-type ${automaticReport ? "contact" : ""}">${typeLabel}</span><b class="operator-glyph" style="color:${operatorColor(event.color)}">${operatorGlyph(event.icon)}</b><strong>${escapeHtml(event.callsign)}</strong><time>${timeLabel(event.network.received_at)}</time>${ownMessageRemoveButton(event)}<button class="map-message-read" type="button" aria-label="Dismiss message from ${escapeHtml(event.callsign)} from map" title="Dismiss from map · keep in intel feed">${isFieldOverlay ? "✓" : "×"}</button></div>
        ${event.type === "ptt.broadcast" ? eventDescription(event) : `<p>${escapeHtml(event.message)}</p>`}
      </article>`;
  }).join("");
}

function renderLatestMessages(events) {
  renderMapMessages(events, "latestMessages");
}

function finishMapMessageCard(card, messageId, direction = 1) {
  if (!card || !messageId || card.dataset.mapMessageTeam !== (readMapMessageDestination || "")) return;
  const containerId = card.closest(".latest-messages")?.id;
  if (!["commandLatestMessages", "latestMessages"].includes(containerId)) return;
  const destination = readMapMessageDestination;
  const hadFocus = card.contains(document.activeElement);
  readMapMessageIds.add(messageId);
  saveReadMapMessages();
  card.classList.remove("swiping", "settling");
  card.classList.add("dismissing");
  card.style.setProperty("--map-message-swipe-x", `${direction * Math.max(card.offsetWidth * 1.25, window.innerWidth)}px`);
  card.style.setProperty("--map-message-swipe-opacity", "0");
  window.setTimeout(() => {
    if (destination !== readMapMessageDestination) return;
    renderMapMessages(containerId === "commandLatestMessages" ? commandEvents : fieldEvents, containerId);
    if (hadFocus) ($(containerId).querySelector(".map-message-read") || $("intelPacksToggle"))?.focus();
  }, 190);
}

function settleMapMessageCard(card) {
  card.classList.remove("swiping");
  card.classList.add("settling");
  card.style.setProperty("--map-message-swipe-x", "0px");
  card.style.setProperty("--map-message-swipe-opacity", "1");
  window.setTimeout(() => {
    if (!card.isConnected) return;
    card.classList.remove("settling");
    card.style.removeProperty("--map-message-swipe-x");
    card.style.removeProperty("--map-message-swipe-opacity");
  }, 190);
}

function beginMapMessageSwipe(event) {
  const mobileLayout = matchMedia("(max-width: 700px)").matches || event.pointerType === "touch";
  if (!mobileLayout || event.target.closest("button, audio, .voice-player")) return;
  const card = event.target.closest(".latest-message[data-map-message-id]");
  if (!card) return;
  mapMessageSwipe = {
    card,
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    startedAt: performance.now(),
    width: card.offsetWidth,
    active: false,
  };
  event.stopPropagation();
  try { card.setPointerCapture(event.pointerId); } catch { /* The gesture can continue without capture. */ }
}

function moveMapMessageSwipe(event) {
  const swipe = mapMessageSwipe;
  if (!swipe || swipe.pointerId !== event.pointerId) return;
  event.stopPropagation();
  const deltaX = event.clientX - swipe.startX;
  const deltaY = event.clientY - swipe.startY;
  if (!swipe.active) {
    if (Math.abs(deltaX) < 10 && Math.abs(deltaY) < 10) return;
    if (Math.abs(deltaY) >= Math.abs(deltaX)) {
      mapMessageSwipe = null;
      return;
    }
    swipe.active = true;
    swipe.card.classList.add("swiping");
  }
  event.preventDefault();
  const limitedX = Math.sign(deltaX) * Math.min(Math.abs(deltaX), swipe.width * 1.05);
  swipe.card.style.setProperty("--map-message-swipe-x", `${limitedX}px`);
  swipe.card.style.setProperty("--map-message-swipe-opacity", String(Math.max(0.38, 1 - Math.abs(limitedX) / swipe.width * 0.72)));
}

function endMapMessageSwipe(event, cancelled = false) {
  const swipe = mapMessageSwipe;
  if (!swipe || swipe.pointerId !== event.pointerId) return;
  event.stopPropagation();
  mapMessageSwipe = null;
  if (!swipe.active) return;
  suppressMapMessageClickUntil = performance.now() + 350;
  const deltaX = event.clientX - swipe.startX;
  const deltaY = event.clientY - swipe.startY;
  if (!cancelled && shouldDismissMapMessage({deltaX, deltaY, width: swipe.width, elapsedMs: performance.now() - swipe.startedAt})) {
    finishMapMessageCard(swipe.card, swipe.card.dataset.mapMessageId, Math.sign(deltaX) || 1);
  } else {
    settleMapMessageCard(swipe.card);
  }
}

function ownMessageRemoveButton(event) {
  const mayRemove = role === "gateway" || currentTeamAdmin || event.network?.sender_hash === localIdentityHash;
  if (event.type !== "chat.message" || !mayRemove) return "";
  return `<button class="message-delete" data-message-id="${escapeHtml(event.id)}" aria-label="Remove team message">REMOVE</button>`;
}

const feedRowMarkup = new WeakMap();
const feedBottomMargin = 40;
let previousFeedHeight = 0;
new ResizeObserver(([{target}]) => {
  const height = target.clientHeight;
  // Keep the latest message above the keyboard when it shortens the thread.
  if (height && height < previousFeedHeight && target.scrollHeight - target.scrollTop - previousFeedHeight <= feedBottomMargin) {
    target.scrollTop = target.scrollHeight;
  }
  previousFeedHeight = height;
}).observe($("feedThread"));

function renderFieldFeed(events, showLatest = false) {
  const all = intelEvents(events);
  const filter = $("fieldFeedFilter").value;
  const visibleEvents = all.reverse().filter(event => {
    if (filter === "all") return true;
    if (["chat.message", "private.message"].includes(event.type)) return filter === "text";
    if (["ptt.broadcast", "private.ptt"].includes(event.type)) return filter === "voice";
    return filter === "other";
  }).sort((a, b) => (a.network?.received_at || a.created_at || 0) - (b.network?.received_at || b.created_at || 0));
  $("feedCount").textContent = `${visibleEvents.length} event${visibleEvents.length === 1 ? "" : "s"}`;
  const list = $("fieldFeedList");
  const thread = $("feedThread");
  const follow = showLatest || thread.scrollHeight - thread.scrollTop - thread.clientHeight <= feedBottomMargin;
  const top = thread.getBoundingClientRect().top;
  const anchor = !follow && thread.clientHeight ? [...list.children].find(row => row.getBoundingClientRect().bottom > top) : null;
  const anchorY = anchor?.getBoundingClientRect().top;
  list.classList.toggle("empty-copy", !visibleEvents.length);
  if (!visibleEvents.length) {
    list.textContent = all.length ? "No events match this filter." : "No verified intel received yet.";
    return;
  }
  const rows = new Map([...list.children].map(row => [row.dataset.feedId, row]));
  if (!rows.size) list.replaceChildren();
  let previous = null;
  for (const event of visibleEvents) {
    const row = rows.get(event.id) || document.createElement("article");
    rows.delete(event.id);
    row.dataset.feedId = event.id;
    const conversation = ["chat.message", "ptt.broadcast", "private.message", "private.ptt"].includes(event.type);
    row.className = `feed-event${conversation ? " conversation" : ""}${event.network.sender_hash === localIdentityHash ? " outgoing" : ""}${event.type.startsWith("private.") ? " private" : ""}`;
    const markup = `<details class="feed-proof" data-event-id="${escapeHtml(event.id)}">
        ${feedSummary(event)}
        <div class="feed-proof-body">${event.network.queued ? "Queued for Reticulum" : `Verified · ${shortHash(event.network.sender_hash)}`}${ownMessageRemoveButton(event)}</div>
      </details>
      <div class="feed-event-body">${eventDescription(event)}</div>
      ${event.network.queued ? '<small class="queued-state">Queued</small>' : ""}
    `;
    if (feedRowMarkup.get(row) !== markup) {
      const open = row.querySelector("details")?.open;
      row.innerHTML = markup;
      if (open) row.querySelector("details").open = true;
      feedRowMarkup.set(row, markup);
    }
    const next = previous ? previous.nextElementSibling : list.firstElementChild;
    if (row !== next) list.insertBefore(row, next);
    previous = row;
  }
  for (const row of rows.values()) row.remove();
  if (follow) thread.scrollTop = thread.scrollHeight;
  else if (anchor?.isConnected) thread.scrollTop += anchor.getBoundingClientRect().top - anchorY;
}

function renderFieldOperators(events) {
  const operators = new Map();
  for (const event of events) {
    const sender = event.network?.sender_hash;
    if (!sender) continue;
    if (!operators.has(sender)) {
      operators.set(sender, {callsign: event.callsign, icon: event.icon || "dot", color: event.color || "moss", last_seen: event.network.received_at, count: 0});
    }
    operators.get(sender).count += 1;
  }
  fieldOperators = operators;
  const values = [...operators.entries()];
  $("opsRosterCount").textContent = `${values.length} operator${values.length === 1 ? "" : "s"}`;
  if (!values.length) {
    $("opsOperatorList").className = "operator-list empty-copy";
    $("opsOperatorList").textContent = "No verified operators yet.";
    return;
  }
  $("opsOperatorList").className = "operator-list";
  const expanded = openRosterRows($("opsOperatorList"));
  $("opsOperatorList").innerHTML = values.map(([sender, operator]) => operatorRow(operator, sender, expanded,
    sender === localIdentityHash
      ? '<span class="operator-self">You</span>'
      : `<button type="button" class="secondary compact operator-message ${activePrivatePeer?.hash === sender ? "selected" : ""}" data-private-peer="${escapeHtml(sender)}" aria-label="Message ${escapeHtml(operator.callsign)}">Message</button>`
  )).join("");
}

function privateConversation(peerHash) {
  return privateMessages.filter((message) => {
    const sender = message.network?.sender_hash;
    const recipient = message.recipient_hash;
    return (sender === localIdentityHash && recipient === peerHash)
      || (sender === peerHash && recipient === localIdentityHash);
  });
}

function renderPrivateChatMessages() {
  if (!activePrivatePeer) return;
  const messages = privateConversation(activePrivatePeer.hash);
  const list = $("privateChatMessages");
  if (!messages.length) {
    list.className = "private-chat-messages empty-copy";
    list.textContent = "No private messages yet. This conversation stays out of the team Intel feed.";
    return;
  }
  list.className = "private-chat-messages";
  list.innerHTML = messages.map((message) => {
    const own = message.network?.sender_hash === localIdentityHash;
    return `<article class="private-chat-message ${own ? "own" : ""}">
      <header><span>${own ? "YOU" : escapeHtml(message.callsign)}</span><time>${timeLabel(message.network?.received_at || message.created_at)}</time></header>
      ${message.type === "private.ptt" ? voicePlayerMarkup(message) : `<p>${escapeHtml(message.message)}</p>`}
      <small>✓ PRIVATE · IDENTIFIED RNS LINK</small>
    </article>`;
  }).join("");
  list.scrollTop = list.scrollHeight;
}

async function refreshPrivateChat() {
  if (!activePrivatePeer || privateChatLoading || role !== "field") return;
  privateChatLoading = true;
  $("privateChatStatus").textContent = "SYNCING PRIVATE RETICULUM MAILBOX…";
  try {
    const response = await fetch("/api/private/messages", {cache: "no-store"});
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || "Private chat sync failed");
    privateMessages = Array.isArray(data.messages) ? data.messages : [];
    primeRecentVoiceTranscripts(privateMessages);
    renderPrivateChatMessages();
    renderFieldFeed(combinedFieldFeedEvents());
    $("privateChatStatus").textContent = `PRIVATE RNS · ${Math.round(data.network?.response_ms || 0)} MS · STORED BY COMMAND`;
  } catch (error) {
    $("privateChatStatus").textContent = error.message;
  } finally {
    privateChatLoading = false;
  }
}

function openPrivateChat(peerHash) {
  const operator = fieldOperators.get(peerHash);
  if (!operator || peerHash === localIdentityHash) return;
  activePrivatePeer = {hash: peerHash, ...operator};
  $("privateChatCallsign").innerHTML = `<b class="operator-glyph" style="color:${operatorColor(operator.color)}">${operatorGlyph(operator.icon)}</b> ${escapeHtml(operator.callsign)}`;
  $("privateChatIdentity").textContent = peerHash;
  $("privateChatMessage").placeholder = `Message ${operator.callsign}`;
  $("privatePttButton").dataset.privateRecipient = peerHash;
  $("privatePttButton").dataset.idleLabel = `HOLD FOR ${operator.callsign.toUpperCase()}`;
  $("privatePttButton").dataset.idleHint = "PRIVATE MAILBOX · RECORDED · MAX 8 SEC";
  setPttState("idle");
  $("privateChatPanel").classList.remove("hidden");
  renderFieldOperators(fieldEvents);
  $("privateChatMessages").className = "private-chat-messages empty-copy";
  $("privateChatMessages").textContent = "Retrieving private mailbox over Reticulum…";
  void refreshPrivateChat();
  if (matchMedia("(max-width: 700px)").matches) {
    setTimeout(() => $("privateChatPanel").scrollIntoView({block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"}), 0);
  }
}

function closePrivateChat() {
  activePrivatePeer = null;
  $("privateChatPanel").classList.add("hidden");
  $("privateChatMessage").value = "";
  renderFieldOperators(fieldEvents);
}

async function refreshFeed() {
  if (role !== "field" || feedLoading) return;
  if (!commsOnly && !commandDisplay() && !fieldMap && !fieldMapReady) void renderFieldMap(fieldEvents);
  feedLoading = true;
  const statusDestination = operatorStatusDestination;
  try {
    const response = await fetch("/api/feed", {cache: "no-store"});
    const data = await response.json();
    if (statusDestination !== operatorStatusDestination) return;
    if (commsOnly && (response.status === 409 || data.team?.joined === false)) {
      teamOperational = false;
      void refresh();
      return;
    }
    if (!response.ok) throw new Error(data.detail || "Feed sync failed");
    if (!commsOnly) {
      if (data.team) renderTeam(data.team);
      setOperatorStatusSnapshot(data.operator_status);
      renderMissionSync(data.mission_sync);
    }
    fieldFeedOnline = data.network?.online !== false;
    fieldQueuedEvents = Number(data.network?.queued || 0);
    connectivityProbe = {at: Date.now(), online: fieldFeedOnline, ms: data.network?.response_ms};
    renderConnectivity();
    fieldEvents = withDisplayWaypointLabels(data.events || []);
    privateMessages = Array.isArray(data.private_events) ? data.private_events : [];
    saveFieldEventCache(fieldTeamDestination, fieldEvents);
    const incomingEvents = combinedFieldFeedEvents();
    if (!commsOnly) primeRecentVoiceTranscripts(incomingEvents);
    queueIncomingAlerts(incomingEvents, data.team?.joined_at);
    renderFieldFeed(incomingEvents);
    if (commsOnly) return;
    renderLatestMessages(fieldEvents);
    renderFieldOperators(fieldEvents);
    if (activePrivatePeer) renderPrivateChatMessages();
    if (commandDisplay()) renderJoinedCommand(fieldEvents);
    else renderFieldMap(fieldEvents);
    $("fieldFeedSync").textContent = fieldFeedOnline
      ? `RNS · ${Math.round(data.network?.response_ms || 0)} MS${fieldQueuedEvents ? ` · ${fieldQueuedEvents} QUEUED` : ""}`
      : fieldQueuedEvents
        ? `LOCAL READY · ${fieldQueuedEvents} QUEUED`
        : "LOCAL READY · TEAM OFFLINE";
    $("fieldFeedSync").classList.toggle("synced", fieldFeedOnline);
  } catch (error) {
    fieldFeedOnline = false;
    setOperatorStatusSnapshot(null);
    connectivityProbe = {at: Date.now(), online: false};
    renderConnectivity();
    $("fieldFeedSync").textContent = fieldMapOnline ? "MAP ONLINE · RNS OFFLINE" : "RNS OFFLINE";
    $("fieldFeedSync").classList.remove("synced");
  } finally {
    feedLoading = false;
  }
}

function renderMissionSync(sync) {
  const label = $("missionSyncStatus");
  label.textContent = sync?.state === "synced"
    ? `Mission synced · ${sync.total} items · ${new Date(sync.last_synced_at * 1000).toLocaleTimeString()}`
    : sync?.state === "syncing" ? `Receiving mission · ${sync.received} / ${sync.total} items`
    : sync?.state === "retrying" ? "Mission sync interrupted · will retry"
    : sync?.state === "legacy" ? "Update the team host for full mission sync"
    : "Waiting for mission sync";
  label.title = sync?.reason || "";
}

$("syncMission").addEventListener("click", async () => {
  const button = $("syncMission");
  button.disabled = true;
  $("missionSyncStatus").textContent = "Requesting current mission…";
  try {
    const result = await postJson("/api/mission/sync", {});
    renderMissionSync(result.mission_sync);
    await refreshFeed();
  } catch (error) {
    $("missionSyncStatus").textContent = error.message;
  } finally { button.disabled = false; }
});

function renderNearby(teams) {
  const list = $("nearbyTeams");
  if (!teams.length) {
    list.className = "nearby-list empty-copy";
    list.textContent = "No named team announce heard in the last 3 minutes.";
    return;
  }
  list.className = "nearby-list";
  list.innerHTML = teams.map((team) => {
    const hops = team.hops < 128 ? `${team.hops} hop${team.hops === 1 ? "" : "s"}` : "path heard";
    const modules = team.modules?.length ? ` · ${team.modules.map((item) => item.toUpperCase()).join(" + ")}` : "";
    return `<div class="nearby-team"><div><strong>${escapeHtml(team.name)}</strong><span>${hops} · ${escapeHtml(team.via)}${modules}</span></div><button class="secondary compact nearby-join" data-code="${escapeHtml(team.join_code)}" ${team.joined ? "disabled" : ""}>${team.joined ? "JOINED" : "JOIN"}</button></div>`;
  }).join("");
}

async function refresh({pullFeed = true} = {}) {
  if (commandWorkspace && (commandOverview || commandAllTeams)) return;
  if (commsOnly && role === "field" && teamOperational) { await refreshFeed(); return; }
  try {
    const response = await fetch("/api/state", {cache: "no-store"});
    const state = await response.json();
    if (!response.ok) {
      if (commandWorkspace && state.team_unavailable) location.replace(teamPageUrl("none", location.href));
      throw new Error(state.detail || "Unable to load team");
    }
    role = state.role;
    $("missionSyncPanel").classList.toggle("hidden", role !== "field" || !state.team.joined || state.team.hosted);
    localIdentityHash = state.network.identity || "";
    $("fieldIdentity").textContent = localIdentityHash || "—";
    const mapMessageDestination = (role === "gateway" ? state.network.destination : state.team.destination) || "";
    if (mapMessageDestination !== readMapMessageDestination) loadReadMapMessages(mapMessageDestination);
    sharedNavigation.setContext(`${localIdentityHash}:${state.team.destination || ""}`);
    $("roleLabel").textContent = commandDisplay() ? "COMMAND" : "FIELD";
    ["commandSetup", "commandView", "fieldSetup", "fieldView"].forEach((id) => $(id).classList.add("hidden"));
    setNetwork(state);
    $("userSettingsToggle").classList.toggle("hidden", role !== "field" && !commandDisplay());
    $("incomingAlertsToggle").classList.remove("hidden");
    updateIncomingAlertsUi();
    if (role === "field" || commandDisplay()) renderUser(state.user);
    else renderCommandUser(state.user);
    if (commandDisplay()) renderCommandUser(state.user);
    renderTeam(state.team);
    if (role === "field" && !commandDisplay()) {
      syncLocalMapPosition(Boolean(state.team.joined));
      syncAutomaticLocationSharing(Boolean(state.team.joined));
    }
    if (role === "gateway") {
      setOperatorStatusSnapshot(state.operator_status);
      commandEvents = withDisplayWaypointLabels(state.events || []);
      const mailbox = state.team.created ? await fetch("/api/private/messages", {cache: "no-store"})
        .then(response => response.ok ? response.json() : null)
        .catch(() => null) : null;
      const comms = combinedCommsEvents(commandEvents, mailbox?.messages);
      primeRecentVoiceTranscripts(comms);
      $("destinationHash").textContent = state.network.destination;
      renderTimeline(comms); renderOperators(state.operators || [], commandEvents);
      renderMapMessages(commandEvents, "commandLatestMessages");
      queueIncomingAlerts(commandEvents);
      if (state.team.created) renderMap(commandEvents);
    } else if (commandDisplay()) {
      if (fieldTeamDestination !== (state.team.destination || "")) privateMessages = [];
      fieldTeamDestination = state.team.destination || "";
      fieldQueuedEvents = Number(state.network.queued_events || 0);
      fieldEvents = withDisplayWaypointLabels(state.events || []);
      $("destinationHash").textContent = state.team.destination || "";
      if (state.team.joined) queueIncomingAlerts(fieldEvents, state.team.joined_at);
      renderJoinedCommand(fieldEvents);
    } else {
      $("setupFieldIdentity").textContent = state.network.identity;
      renderNearby(state.nearby_teams || []);
      if (state.network.last_delivery) showDelivery(state.network.last_delivery);
      fieldQueuedEvents = Number(state.network.queued_events ?? fieldQueuedEvents ?? 0);
      const destination = state.team.destination || "";
      if (destination !== fieldTeamDestination) {
        mapFeaturePopups.get(fieldMap)?.remove();
        if (activePrivatePeer) closePrivateChat();
        privateMessages = [];
        fieldTeamDestination = destination;
        lastFieldMapSignature = "";
        fieldMapMarkerIds = new Set();
        fieldMapHasRendered = false;
        fieldFeedOnline = false;
        fieldEvents = readFieldEventCache(destination);
        renderLatestMessages(fieldEvents);
        renderFieldFeed(fieldEvents);
        renderFieldOperators(fieldEvents);
        if (state.team.joined) void renderFieldMap(fieldEvents);
      } else if (state.team.joined && !fieldMap && !fieldMapReady) {
        void renderFieldMap(fieldEvents);
      }
    }
    if (!commsOnly && (state.team.created || state.team.joined) && currentTeamModules.includes("tasks")) refreshTasks();
    if (!commsOnly && (state.team.created || state.team.joined)) void sharedNavigation.refresh();
    if (pullFeed && role === "field" && state.team.joined) refreshFeed();
    if (role === "field" && state.team.joined && activePrivatePeer) refreshPrivateChat();
    return true;
  } catch (error) {
    setNetwork(null);
    return false;
  }
}

async function postJson(path, payload) {
  const response = await fetch(path, {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify(payload)});
  const data = await response.json();
  if (!response.ok) throw new Error(data.detail || "Request failed");
  return data;
}

async function putJson(path, payload) {
  const response = await fetch(path, {method: "PUT", headers: {"content-type": "application/json"}, body: JSON.stringify(payload)});
  const data = await response.json();
  if (!response.ok) throw new Error(data.detail || "Request failed");
  return data;
}

async function loadNetworkSettings() {
  const status = $("networkSettingsStatus");
  try {
    const response = await fetch("/api/network/settings");
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || "Network settings unavailable");
    const custom = data.custom_node;
    $("customNodeHost").value = custom?.host || "";
    $("customNodePort").value = custom?.port || 4242;
    $("networkRoutingMode").textContent = custom ? "CUSTOM + AUTO" : "AUTO";
    $("networkRoutingSummary").textContent = custom
      ? `Internet TCP node: ${custom.host}:${custom.port}. Auto community connections remain available as fallback.`
      : `Auto uses ${data.community_bootstraps.length} built-in community Internet TCP nodes and can connect to up to ${data.autoconnect_count} discovered TCP nodes over 4G/5G or Internet Wi-Fi.`;
    status.textContent = custom
      ? "Custom Internet node saved. Fully restart Reticom to apply connection changes."
      : "Leave blank for Auto. To use your own Internet node, enter its hostname or IP address and TCP port. Fully restart Reticom after saving changes.";
  } catch (error) {
    status.textContent = error.message;
  }
}

function activeOfflineMap() {
  return commandDisplay() ? operationalMap : fieldMap;
}

function visibleOfflineBounds() {
  const map = activeOfflineMap();
  if (!map) return null;
  const bounds = map.getBounds();
  const result = {
    west: Math.max(-180, Number(bounds.getWest())),
    south: Math.max(-85.05112878, Number(bounds.getSouth())),
    east: Math.min(180, Number(bounds.getEast())),
    north: Math.min(85.05112878, Number(bounds.getNorth())),
  };
  return result.west < result.east && result.south < result.north ? result : null;
}

function updateOfflineMapEstimate() {
  const estimate = $("offlineMapEstimate");
  const button = $("downloadOfflineMap");
  if (!estimate || !button) return;
  const bounds = visibleOfflineBounds();
  if (!bounds) {
    estimate.classList.remove("error");
    estimate.textContent = "Open the map to select an area.";
    button.disabled = true;
    return;
  }
  const tiles = tileCountForBounds(bounds, OFFLINE_VECTOR_MAX_ZOOM, offlineMapMaxTiles);
  if (!tiles || tiles > offlineMapMaxTiles) {
    estimate.classList.add("error");
    estimate.textContent = `Area too large · zoom in before downloading`;
    button.disabled = true;
    return;
  }
  estimate.classList.remove("error");
  estimate.innerHTML = `<span>CURRENT VIEW · ${tiles} TILE${tiles === 1 ? "" : "S"}</span><strong>EST. ${formatMapBytes(tiles * 220 * 1024)}</strong>`;
  button.disabled = false;
}

function offlineMapStatus(pack) {
  if (pack.status === "ready") return `READY · ${formatMapBytes(pack.bytes)} · Z${pack.max_zoom}`;
  if (pack.status === "error") return `STOPPED · ${pack.downloaded_tiles}/${pack.tile_count} TILES`;
  if (pack.status === "queued") return `QUEUED · ${pack.tile_count} TILES`;
  return `${packProgress(pack)}% · ${pack.downloaded_tiles}/${pack.tile_count} TILES`;
}

function renderOfflineMaps(data) {
  offlineMapMaxTiles = Number(data.max_tiles) || 2500;
  const packs = Array.isArray(data.packs) ? data.packs : [];
  $("offlineMapStorage").textContent = formatMapBytes(data.bytes);
  const list = $("offlineMapList");
  if (!packs.length) {
    list.className = "offline-map-list empty-copy";
    list.textContent = "No offline areas saved.";
  } else {
    list.className = "offline-map-list";
    list.innerHTML = packs.map((pack) => {
      const progress = packProgress(pack) / 100;
      const failed = pack.status === "error";
      const detail = failed && pack.error ? ` title="${escapeHtml(pack.error)}"` : "";
      const busy = pack.status === "downloading" || pack.status === "queued";
      const id = escapeHtml(pack.id);
      const upgrade = !busy && (failed || pack.max_zoom < OFFLINE_VECTOR_MAX_ZOOM)
        ? `<button type="button" data-upgrade-offline-map="${id}">${failed ? "Retry download" : "Add missing detail"}</button>` : "";
      return `<div class="offline-map-pack${failed ? " failed" : ""}"${detail}>
        <div><strong>${escapeHtml(pack.name)}</strong><span>${offlineMapStatus(pack)}</span></div>
        <div>${upgrade}<button type="button" data-delete-offline-map="${id}" data-confirm="false" ${busy ? "disabled" : ""}>DELETE</button></div>
        ${busy ? `<div class="offline-map-progress"><i style="--progress:${progress}"></i></div>` : ""}</div>`;
    }).join("");
  }
  const downloading = packs.some((pack) => pack.status === "downloading" || pack.status === "queued");
  clearTimeout(offlineMapPollTimer);
  offlineMapPollTimer = downloading ? setTimeout(refreshOfflineMaps, 900) : null;
  updateOfflineMapEstimate();
}

async function refreshOfflineMaps() {
  offlineRoutingSettings.refresh();
  try {
    const response = await fetch("/api/offline-maps", {cache: "no-store"});
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || "Offline map storage could not be read");
    renderOfflineMaps(data);
  } catch (error) {
    $("offlineMapEstimate").classList.add("error");
    $("offlineMapEstimate").textContent = error.message;
  }
}

async function joinWithCode(joinCode, button) {
  stopQrScan();
  button.disabled = true;
  try {
    const data = await postJson("/api/team/join", {join_code: joinCode, callsign: $("joinCallsign").value});
    $("joinCodeInput").value = data.team.join_code;
    $("joinCallsign").value = data.event.callsign;
    renderUser({...currentUser, callsign: data.event.callsign});
    renderTeam(data.team);
    showDelivery(data.delivery);
    toast(data.delivery?.status === "queued"
      ? "Team saved locally · waiting for Reticulum sync"
      : "Team joined · Reticulum proof received");
    await refresh();
  } catch (error) {
    toast(error.message, true);
  } finally {
    button.disabled = false;
  }
}

function stopQrScan() {
  if (qrScanTimer) clearTimeout(qrScanTimer);
  qrScanTimer = null;
  if (qrStream) qrStream.getTracks().forEach((track) => track.stop());
  qrStream = null;
  $("qrVideo").srcObject = null;
  $("qrScanner").classList.add("hidden");
  $("scanQr").textContent = "SCAN QR";
}

async function startQrScan() {
  if (window.RetiumAndroid?.scanQr) {
    $("scanQr").textContent = "SCANNING…";
    $("qrScanStatus").textContent = "Opening Android QR scanner…";
    window.RetiumAndroid.scanQr();
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    toast("Camera access is unavailable", true);
    return;
  }
  try {
    let detector = null;
    if (typeof BarcodeDetector !== "undefined") {
      const supported = await BarcodeDetector.getSupportedFormats();
      if (supported.includes("qr_code")) detector = new BarcodeDetector({formats: ["qr_code"]});
    }
    qrStream = await navigator.mediaDevices.getUserMedia({video: {facingMode: {ideal: "environment"}}, audio: false});
    const video = $("qrVideo");
    video.srcObject = qrStream;
    await video.play();
    $("qrScanner").classList.remove("hidden");
    $("scanQr").textContent = "SCANNING…";

    const scan = async () => {
      if (!qrStream) return;
      try {
        let joinCode = null;
        if (detector) {
          const codes = await detector.detect(video);
          joinCode = codes.find((code) => code.rawValue?.trim().toUpperCase().startsWith("RTM1-"))?.rawValue.trim() || null;
        } else if (video.videoWidth > 0) {
          const canvas = document.createElement("canvas");
          const scale = Math.min(1, 960 / video.videoWidth);
          canvas.width = Math.round(video.videoWidth * scale);
          canvas.height = Math.round(video.videoHeight * scale);
          canvas.getContext("2d", {alpha: false}).drawImage(video, 0, 0, canvas.width, canvas.height);
          const frame = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.78));
          if (frame) {
            const response = await fetch("/api/team/qr/decode", {method: "POST", headers: {"content-type": "image/jpeg"}, body: frame});
            if (response.ok) joinCode = (await response.json()).join_code;
          }
        }
        if (joinCode) {
          $("joinCodeInput").value = joinCode;
          $("qrScanStatus").textContent = "Code found. Verifying over Reticulum…";
          await joinWithCode(joinCode, $("scanQr"));
          return;
        }
      } catch (error) {
        $("qrScanStatus").textContent = `Camera active · ${error.message}`;
      }
      qrScanTimer = setTimeout(scan, 300);
    };
    scan();
  } catch (error) {
    stopQrScan();
    toast(error.name === "NotAllowedError" ? "Camera permission was denied" : error.message, true);
  }
}

window.retiumAndroidQrResult = async (value) => {
  const joinCode = String(value || "").trim();
  if (!joinCode.toUpperCase().startsWith("RTM1-")) {
    $("scanQr").textContent = "SCAN QR";
    return toast("That is not a Reticom team QR code", true);
  }
  $("joinCodeInput").value = joinCode;
  $("qrScanStatus").textContent = "Code found. Verifying over Reticulum…";
  await joinWithCode(joinCode, $("scanQr"));
};

window.retiumAndroidQrError = (message) => {
  $("scanQr").textContent = "SCAN QR";
  if (message) toast(String(message), true);
};

let toastTimer;
function toast(message, error = false) {
  const element = $("toast");
  clearTimeout(toastTimer);
  element.textContent = message;
  element.className = `toast show${error ? " error" : ""}`;
  toastTimer = setTimeout(() => { element.className = "toast"; }, 2800);
}

function showDelivery(delivery) {
  const target = commandDisplay() ? $("commandDeliveryState") : $("deliveryState");
  const queued = delivery.status === "queued";
  const published = delivery.status === "published";
  const success = delivery.delivered || published;
  target.className = `delivery-state${commandDisplay() ? " command-delivery" : ""} ${queued ? "queued" : success ? "success" : "error"}`;
  target.textContent = queued
    ? `SAVED LOCALLY · ${delivery.queued || 1} QUEUED FOR RETICULUM`
    : published
    ? `PUBLISHED · SIGNED · ${delivery.packet_bytes} BYTES · ${shortHash(delivery.event_id)}`
    : delivery.delivered
      ? `PROVEN · ${delivery.rtt_ms} ms · ${delivery.packet_bytes} bytes · ${shortHash(delivery.event_id)}`
      : "DELIVERY FAILED";
}

function applyQueuedFieldEvent(data) {
  if (role !== "field" || data?.delivery?.status !== "queued" || !data.event) return;
  const receivedAt = Math.floor(Date.now() / 1000);
  const event = {
    ...data.event,
    network: {
      verified: false,
      queued: true,
      sender_hash: localIdentityHash,
      received_at: receivedAt,
      interface: "Local device · Reticulum outbox",
    },
  };
  fieldQueuedEvents = Number(data.delivery.queued || fieldQueuedEvents || 1);
  fieldEvents = withDisplayWaypointLabels([
    event,
    ...fieldEvents.filter((existing) => existing.id !== event.id),
  ]);
  saveFieldEventCache(fieldTeamDestination, fieldEvents);
  renderFieldFeed(combinedFieldFeedEvents());
  if (commsOnly) return;
  renderLatestMessages(fieldEvents);
  renderFieldOperators(fieldEvents);
  if (commandDisplay()) renderJoinedCommand(fieldEvents);
  else void renderFieldMap(fieldEvents, {preserveView: true});
}

async function send(payload, button) {
  button.disabled = true;
  try {
    const response = await fetch("/api/send", {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify(payload)});
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || "Send failed");
    applyQueuedFieldEvent(data);
    showDelivery(data.delivery);
    toast(data.delivery.status === "queued"
      ? "Saved locally · queued for Reticulum"
      : data.delivery.status === "published"
        ? "Published to the Reticulum team feed"
        : "Reticulum delivery proven");
    return data;
  } catch (error) {
    toast(error.message, true);
    const target = commandDisplay() ? $("commandDeliveryState") : $("deliveryState");
    target.className = `delivery-state${commandDisplay() ? " command-delivery" : ""} error`;
    target.textContent = error.message;
  }
  finally { button.disabled = false; }
}

function updateFeedComposer() {
  const hasText = Boolean($("message").value.trim());
  $("feedPttButton").hidden = hasText;
  $("sendMessage").hidden = !hasText;
}
$("message").addEventListener("input", updateFeedComposer);
$("sendMessage").addEventListener("click", async (event) => {
  const input = $("message"), draft = input.value;
  if (!draft.trim()) return;
  const destination = commsOnly ? fieldTeamDestination : null;
  const session = commsSession;
  const result = await send({type: "chat.message", message: draft.trim()}, event.currentTarget);
  if (result) {
    if (destination) void sendCommsPosition(destination, session);
    if (input.value === draft) input.value = "";
    updateFeedComposer();
    $("feedThread").scrollTop = $("feedThread").scrollHeight;
    if (result.delivery?.status !== "queued") void refreshFeed();
  }
});
$("sendCommandMessage").addEventListener("click", async (event) => {
  const message = $("commandMessage").value.trim();
  if (!message) return toast("Enter a message", true);
  const result = await send({type: "chat.message", message}, event.currentTarget);
  if (result) $("commandMessage").value = "";
});

function enableDesktopEnterToSend(textareaId, buttonId) {
  $(textareaId).addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing || event.repeat) return;
    if (!matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    event.preventDefault();
    $(buttonId).click();
  });
}

enableDesktopEnterToSend("commandMessage", "sendCommandMessage");
enableDesktopEnterToSend("message", "sendMessage");

function cachedLocationPosition() {
  if (nativeLocation) {
    try { return nativePosition(JSON.parse(nativeLocation.getLastKnownLocation())); }
    catch { return null; }
  }
  const local = localMapPosition;
  if (Number.isFinite(local?.lat) && Number.isFinite(local?.lon) && Date.now() / 1000 - Number(local.created_at) <= 300) {
    return {coords: {latitude: local.lat, longitude: local.lon, accuracy: local.accuracy, altitude: null},
      timestamp: local.created_at * 1000};
  }
  // Android's last known fix lets Locate recenter immediately even when the
  // WebView's high-accuracy request has not produced its next callback yet.
  try {
    const native = JSON.parse(window.RetiumAndroid?.getLastKnownLocation?.() || "null");
    if (!Number.isFinite(native?.latitude) || !Number.isFinite(native?.longitude)) return null;
    return {coords: {latitude: native.latitude, longitude: native.longitude, accuracy: native.accuracy, altitude: native.altitude}};
  } catch { return null; }
}

function recenterCurrentLocation(position) {
  if (recenterOnFix(fieldMap, position)) return true;
  // The control is visible only on the Field map. If a user presses it while
  // MapLibre is still starting, keep the requested fix and pan as soon as the
  // map is ready instead of silently losing the action.
  if (!commandDisplay()) void ensureFieldMap().then(map => recenterOnFix(map, position)).catch(() => {});
  return false;
}

function recenterKnownLocation() {
  const position = cachedLocationPosition();
  if (!position) return false;
  localMapPositionHasCentered = true;
  updateLocalMapPosition(position);
  return recenterCurrentLocation(position);
}

function freshLocationPosition() {
  if (!nativeLocation) {
    if (!navigator.geolocation) return Promise.reject(new Error("Location is unavailable on this device."));
    return new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, {enableHighAccuracy: true, maximumAge: 10_000, timeout: 12_000});
    });
  }
  if (nativeLocateRequest) return nativeLocateRequest.promise;
  const id = ++nativeLocateId;
  const timer = setTimeout(() => window.retiumAndroidFreshLocation(id, null), 14_000);
  let complete;
  const promise = new Promise((resolve, reject) => {
    complete = position => {
      clearTimeout(timer);
      if (position) resolve(position);
      else reject(new Error("No fresh location fix available."));
    };
  });
  nativeLocateRequest = {id, complete, promise};
  nativeLocation.requestFreshLocation(id);
  return promise;
}

function locateInThreeD() {
  if (nativeLocation && !nativeLocation.hasLocationPermission()) {
    return Promise.reject(new Error("Location permission is needed to center the map."));
  }
  const cached = cachedLocationPosition();
  return cached && Date.now() - cached.timestamp <= 10_000 ? Promise.resolve(cached) : freshLocationPosition();
}

function transmitPosition(button) {
  if (nativeLocation ? !nativeLocation.hasLocationPermission() : !navigator.geolocation) return toast("Location permission is needed to share your position", true);
  const original = button.textContent;
  // Center first from a recent device fix. A fresher high-accuracy reading is
  // still requested and transmitted afterwards, without holding up the map.
  recenterKnownLocation();
  button.disabled = true;
  button.setAttribute("aria-label", "Refreshing current location");
  const onFix = async position => {
    if (commsOnly) {
      button.disabled = false;
      button.textContent = original;
      button.setAttribute("aria-label", "Share current position");
      return;
    }
    // Explicit locate pans even when delivery is queued/offline. Suppress initial
    // auto-framing so a first manual fix cannot replace the user's chosen zoom.
    localMapPositionHasCentered = true;
    updateLocalMapPosition(position);
    recenterCurrentLocation(position);
    const lat = Number(position.coords.latitude.toFixed(6));
    const lon = Number(position.coords.longitude.toFixed(6));
    const accuracy = Number(position.coords.accuracy.toFixed(1));
    button.disabled = false; button.textContent = original; button.setAttribute("aria-label", "Share current position");
    await send({type: "position.updated", lat, lon, accuracy}, button);
  };
  const onError = error => {
    button.disabled = false;
    button.textContent = original;
    button.setAttribute("aria-label", "Share current position");
    toast(error.message, true);
  };
  void freshLocationPosition().then(onFix, onError);
}
$("mapSharePosition").addEventListener("click", (event) => transmitPosition(event.currentTarget));

function updateMovementSharingUi() {
  const button = $("mapMovementToggle");
  const active = movementWatchId !== null || nativeMovementTracking;
  button.classList.toggle("tracking", active);
  button.setAttribute("aria-pressed", String(active));
  button.setAttribute("aria-label", active ? "Stop sharing movement trail" : "Start sharing movement trail");
  button.title = active ? "Automatic location updates are active" : "Resume automatic location updates";
  button.querySelector("span").textContent = active ? "AUTO" : "LOC";
  publishOperatorStatus();
}

function stopMovementSharing({announce = true, persist = true} = {}) {
  if (movementWatchId !== null) navigator.geolocation?.clearWatch(movementWatchId);
  const wasActive = movementWatchId !== null || nativeMovementTracking;
  movementWatchId = null;
  nativeMovementTracking = false;
  movementLastSent = null;
  movementPendingRelocation = null;
  movementSendPending = false;
  if (persist) saveAutomaticLocationPreference(false);
  updateMovementSharingUi();
  if (wasActive && announce) toast("Automatic location updates paused");
}

async function sendMovementFix(position) {
  if (commsOnly) return;
  updateLocalMapPosition(position);
  if (movementWatchId === null || movementSendPending) return;
  const point = [Number(position.coords.longitude.toFixed(6)), Number(position.coords.latitude.toFixed(6))];
  const accuracy = Number(position.coords.accuracy.toFixed(1));
  if (!Number.isFinite(accuracy) || accuracy <= 0 || accuracy > MAX_AUTOMATIC_ACCURACY_METERS) return;
  const now = Date.now();
  if (movementLastSent) {
    const elapsed = now - movementLastSent.sentAt;
    const moved = distanceMeters(movementLastSent.point, point);
    const movementThreshold = Math.max(10, Math.min(50, (movementLastSent.accuracy + accuracy) / 2));
    if (elapsed < 15000 || (moved < movementThreshold && elapsed < 60000)) return;
    const plausibleDistance = Math.max(75, 2 * (movementLastSent.accuracy + accuracy), 35 * elapsed / 1000);
    if (moved > plausibleDistance) {
      if (!movementPendingRelocation) {
        movementPendingRelocation = {point, accuracy, seenAt: now};
        return;
      }
      const confirmationElapsed = Math.max(1, (now - movementPendingRelocation.seenAt) / 1000);
      const confirmationDistance = Math.max(75, 2 * (movementPendingRelocation.accuracy + accuracy), 250 * confirmationElapsed);
      if (distanceMeters(movementPendingRelocation.point, point) > confirmationDistance) {
        movementPendingRelocation = {point, accuracy, seenAt: now};
        return;
      }
    }
  }
  movementPendingRelocation = null;
  movementSendPending = true;
  try {
    const data = await postJson("/api/send", {
      type: "position.updated",
      lat: point[1],
      lon: point[0],
      accuracy,
    });
    applyQueuedFieldEvent(data);
    movementLastSent = {point, accuracy, sentAt: now};
    showDelivery(data.delivery);
    await refreshFeed();
  } catch (error) {
    toast(`Movement fix not sent · ${error.message}`, true);
  } finally {
    movementSendPending = false;
  }
}

function startMovementSharing({announce = true, persist = true} = {}) {
  if (persist) saveAutomaticLocationPreference(true);
  if (window.RetiumAndroid?.setAutomaticLocationEnabled) {
    nativeMovementTracking = !nativeLocation || nativeLocation.hasPreciseLocation();
    window.RetiumAndroid.setAutomaticLocationEnabled(true);
    updateMovementSharingUi();
    if (announce) toast(nativeMovementTracking ? "Automatic location updates active" : "Enable Precise location in Android settings for automatic team updates", !nativeMovementTracking);
    return;
  }
  if (!navigator.geolocation) return toast("Geolocation unavailable", true);
  movementLastSent = null;
  movementPendingRelocation = null;
  movementWatchId = navigator.geolocation.watchPosition(
    (position) => sendMovementFix(position),
    (error) => {
      saveAutomaticLocationPreference(false);
      stopMovementSharing({announce: false, persist: false});
      toast(error.message, true);
    },
    {enableHighAccuracy: true, maximumAge: 5000, timeout: 20000},
  );
  updateMovementSharingUi();
  if (announce) toast("Automatic location updates active");
}

function syncAutomaticLocationSharing(joined) {
  if (!joined || commsOnly) {
    stopMovementSharing({announce: false, persist: false});
    return;
  }
  automaticLocationEnabled = readAutomaticLocationPreference();
  if (nativeLocation && !nativeLocation.hasPreciseLocation()) {
    nativeMovementTracking = false;
    updateMovementSharingUi();
    return;
  }
  if (automaticLocationEnabled && movementWatchId === null && !nativeMovementTracking) {
    startMovementSharing({announce: false, persist: false});
  } else {
    updateMovementSharingUi();
  }
}

$("mapMovementToggle").addEventListener("click", () => {
  if (movementWatchId === null && !nativeMovementTracking) startMovementSharing();
  else stopMovementSharing();
});
$("stopWaypointNavigation").addEventListener("click", () => stopWaypointNavigation());
$("shareWaypointNavigation").addEventListener("click", async () => {
  const navigation = waypointNavigation;
  if (!navigation || navigation.sharePending) return;
  if (!navigation.sharing) { await publishNavigation(navigation); return; }
  try { await stopNavigationSharing(); } catch (error) { toast(error.message, true); }
});
window.addEventListener("pagehide", () => {
  endHardwarePtt();
  if (localMapWatchId !== null) navigator.geolocation?.clearWatch(localMapWatchId);
  localMapWatchId = null;
  stopMovementSharing({announce: false, persist: false});
  // A suspended WebView is not an operator explicitly ending the shared plan.
  stopWaypointNavigation(false, {unshare: false});
  nativeLocation?.setLocationDemand(nativeLocationJoined, "idle");
});
document.addEventListener("visibilitychange", syncNativeLocationDemand);

function updateCommsMode() {
  const button = $("commsOnlyToggle");
  const active = Boolean(nativeComms && role === "field" && teamOperational && commsOnly);
  button.classList.toggle("hidden", !nativeComms || commandDisplay() || role !== "field" || (!teamOperational && !commsOnly));
  button.setAttribute("aria-pressed", String(commsOnly));
  button.title = commsOnly ? "Back to full Field" : "Enter comms-only mode";
  button.disabled = Boolean(pttStarting || pttRecorder || pttFinishing);
  document.body.classList.toggle("field-comms-only", active);
  if (active && pageBeforeComms === null) {
    for (const id of ["intelPacksToggle", "userSettingsToggle", "adminSettingsToggle"]) {
      if ($(id).getAttribute("aria-expanded") === "true") $(id).click();
    }
    pageBeforeComms = document.querySelector('[data-field-page][aria-current="page"]')?.dataset.fieldPage || "map";
    if (pageBeforeComms !== "feed") setFieldPage("feed");
  } else if (!active && pageBeforeComms !== null) {
    if (pageBeforeComms !== "feed") setFieldPage(pageBeforeComms);
    pageBeforeComms = null;
  }
  publishOperatorStatus();
}

$("commsOnlyToggle").addEventListener("click", () => {
  if (!nativeComms || pttStarting || pttRecorder || pttFinishing) return;
  cancelPointMove(fieldMap);
  closeThreeD();
  commsOnly = !commsOnly;
  commsSession++;
  nativeComms.setCommsOnly(commsOnly);
  if (commsOnly) {
    pointingSample = null;
    waypointNavigation?.routeAbortController?.abort();
    stopMovementSharing({announce: false, persist: false});
  }
  syncCompassMode();
  intelPacks.setPaused(commsOnly);
  mapFiles.setPaused(commsOnly);
  updateCommsMode();
  if (commsOnly) startingFieldMap?.remove();
  if (fieldMap) {
    intelPacks.setMapPaused(fieldMap, commsOnly);
    if (commsOnly) {
      fieldMap.stop();
      fieldMap.setStyle(null);
      lastFieldMapSignature = "";
    } else {
      fieldMap.resize();
      fieldMapReady = replaceMapStyle(fieldMap, map => {
        if (!commsOnly && !map.getSource("field-events")) addFieldMapLayers(map);
      }).then(() => fieldMap);
      void renderFieldMap(fieldEvents, {preserveView: true});
    }
  }
  syncNativeLocationDemand();
  void refresh();
});

function cachedCommsFix() {
  try { return JSON.parse(nativeComms.getCommsLocation()); }
  catch { return null; }
}

async function sendCommsPosition(destination, session) {
  const current = () => commsOnly && session === commsSession && destination && destination === fieldTeamDestination && teamOperational;
  if (!current()) return;
  const event = await locateForTransmission(cachedCommsFix(), navigator.geolocation, nativeLocation?.hasLocationPermission() !== false);
  if (!current()) return;
  if (!event) return toast("Message sent without location · no recent fix available");
  try { await postJson("/api/send", event); }
  catch (error) { toast(`Location update failed: ${error.message}`, true); }
}

function setPttState(state) {
  document.querySelectorAll(".ptt-button").forEach((button) => {
    const hint = button.querySelector("small");
    if (!button.dataset.idleHint) button.dataset.idleHint = hint.textContent;
    button.classList.toggle("transmitting", state === "recording" || state === "live");
    button.classList.toggle("live-streaming", state === "live" || state === "cutting");
    button.classList.toggle("canceling", state === "canceling" || state === "cutting");
    button.disabled = state === "sending";
    const idleLabel = button.dataset.idleLabel || "HOLD TO BROADCAST";
    button.querySelector("b").textContent = state === "live" ? "LIVE · RELEASE TO END" : state === "cutting" ? "RELEASE TO CUT" : state === "recording" ? "RELEASE TO SEND" : state === "canceling" ? "RELEASE TO DISCARD" : state === "sending" ? "SENDING OVER RNS…" : idleLabel;
    hint.textContent = state === "live" ? "ENCRYPTED RNS CHANNEL · SWIPE TO CUT" : state === "cutting" ? "ALREADY SENT AUDIO CANNOT BE UNDONE" : state === "recording" ? "SWIPE LEFT OR UP TO CANCEL" : state === "canceling" ? "RECORDING WILL NOT BE SENT" : state === "sending" ? "AUTHENTICATED RETICULUM LINK" : button.dataset.idleHint;
  });
  const voice = $("feedPttButton");
  const feedback = state === "idle" ? "" : `${voice.querySelector("b").textContent} · ${voice.querySelector("small").textContent}`;
  if ($("feedVoiceState").textContent !== feedback) $("feedVoiceState").textContent = feedback;
  $("commsOnlyToggle").disabled = Boolean(pttStarting || pttRecorder || pttFinishing);
}

function publicPttButton() {
  if (commsOnly && role === "field") return teamOperational && !$("feedPttButton").disabled ? $("feedPttButton") : null;
  return [...document.querySelectorAll(".ptt-button:not([data-private-recipient])")]
    .find((button) => !button.disabled) || null;
}

function beginHardwarePtt() {
  if (hardwarePttActive || pttRecorder || pttStarting || pttFinishing) return;
  const button = publicPttButton();
  if (!button) return;
  hardwarePttActive = true;
  startPtt(button, null);
}

function endHardwarePtt() {
  if (!hardwarePttActive) return;
  hardwarePttActive = false;
  // Hardware input has no pointer-cancel gesture: releasing the key always
  // sends the clip currently being recorded.
  stopPtt(true);
}

// Android's native shell calls these for headset/PTT media keys and physical
// function keys. They intentionally use the same public PTT path as touch.
window.retiumHardwarePttDown = beginHardwarePtt;
window.retiumHardwarePttUp = endHardwarePtt;

function releasePttStream() {
  pttCapture?.close();
  pttCapture = null;
}

const voiceFocusToggle = $("voiceFocusToggle");
const voiceFocusStatus = $("voiceFocusStatus");
const voiceFocusDescription = voiceFocusStatus.textContent;
try { voiceFocusToggle.checked = localStorage.getItem("retium.voiceFocus") !== "off"; } catch {}
voiceFocusToggle.addEventListener("change", () => {
  voiceFocusStatus.textContent = voiceFocusDescription;
  try {
    localStorage.setItem("retium.voiceFocus", voiceFocusToggle.checked ? "on" : "off");
  } catch {}
});

function microphoneErrorMessage(error) {
  if (error?.name === "NotAllowedError" || error?.name === "SecurityError") return "Microphone permission was denied";
  if (error?.name === "NotReadableError" || error?.name === "AbortError") return "Could not open microphone · check the active audio device and try again";
  if (error?.name === "NotFoundError") return "No microphone was found";
  return error?.message || "Could not start the microphone";
}

async function startPtt(button, pointerId) {
  if (pttRecorder || pttStarting || pttFinishing || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
    if (!navigator.mediaDevices?.getUserMedia) toast("Microphone recording is unavailable", true);
    return;
  }
  pttStarting = true;
  $("commsOnlyToggle").disabled = true;
  pttHoldActive = true;
  pttShouldSend = true;
  pttButton = button;
  pttPrivateRecipient = button.dataset.privateRecipient || null;
  try {
    if (pointerId != null) button.setPointerCapture(pointerId);
    releasePttStream();
    if (voiceFocusStatus.textContent !== voiceFocusDescription) voiceFocusStatus.textContent = voiceFocusDescription;
    pttCapture = await openPttCapture(voiceFocusToggle.checked, () => {
      voiceFocusStatus.textContent = "Voice Focus unavailable. Using standard microphone processing.";
    });
    if (!pttHoldActive) {
      releasePttStream();
      toast("Microphone ready · hold again to broadcast");
      return;
    }
    const preferred = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4"].find((type) => MediaRecorder.isTypeSupported(type));
    const stream = pttCapture.stream;
    pttRecorder = preferred ? new MediaRecorder(stream, {mimeType: preferred, audioBitsPerSecond: 16000}) : new MediaRecorder(stream);
    pttChunks = [];
    pttMode = !pttPrivateRecipient && liveVoiceReady
      && liveVoiceSocket?.readyState === WebSocket.OPEN
      && ["audio/webm;codecs=opus", "audio/ogg;codecs=opus"].includes(pttRecorder.mimeType.toLowerCase().replaceAll(" ", ""))
      ? "live"
      : "recorded";
    pttLiveStreamId = pttMode === "live" ? crypto.randomUUID() : null;
    pttLiveFailed = false;
    pttLiveSendChain = Promise.resolve();
    if (pttMode === "live") {
      try {
        liveVoiceSocket.send(JSON.stringify({action: "start", stream_id: pttLiveStreamId, mime_type: pttRecorder.mimeType}));
      } catch {
        pttLiveFailed = true;
      }
    }
    pttRecorder.addEventListener("dataavailable", (event) => {
      if (!event.data.size) return;
      pttChunks.push(event.data);
      if (pttMode !== "live" || pttLiveFailed) return;
      pttLiveSendChain = pttLiveSendChain.then(async () => {
        if (liveVoiceSocket?.readyState !== WebSocket.OPEN || liveVoiceSocket.bufferedAmount > 256_000) {
          pttLiveFailed = true;
          return;
        }
        liveVoiceSocket.send(await event.data.arrayBuffer());
      }).catch(() => { pttLiveFailed = true; });
    });
    pttRecorder.addEventListener("stop", finishPtt);
    pttStartedAt = performance.now();
    pttRecorder.start(250);
    setPttState(pttMode === "live" ? "live" : "recording");
    pttStopTimer = setTimeout(() => stopPtt(true), 8000);
  } catch (error) {
    pttHoldActive = false;
    pttRecorder = null;
    releasePttStream();
    setPttState("idle");
    toast(microphoneErrorMessage(error), true);
  } finally {
    pttStarting = false;
    $("commsOnlyToggle").disabled = Boolean(pttRecorder || pttFinishing);
  }
}

function stopPtt(sendClip) {
  pttHoldActive = false;
  if (pttStopTimer) clearTimeout(pttStopTimer);
  pttStopTimer = null;
  if (!pttRecorder) return;
  pttShouldSend = sendClip;
  if (pttRecorder.state !== "inactive") pttRecorder.stop();
}

async function finishPtt() {
  pttFinishing = true;
  try { await deliverPtt(); }
  finally {
    pttFinishing = false;
    setPttState("idle");
    pttButton = null;
  }
}

async function deliverPtt() {
  const recorder = pttRecorder;
  const mode = pttMode;
  const liveStreamId = pttLiveStreamId;
  const privateRecipient = pttPrivateRecipient;
  const durationMs = Math.max(100, Math.min(10000, Math.round(performance.now() - pttStartedAt)));
  const shouldSend = pttShouldSend;
  const mimeType = (recorder?.mimeType || "audio/webm").split(";", 1)[0];
  const blob = new Blob(pttChunks, {type: mimeType});
  const locationDestination = commsOnly && shouldSend && !privateRecipient && blob.size ? fieldTeamDestination : null;
  const session = commsSession;
  releasePttStream();
  pttRecorder = null;
  pttChunks = [];
  pttShouldSend = true;
  await pttLiveSendChain;
  let liveSucceeded = mode === "live" && !pttLiveFailed && liveVoiceSocket?.readyState === WebSocket.OPEN;
  if (mode === "live" && liveVoiceSocket?.readyState === WebSocket.OPEN && liveStreamId) {
    try {
      liveVoiceSocket.send(JSON.stringify({action: liveSucceeded && shouldSend ? "end" : "cancel", stream_id: liveStreamId}));
      if (liveSucceeded && locationDestination) {
        const expiry = setTimeout(() => commsLivePositions.delete(liveStreamId), 20_000);
        commsLivePositions.set(liveStreamId, {destination: locationDestination, session, expiry});
      }
    } catch {
      liveSucceeded = false;
    }
  }
  pttMode = "recorded";
  pttLiveStreamId = null;
  pttLiveFailed = false;
  pttLiveSendChain = Promise.resolve();
  pttPrivateRecipient = null;
  if (liveSucceeded) {
    toast(shouldSend ? "Live Reticulum broadcast ended" : "Live transmission cut · sent audio cannot be undone");
    return;
  }
  if (!shouldSend || blob.size === 0) {
    if (!shouldSend) toast(mode === "live" ? "Live transmission cut" : "Voice recording discarded");
    return;
  }
  setPttState("sending");
  try {
    const endpoint = privateRecipient
      ? `/api/private/ptt?duration_ms=${durationMs}&recipient_hash=${encodeURIComponent(privateRecipient)}`
      : `/api/ptt?duration_ms=${durationMs}`;
    const response = await fetch(endpoint, {method: "POST", headers: {"content-type": mimeType}, body: blob});
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || (privateRecipient ? "Private voice failed" : "Voice broadcast failed"));
    if (!privateRecipient) {
      applyQueuedFieldEvent(data);
      showDelivery(data.delivery);
      if (locationDestination) void sendCommsPosition(locationDestination, session);
    }
    toast(privateRecipient
      ? "Private voice accepted by Command mailbox"
      : data.delivery.status === "queued"
        ? "Voice saved locally · queued for Reticulum"
        : data.delivery.status === "published"
          ? "Voice published to the Reticulum team feed"
          : "Voice broadcast proven over Reticulum");
    if (!commsOnly && data.delivery.status !== "queued") requestVoiceTranscript(data.event?.clip_id, false);
    if (privateRecipient) await refreshPrivateChat();
    else if (commsOnly) void refreshFeed();
    else await refreshFeed();
  } catch (error) {
    toast(error.message, true);
  }
}

document.querySelectorAll(".ptt-button").forEach((button) => {
  button.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    pttGesture = {pointerId: event.pointerId, startX: event.clientX, startY: event.clientY};
    pttCancelArmed = false;
    startPtt(button, event.pointerId);
  });
  button.addEventListener("pointermove", (event) => {
    if (!pttGesture || event.pointerId !== pttGesture.pointerId || pttCancelArmed) return;
    if (event.clientX - pttGesture.startX <= -64 || event.clientY - pttGesture.startY <= -64) {
      pttCancelArmed = true;
      if (pttHoldActive) setPttState(pttMode === "live" ? "cutting" : "canceling");
    }
  });
  button.addEventListener("pointerup", (event) => {
    event.preventDefault();
    const shouldSend = !pttCancelArmed;
    pttGesture = null;
    pttCancelArmed = false;
    stopPtt(shouldSend);
  });
  button.addEventListener("pointercancel", () => {
    pttGesture = null;
    pttCancelArmed = false;
    stopPtt(false);
  });
  button.addEventListener("contextmenu", (event) => event.preventDefault());
});

$("feedPttButton").addEventListener("keydown", event => {
  if (event.key !== " " && event.key !== "Enter") return;
  event.preventDefault();
  if (!event.repeat) beginHardwarePtt();
});
$("feedPttButton").addEventListener("keyup", event => {
  if (event.key !== " " && event.key !== "Enter") return;
  event.preventDefault();
  endHardwarePtt();
});

async function removeOwnMessage(button) {
  if (button.dataset.confirm !== "true") {
    button.dataset.confirm = "true";
    button.textContent = "CONFIRM";
    setTimeout(() => {
      if (button.isConnected) {
        button.dataset.confirm = "false";
        button.textContent = "REMOVE";
      }
    }, 8000);
    return;
  }
  button.disabled = true;
  try {
    const response = await fetch(`/api/messages/${encodeURIComponent(button.dataset.messageId)}`, {method: "DELETE"});
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || "Message removal failed");
    if (role === "gateway") {
      toast("Command message removed · signed update published");
      await refresh();
    } else {
      fieldEvents = fieldEvents.filter((event) => event.id !== button.dataset.messageId);
      renderLatestMessages(fieldEvents);
      renderFieldFeed(fieldEvents);
      renderFieldOperators(fieldEvents);
      toast("Message removed · signed over Reticulum");
      await refreshFeed();
    }
  } catch (error) {
    toast(error.message, true);
    button.disabled = false;
  }
}

function clearVoiceUiCaches() {
  if (activeVoicePlayer) {
    activeVoicePlayer.sequence += 1;
    activeVoicePlayer.audio.pause();
    activeVoicePlayer.audio.removeAttribute("src");
    activeVoicePlayer = null;
  }
  for (const assetRequest of voiceAssetCache.values()) {
    Promise.resolve(assetRequest).then((asset) => URL.revokeObjectURL(asset.url)).catch(() => {});
  }
  voiceAssetCache.clear();
  voiceTranscriptCache.clear();
  voiceTranscriptRequests.clear();
}

[$("timeline"), $("commandLatestMessages"), $("latestMessages"), $("fieldFeedList")].forEach((list) => {
  list.addEventListener("click", (event) => {
    if (["latestMessages", "commandLatestMessages"].includes(list.id) && performance.now() < suppressMapMessageClickUntil) {
      event.preventDefault();
      return;
    }
    const readButton = event.target.closest(".map-message-read");
    if (readButton) {
      event.preventDefault();
      event.stopPropagation();
      const card = readButton.closest(".latest-message[data-map-message-id]");
      finishMapMessageCard(card, card?.dataset.mapMessageId, 1);
      return;
    }
    const voicePlayer = event.target.closest(".voice-player");
    if (voicePlayer) {
      toggleVoicePlayer(voicePlayer);
      return;
    }
    const button = event.target.closest(".message-delete");
    if (button) removeOwnMessage(button);
  });
});

["latestMessages", "commandLatestMessages"].forEach(id => {
  $(id).addEventListener("pointerdown", beginMapMessageSwipe);
  $(id).addEventListener("pointermove", moveMapMessageSwipe);
  $(id).addEventListener("pointerup", (event) => endMapMessageSwipe(event));
  $(id).addEventListener("pointercancel", (event) => endMapMessageSwipe(event, true));
});

$("incomingAlertsToggle").addEventListener("click", () => {
  if (incomingAlertsEnabled && incomingAudioReady) muteIncomingAlerts();
  else armIncomingAlerts();
});

[$("commandMapStyleToggle"), $("fieldMapStyleToggle")].forEach((button) => {
  button.addEventListener("click", toggleMapStyle);
});
$("mapGridSettingsToggle").addEventListener("click", toggleMapGrid);
[$("commandGridReference"), $("fieldGridReference")].forEach((button) => {
  button.addEventListener("click", () => copyGridReference(button));
});
updateMapStyleUi();
updateMapGridUi();
window.RetiumAndroid?.setIncomingAlertsEnabled?.(incomingAlertsEnabled);
updateIncomingAlertsUi();
void armIncomingAlerts({automatic: true});
document.addEventListener("pointerup", automaticallyArmIncomingAlerts, true);
document.addEventListener("keydown", automaticallyArmIncomingAlerts, true);

function setFieldPage(page) {
  if (page !== "map") cancelPointMove(fieldMap);
  if (page !== "map") mapSearch.close();
  if (page !== "map" && operatorFocusByMap.has(fieldMap)) mapFeaturePopups.get(fieldMap)?.remove();
  closeMapRadial(fieldMapEditor);
  if (page !== "map" && fieldMapEditor?.drawMode) stopMapDrawing(fieldMapEditor);
  $("fieldMapPage").classList.toggle("hidden", page !== "map");
  $("fieldFeedPage").classList.toggle("hidden", page !== "feed");
  $("fieldOpsPage").classList.toggle("hidden", page !== "ops");
  if (page === "feed") $("feedThread").scrollTop = $("feedThread").scrollHeight;
  document.querySelectorAll("[data-field-page]").forEach((item) => {
    if (item.dataset.fieldPage === page) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
  });
  if (page === "map" && fieldMap) setTimeout(() => fieldMap.resize(), 0);
  if (nativeLocation) syncLocalMapPosition(nativeLocationJoined);
}

const fieldBack = createFieldBack(document, setFieldPage, () => {
  const editor = fieldMapEditor;
  if (!editor || $("fieldMapPage").classList.contains("hidden")) return false;
  const menus = [editor.menu, editor.contextMenu, editor.palette, editor.textComposer, editor.reportComposer, editor.locationInfo];
  if (menus.some(element => element?.getClientRects().length)) {
    closeMapRadial(editor);
    return true;
  }
  if (!editor.drawMode) return false;
  stopMapDrawing(editor);
  return true;
});
if (window.RetiumAndroid) window.reticomAndroidBack = fieldBack.goBack;
document.querySelectorAll("[data-field-page]").forEach((button) => {
  button.addEventListener("click", () => fieldBack.visit(button.dataset.fieldPage));
});

$("fieldTasksModule").addEventListener("toggle", event => {
  if (commsOnly && event.currentTarget.open) void refreshTasks();
});
$("fieldFeedFilter").addEventListener("change", () => renderFieldFeed(combinedFieldFeedEvents(), true));
$("opsOperatorList").addEventListener("click", (event) => {
  const button = event.target.closest("[data-private-peer]");
  if (button) openPrivateChat(button.dataset.privatePeer);
});

$("closePrivateChat").addEventListener("click", closePrivateChat);

$("privateChatComposer").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!activePrivatePeer) return;
  const message = $("privateChatMessage").value.trim();
  if (!message) return;
  const button = event.currentTarget.querySelector("button[type=submit]");
  button.disabled = true;
  $("privateChatStatus").textContent = "SENDING OVER PRIVATE RETICULUM LINK…";
  try {
    const data = await postJson("/api/private/messages", {
      recipient_hash: activePrivatePeer.hash,
      message,
    });
    $("privateChatMessage").value = "";
    $("privateChatStatus").textContent = `COMMAND MAILBOX ACCEPTED · ${Math.round(data.delivery?.rtt_ms || 0)} MS`;
    await refreshPrivateChat();
  } catch (error) {
    $("privateChatStatus").textContent = error.message;
    toast(error.message, true);
  } finally {
    button.disabled = false;
    $("privateChatMessage").focus();
  }
});

$("privateChatMessage").addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey && matchMedia("(pointer: fine)").matches) {
    event.preventDefault();
    $("privateChatComposer").requestSubmit();
  }
});

$("leaveTeam").addEventListener("click", async () => {
  if (commandWorkspace) {
    $("userSettingsPanel").classList.add("hidden");
    $("commandTeamsPanel").classList.remove("hidden");
    $("commandTeamsToggle").setAttribute("aria-expanded", "true");
    await loadCommandTeams();
    const selected = new URL(location.href).searchParams.get("team") || "default";
    document.querySelector(`[data-team-remove="${CSS.escape(selected)}"]`)?.click();
    return;
  }
  if (!leaveArmed) {
    leaveArmed = true;
    $("leaveTeam").textContent = "PRESS AGAIN TO LEAVE";
    setTimeout(() => { leaveArmed = false; $("leaveTeam").textContent = "LEAVE TEAM"; }, 4000);
    return;
  }
  try {
    stopMovementSharing({announce: false, persist: false});
    if (sharedNavigation.own() || waypointNavigation?.sharePending) {
      await sharedNavigation.write("DELETE");
      if (waypointNavigation) waypointNavigation.sharing = false;
    }
    stopWaypointNavigation(false);
    const data = await postJson("/api/team/leave", {});
    leaveArmed = false;
    $("leaveTeam").textContent = "LEAVE TEAM";
    $("userSettingsPanel").classList.add("hidden");
    renderTeam(data.team);
    toast("Left team · identity kept on this device");
    await refresh();
  } catch (error) {
    toast(error.message, true);
  }
});

$("createTeam").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const modules = $("createTasksModule").checked ? ["tasks"] : [];
    if (commandWorkspace) {
      const result = await postJson("/api/command/teams", {name: $("teamNameInput").value, modules});
      location.assign(teamPageUrl(result.id, location.href));
      return;
    }
    const team = await postJson("/api/team/create", {name: $("teamNameInput").value, modules});
    renderTeam(team);
    toast("Team created · announce sent");
    await refresh();
  } catch (error) {
    toast(error.message, true);
  } finally {
    button.disabled = false;
  }
});

$("fieldCreateTeam").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  const name = $("fieldTeamNameInput").value.trim();
  if (!name) return toast("Enter a team name", true);
  button.disabled = true;
  try {
    const modules = $("fieldCreateTasksModule").checked ? ["tasks"] : [];
    const team = await postJson("/api/team/create", {
      name,
      modules,
      callsign: $("joinCallsign").value,
    });
    $("joinCallsign").value = team.event.callsign;
    renderUser({...currentUser, callsign: team.event.callsign});
    renderTeam(team);
    if (team.delivery) showDelivery(team.delivery);
    toast("Team created · this device is now the Reticulum host");
    await refresh();
  } catch (error) {
    toast(error.message, true);
  } finally {
    button.disabled = false;
  }
});

$("toggleTasksModule")?.addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const modules = currentTeamModules.includes("tasks") ? [] : ["tasks"];
    const team = await postJson("/api/team/modules", {modules});
    renderTeam(team);
    toast(modules.length ? "Tasks module enabled · announce sent" : "Tasks module disabled");
    if (modules.length) await refreshTasks();
  } catch (error) {
    toast(error.message, true);
  } finally {
    button.disabled = false;
  }
});

$("toggleEveryoneAdmin")?.addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const team = await postJson("/api/team/permissions", {everyone_admin: !currentEveryoneAdmin});
    renderTeam(team);
    toast(currentEveryoneAdmin ? "Everyone is admin · signed announce sent" : "Team admin mode disabled");
    await refresh();
  } catch (error) {
    toast(error.message, true);
  } finally {
    button.disabled = false;
  }
});

$("fieldToggleTasksModule").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  $("adminSettingsStatus").textContent = "Applying module change over Reticulum…";
  try {
    const modules = currentTeamModules.includes("tasks") ? [] : ["tasks"];
    const team = await postJson("/api/team/modules", {modules});
    renderTeam(team);
    $("adminSettingsStatus").textContent = modules.length
      ? "Tasks module enabled and announced to the team."
      : "Tasks module disabled and announced to the team.";
    toast(modules.length ? "Tasks module enabled" : "Tasks module disabled");
    if (modules.length) await refreshTasks();
  } catch (error) {
    $("adminSettingsStatus").textContent = error.message;
    toast(error.message, true);
  } finally {
    button.disabled = false;
  }
});

$("fieldToggleEveryoneAdmin").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  $("adminSettingsStatus").textContent = "Applying team permission…";
  try {
    const team = await postJson("/api/team/permissions", {everyone_admin: !currentEveryoneAdmin});
    renderTeam(team);
    $("adminSettingsStatus").textContent = currentEveryoneAdmin
      ? "Every verified team member now has admin controls."
      : "Everyone-admin mode disabled.";
    toast(currentEveryoneAdmin ? "Everyone is admin" : "Everyone-admin mode disabled");
  } catch (error) {
    $("adminSettingsStatus").textContent = error.message;
    toast(error.message, true);
  } finally {
    button.disabled = false;
  }
});

$("fieldClearMessageHistory").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  if (button.dataset.confirm !== "true") {
    button.dataset.confirm = "true";
    button.textContent = "PRESS AGAIN TO CLEAR";
    setTimeout(() => {
      if (button.isConnected && button.dataset.confirm === "true") {
        button.dataset.confirm = "false";
        button.textContent = "CLEAR COMMS HISTORY";
      }
    }, 8000);
    return;
  }
  button.disabled = true;
  $("adminSettingsStatus").textContent = "Clearing communications on the team host…";
  try {
    const response = await fetch("/api/messages/history", {method: "DELETE"});
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || "Communication cleanup failed");
    clearVoiceUiCaches();
    button.dataset.confirm = "false";
    button.textContent = "CLEAR COMMS HISTORY";
    const count = Number(data.cleared?.events || 0);
    $("adminSettingsStatus").textContent = `${count} communication event${count === 1 ? "" : "s"} removed from the host.`;
    toast(`${count} communication event${count === 1 ? "" : "s"} cleared`);
    await refreshFeed();
  } catch (error) {
    $("adminSettingsStatus").textContent = error.message;
    toast(error.message, true);
  } finally {
    button.disabled = false;
  }
});

$("adminCopyJoinCode").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(currentTeamJoinCode);
    toast("Join code copied");
  } catch {
    toast("Copy unavailable · select the code manually", true);
  }
});

$("createTask").addEventListener("click", async (event) => {
  const title = $("taskTitle").value.trim();
  if (!title) return toast("Enter a task", true);
  const button = event.currentTarget;
  button.disabled = true;
  try {
    await postJson("/api/tasks", {title, assignee: $("taskAssignee").value});
    $("taskTitle").value = "";
    toast("Task added");
    await refreshTasks();
  } catch (error) {
    toast(error.message, true);
  } finally {
    button.disabled = false;
  }
});

$("commandTaskList").addEventListener("click", async (event) => {
  const button = event.target.closest(".task-delete");
  if (!button) return;
  if (button.dataset.confirm !== "true") {
    button.dataset.confirm = "true";
    button.textContent = "CONFIRM";
    setTimeout(() => {
      if (button.isConnected) {
        button.dataset.confirm = "false";
        button.textContent = "DELETE";
      }
    }, 8000);
    return;
  }
  button.disabled = true;
  try {
    const response = await fetch(`/api/tasks/${encodeURIComponent(button.dataset.taskId)}`, {method: "DELETE"});
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || "Task deletion failed");
    toast(data.deleted?.completed_at ? "Completed assignment deleted" : "Open assignment deleted");
    await refreshTasks();
  } catch (error) {
    toast(error.message, true);
    button.disabled = false;
  }
});

$("clearMessageHistory").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  if (button.dataset.confirm !== "true") {
    button.dataset.confirm = "true";
    button.textContent = "CONFIRM CLEAR";
    setTimeout(() => {
      if (button.isConnected) {
        button.dataset.confirm = "false";
        button.textContent = "CLEAR COMMS";
      }
    }, 8000);
    return;
  }
  button.disabled = true;
  try {
    const response = await fetch("/api/messages/history", {method: "DELETE"});
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || "Communication cleanup failed");
    clearVoiceUiCaches();
    button.dataset.confirm = "false";
    button.textContent = "CLEAR COMMS";
    const count = Number(data.cleared?.events || 0);
    toast(`${count} communication event${count === 1 ? "" : "s"} cleared`);
    await refresh();
  } catch (error) {
    toast(error.message, true);
  } finally {
    button.disabled = false;
  }
});

$("fieldTaskList").addEventListener("click", async (event) => {
  const button = event.target.closest(".task-complete");
  if (!button) return;
  button.disabled = true;
  try {
    const data = await postJson(`/api/tasks/${encodeURIComponent(button.dataset.taskId)}/complete`, {});
    showDelivery(data.delivery);
    toast("Completion proven over Reticulum");
    await refreshTasks();
  } catch (error) {
    toast(error.message, true);
    button.disabled = false;
  }
});

function uppercaseCallsignInput(event) {
  if (event.isComposing) return;
  const input = event.currentTarget;
  const value = input.value;
  const uppercase = value.toUpperCase();
  if (value === uppercase) return;
  const {selectionStart, selectionEnd, selectionDirection} = input;
  input.value = uppercase;
  input.setSelectionRange(value.slice(0, selectionStart).toUpperCase().length,
    value.slice(0, selectionEnd).toUpperCase().length, selectionDirection);
}

for (const id of ["settingsCallsign", "joinCallsign"]) {
  $(id).addEventListener("input", uppercaseCallsignInput);
  $(id).addEventListener("compositionend", uppercaseCallsignInput);
}

$("userSettingsToggle").addEventListener("click", () => {
  const panel = $("userSettingsPanel");
  const willOpen = panel.classList.contains("hidden");
  $("adminSettingsPanel").classList.add("hidden");
  $("adminSettingsToggle").setAttribute("aria-expanded", "false");
  panel.classList.toggle("hidden", !willOpen);
  $("userSettingsToggle").setAttribute("aria-expanded", String(willOpen));
  if (willOpen) {
    renderUserOptions();
    loadTtsVoiceSettings();
    refreshOfflineMaps();
    loadNetworkSettings();
  }
});

$("adminSettingsToggle").addEventListener("click", () => {
  const panel = $("adminSettingsPanel");
  const willOpen = panel.classList.contains("hidden");
  $("userSettingsPanel").classList.add("hidden");
  $("userSettingsToggle").setAttribute("aria-expanded", "false");
  panel.classList.toggle("hidden", !willOpen);
  $("adminSettingsToggle").setAttribute("aria-expanded", String(willOpen));
  if (willOpen) {
    $("adminSettingsStatus").textContent = currentTeamHosted
      ? "This device controls the hosted team directly."
      : "Admin changes use an identified Reticulum Link to the team host.";
  }
});

document.querySelectorAll("[data-open-admin-settings]").forEach(button => {
  button.addEventListener("click", () => $("adminSettingsToggle").click());
});

$("downloadOfflineMap").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  const bounds = visibleOfflineBounds();
  if (!bounds) return toast("Open the map and choose an area first", true);
  button.disabled = true;
  button.textContent = "STARTING DOWNLOAD…";
  try {
    const data = await postJson("/api/offline-maps", {bounds});
    toast(`Downloading ${data.pack.tile_count} map tiles · keep Reticom open`);
    await refreshOfflineMaps();
  } catch (error) {
    toast(error.message, true);
  } finally {
    button.innerHTML = "DOWNLOAD CURRENT VIEW <span>↓</span>";
    updateOfflineMapEstimate();
  }
});

$("offlineMapList").addEventListener("click", async (event) => {
  const upgrade = event.target.closest("[data-upgrade-offline-map]");
  if (upgrade) {
    upgrade.disabled = true;
    try {
      await postJson(`/api/offline-maps/${encodeURIComponent(upgrade.dataset.upgradeOfflineMap)}/detail`, {});
      await refreshOfflineMaps();
    } catch (error) {
      toast(error.message, true);
      upgrade.disabled = false;
    }
    return;
  }
  const button = event.target.closest("[data-delete-offline-map]");
  if (!button) return;
  if (button.dataset.confirm !== "true") {
    button.dataset.confirm = "true";
    button.textContent = "CONFIRM";
    setTimeout(() => {
      if (button.isConnected) {
        button.dataset.confirm = "false";
        button.textContent = "DELETE";
      }
    }, 8000);
    return;
  }
  button.disabled = true;
  try {
    const response = await fetch(`/api/offline-maps/${encodeURIComponent(button.dataset.deleteOfflineMap)}`, {method: "DELETE"});
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || "Offline map could not be deleted");
    toast(`${data.deleted.name} deleted from offline maps`);
    await refreshOfflineMaps();
  } catch (error) {
    toast(error.message, true);
    button.disabled = false;
  }
});

$("closeUserSettings").addEventListener("click", () => {
  $("userSettingsPanel").classList.add("hidden");
  $("userSettingsToggle").setAttribute("aria-expanded", "false");
});

$("closeAdminSettings").addEventListener("click", () => {
  $("adminSettingsPanel").classList.add("hidden");
  $("adminSettingsToggle").setAttribute("aria-expanded", "false");
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !$("userSettingsPanel").classList.contains("hidden")) {
    $("closeUserSettings").click();
  }
  if (event.key === "Escape" && !$("adminSettingsPanel").classList.contains("hidden")) {
    $("closeAdminSettings").click();
  }
});

document.querySelector(".icon-picker").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-icon]");
  if (!button) return;
  selectedUserIcon = button.dataset.icon;
  document.querySelectorAll(".icon-picker button").forEach((item) => {
    const selected = item === button;
    item.classList.toggle("selected", selected);
    item.setAttribute("aria-pressed", String(selected));
  });
});

document.querySelector(".color-picker").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-color]");
  if (!button) return;
  selectedUserColor = button.dataset.color;
  document.querySelectorAll(".color-picker button").forEach((item) => {
    const selected = item === button;
    item.classList.toggle("selected", selected);
    item.setAttribute("aria-pressed", String(selected));
  });
});

$("ttsVoiceSelect").addEventListener("change", (event) => {
  const select = event.currentTarget;
  try {
    if (!window.RetiumAndroid.setTtsVoice(select.value)) throw new Error("Voice unavailable");
    $("ttsVoiceStatus").textContent = "Selected voice saved on this phone.";
    toast("TTS voice changed");
  } catch (error) {
    $("ttsVoiceStatus").textContent = error.message;
    toast("TTS voice could not be changed", true);
  }
});

$("previewTtsVoice").addEventListener("click", (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    if (!window.RetiumAndroid.previewTtsVoice($("ttsVoiceSelect").value)) throw new Error("Preview unavailable");
    $("ttsVoiceStatus").textContent = "Playing the selected voice…";
  } catch {
    toast("TTS preview could not play", true);
  } finally {
    setTimeout(() => { button.disabled = false; }, 1200);
  }
});

$("saveUserSettings").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const data = await postJson("/api/user/settings", {callsign: $("settingsCallsign").value, icon: selectedUserIcon, color: selectedUserColor});
    renderUser(data.user);
    $("userSettingsPanel").classList.add("hidden");
    $("userSettingsToggle").setAttribute("aria-expanded", "false");
    if (data.delivery) showDelivery(data.delivery);
    toast(data.delivery?.status === "queued"
      ? "Profile saved locally · queued for Reticulum"
      : data.delivery
        ? "Profile updated · Reticulum proof received"
        : data.warning
          ? "Saved locally · team destination not reached"
          : "User settings saved");
    await refreshTasks();
  } catch (error) {
    toast(error.message, true);
  } finally {
    button.disabled = false;
  }
});

$("advancedNetworkSettings").addEventListener("toggle", (event) => {
  if (event.currentTarget.open) loadNetworkSettings();
});

$("saveNetworkSettings").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const data = await putJson("/api/network/settings", {
      host: $("customNodeHost").value.trim(),
      port: Number($("customNodePort").value || 4242),
    });
    const custom = data.custom_node;
    await loadNetworkSettings();
    toast(custom ? `Internet node saved · ${custom.host}:${custom.port}` : "Auto Internet connections restored · restart Reticom to apply");
  } catch (error) {
    $("networkSettingsStatus").textContent = error.message;
    toast(error.message, true);
  } finally {
    button.disabled = false;
  }
});

$("copyJoinCode").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText($("commandJoinCode").textContent);
    toast("Join code copied");
  } catch {
    toast("Copy unavailable · select the code manually", true);
  }
});

$("toggleQr").addEventListener("click", () => {
  const willShow = $("qrPanel").classList.contains("hidden");
  $("qrPanel").classList.toggle("hidden", !willShow);
  $("toggleQr").textContent = willShow ? "HIDE QR" : "SHOW QR";
});

$("joinTeam").addEventListener("click", (event) => joinWithCode($("joinCodeInput").value, event.currentTarget));
$("scanQr").addEventListener("click", () => qrStream ? stopQrScan() : startQrScan());
$("stopQr").addEventListener("click", stopQrScan);
document.addEventListener("visibilitychange", () => { if (document.hidden) stopQrScan(); });
window.addEventListener("online", () => {
  if (role !== "field" || fieldMap) return;
  fieldMapReady = null;
  void renderFieldMap(fieldEvents);
});

$("refreshNearby").addEventListener("click", async () => {
  try {
    const response = await fetch("/api/team/nearby", {cache: "no-store"});
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || "Scan failed");
    renderNearby(data.teams);
    toast(data.teams.length ? `${data.teams.length} team${data.teams.length === 1 ? "" : "s"} heard` : "No nearby team heard yet");
  } catch (error) {
    toast(error.message, true);
  }
});

$("nearbyTeams").addEventListener("click", (event) => {
  const button = event.target.closest(".nearby-join");
  if (button) joinWithCode(button.dataset.code, button);
});

function connectLiveStream() {
  if ((role !== "gateway" && !(role === "field" && commandWorkspace)) || commandOverview || commandAllTeams) return;
  const protocol = location.protocol === "https:" ? "wss" : "ws";
  const socket = new WebSocket(apiUrl(`${protocol}://${location.host}/api/live`));
  socket.addEventListener("message", (message) => {
    const payload = JSON.parse(message.data);
    if (payload.type === "event.received") refresh({pullFeed: false});
  });
  socket.addEventListener("close", () => setTimeout(connectLiveStream, 1500));
}

async function loadCommandTeams(startup = false) {
  const response = await fetch("/api/command/teams", {cache: "no-store"});
  if (!response.ok) return false; // Field has no Command workspace.
  commandWorkspace = true;
  const {teams, removed = []} = await response.json();
  const chooseDefault = startup && !new URL(location.href).searchParams.has("team");
  if (chooseDefault && (teams.length || await loadCommandNearby())) {
    location.replace(teamPageUrl("all", location.href));
    return true;
  }
  $("commandTeamsToggle").classList.remove("hidden");
  $("allTeamsLink").classList.remove("hidden");
  $("allTeamsLink").href = teamPageUrl("all", location.href);
  $("allTeamsPanelLink").href = teamPageUrl("all", location.href);
  if (commandAllTeams) $("allTeamsLink").setAttribute("aria-current", "page");
  $("closeTeamView").href = teamPageUrl("none", location.href);
  $("closeTeamView").classList.toggle("hidden", commandOverview || commandAllTeams);
  $("commandTeamsList").innerHTML = teams.length ? teams.map((team) => `
    <article class="command-team-row">
      <div><strong>${escapeHtml(team.name)}</strong><small>${team.mode === "member" ? (team.hosting ? "JOINED · SYNC ACTIVE" : "JOINED · PAUSED") : team.hosting ? "HOSTING HERE" : "HOST STOPPED"}${team.id === selectedCommandTeam ? " · CURRENT VIEW" : ""}</small></div>
      <div class="command-team-actions">
        ${team.hosting ? `<a class="team-open-link" href="${escapeHtml(teamPageUrl(team.id, location.href))}">OPEN TEAM →</a>` : ""}
        ${team.mode !== "member" ? `<button type="button" class="text-button" data-team-rename aria-expanded="false" aria-controls="rename-team-${escapeHtml(team.id)}">RENAME</button>` : ""}
        <button type="button" class="text-button" data-team-host="${escapeHtml(team.id)}" data-hosting="${!team.hosting}">${team.mode === "member" ? (team.hosting ? "PAUSE SYNC" : "RESUME SYNC") : team.hosting ? "STOP HOSTING" : "START HOSTING"}</button>
        <button type="button" class="text-button danger-action" data-team-remove="${escapeHtml(team.id)}" aria-expanded="false">REMOVE</button>
      </div>
      <form id="rename-team-${escapeHtml(team.id)}" class="command-team-rename hidden" data-rename-team="${escapeHtml(team.id)}">
        <label for="rename-name-${escapeHtml(team.id)}">Team name</label>
        <input id="rename-name-${escapeHtml(team.id)}" name="name" value="${escapeHtml(team.name)}" maxlength="40" required autocomplete="off">
        <div><button type="submit" class="secondary compact">SAVE</button><button type="button" class="text-button" data-cancel-rename>CANCEL</button></div>
        <small>Same team, join code and history.</small>
      </form>
      <div class="command-team-remove hidden"><p>Remove <b>${escapeHtml(team.name)}</b> from this Command workspace? ${team.mode === "member" ? "This device stops syncing it." : "Hosting here stops; members may lose sync unless another host is available."} Other devices keep their copies. Local history is kept under Removed teams.</p><button type="button" class="secondary compact danger-action" data-confirm-team-remove="${escapeHtml(team.id)}">REMOVE FROM COMMAND</button><button type="button" class="text-button" data-cancel-team-remove>CANCEL</button></div>
    </article>`).join("") : '<p class="empty-copy">No saved teams. Join or create a team below.</p>';
  $("removedCommandTeams").classList.toggle("hidden", !removed.length);
  $("removedCommandTeamsList").innerHTML = removed.map(team => `<article class="command-team-row"><strong>${escapeHtml(team.name)}</strong><button type="button" class="text-button" data-team-restore="${escapeHtml(team.id)}">RESTORE</button></article>`).join("");
  if (!chooseDefault) void loadCommandNearby();
  return false;
}

let workspaceMembershipLoading = false;
let workspaceMembershipLinks = "";
async function refreshWorkspaceMembership() {
  if (!commandWorkspace || workspaceMembershipLoading) return;
  workspaceMembershipLoading = true;
  try {
    const response = await fetch("/api/command/membership-requests", {cache: "no-store"});
    if (!response.ok) return;
    const {teams} = await response.json();
    const requests = teams.filter(team => team.id !== selectedCommandTeam).map(team => {
      const url = new URL(teamPageUrl(team.id, location.href));
      url.hash = "membership-requests";
      return {url: url.href, label: `${membershipRequestLabel(team.count)} · ${team.name}`};
    });
    const status = $("workspaceMembershipRequestStatus");
    const label = requests.map(request => request.label).join(". ");
    const links = requests.map(request =>
      `<a class="membership-review" href="${escapeHtml(request.url)}">${escapeHtml(request.label)}</a>`).join("");
    if (links !== workspaceMembershipLinks) {
      workspaceMembershipLinks = links;
      $("workspaceMembershipRequests").innerHTML = links;
    }
    if (status.textContent !== label) status.textContent = label;
  } catch {
    // Keep the last known requests during a connection interruption.
  } finally {
    workspaceMembershipLoading = false;
  }
}

async function loadCommandNearby() {
  if (!commandWorkspace) return;
  try {
    const response = await fetch("/api/command/nearby", {cache: "no-store"});
    if (!response.ok) throw new Error("Discovery unavailable. You can still use a join code.");
    const {teams = []} = await response.json();
    $("commandNearbyTeams").innerHTML = teams.length ? teams.map(team => {
      const state = team.in_workspace ? team.workspace_hosting ? "IN WORKSPACE · SYNC ACTIVE" : "IN WORKSPACE · PAUSED" : `${escapeHtml(team.via || "Reticulum announce")} · ${team.hops < 128 ? `${Number(team.hops)} hops` : "path heard"}`;
      const action = team.in_workspace
        ? team.workspace_hosting ? `<a class="team-open-link" href="${escapeHtml(teamPageUrl(team.workspace_team_id, location.href))}">OPEN TEAM →</a>` : '<button type="button" class="secondary compact" disabled>SAVED</button>'
        : `<button type="button" class="secondary compact" data-command-join="${escapeHtml(team.join_code)}">JOIN</button>`;
      return `<div class="nearby-team"><div><strong>${escapeHtml(team.name)}</strong><small>${state}</small></div>${action}</div>`;
    }).join("") : '<p class="empty-copy">No team announces heard recently. Paste its join code above.</p>';
    return teams.length > 0;
  } catch (error) { $("commandNearbyTeams").textContent = error.message; }
}

async function joinCommandTeam(code, button) {
  button.disabled = true;
  try {
    const result = await postJson("/api/command/join", {join_code: code});
    location.assign(teamPageUrl(result.id, location.href));
  } catch (error) { toast(error.message, true); button.disabled = false; }
}
$("commandTeamJoinForm").addEventListener("submit", event => { event.preventDefault(); void joinCommandTeam($("commandJoinCodeInput").value, $("joinCommandTeam")); });
$("refreshCommandNearby").addEventListener("click", loadCommandNearby);
$("commandNearbyTeams").addEventListener("click", event => { const button = event.target.closest("[data-command-join]"); if (button) void joinCommandTeam(button.dataset.commandJoin, button); });
$("removedCommandTeamsList").addEventListener("click", async event => {
  const button = event.target.closest("[data-team-restore]");
  if (!button) return;
  button.disabled = true;
  try { await postJson(`/api/command/teams/${encodeURIComponent(button.dataset.teamRestore)}/restore`, {}); await loadCommandTeams(); }
  catch (error) { toast(error.message, true); button.disabled = false; }
});

$("commandTeamsToggle").addEventListener("click", async () => {
  const panel = $("commandTeamsPanel");
  panel.classList.toggle("hidden");
  $("commandTeamsToggle").setAttribute("aria-expanded", String(!panel.classList.contains("hidden")));
  if (!panel.classList.contains("hidden")) {
    try { await loadCommandTeams(); } catch (error) { toast(error.message, true); }
  }
});
$("closeCommandTeams").addEventListener("click", () => {
  $("commandTeamsPanel").classList.add("hidden");
  $("commandTeamsToggle").setAttribute("aria-expanded", "false");
});
$("commandTeamCreateForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = $("createCommandWorkspaceTeam");
  button.disabled = true;
  try {
    const result = await postJson("/api/command/teams", {
      name: $("newCommandTeamName").value,
      modules: $("newCommandTeamTasks").checked ? ["tasks"] : [],
    });
    location.assign(teamPageUrl(result.id, location.href));
  } catch (error) { toast(error.message, true); }
  finally { button.disabled = false; }
});
$("commandTeamsList").addEventListener("click", async (event) => {
  const removal = event.target.closest("[data-team-remove], [data-cancel-team-remove], [data-confirm-team-remove]");
  if (removal) {
    const row = removal.closest(".command-team-row");
    const toggle = row.querySelector("[data-team-remove]");
    if (!removal.dataset.confirmTeamRemove) {
      const opening = removal === toggle && row.querySelector(".command-team-remove").classList.contains("hidden");
      row.querySelector(".command-team-remove").classList.toggle("hidden", !opening);
      toggle.setAttribute("aria-expanded", String(opening));
      (opening ? row.querySelector("[data-confirm-team-remove]") : toggle).focus();
      return;
    }
    removal.disabled = true;
    try {
      await postJson(`/api/command/teams/${encodeURIComponent(removal.dataset.confirmTeamRemove)}/remove`, {confirm: true});
      const selected = new URL(location.href).searchParams.get("team") || "default";
      if (selected === removal.dataset.confirmTeamRemove) location.assign(teamPageUrl("none", location.href));
      else await loadCommandTeams();
    } catch (error) { toast(error.message, true); removal.disabled = false; }
    return;
  }
  const rename = event.target.closest("[data-team-rename], [data-cancel-rename]");
  if (rename) {
    const row = rename.closest(".command-team-row");
    const form = row.querySelector(".command-team-rename");
    const toggle = row.querySelector("[data-team-rename]");
    const opening = rename === toggle && form.classList.contains("hidden");
    form.classList.toggle("hidden", !opening);
    toggle.setAttribute("aria-expanded", String(opening));
    form.reset();
    if (opening) { form.elements.name.focus(); form.elements.name.select(); }
    else toggle.focus();
    return;
  }
  const button = event.target.closest("[data-team-host]");
  if (!button) return;
  const hosting = button.dataset.hosting === "true";
  if (!hosting && button.dataset.confirm !== "true") {
    const label = button.textContent;
    button.dataset.confirm = "true";
    button.textContent = "STOP TEAM SYNC? CONFIRM";
    setTimeout(() => { button.dataset.confirm = "false"; button.textContent = label; }, 6000);
    return;
  }
  button.disabled = true;
  try {
    await postJson(`/api/command/teams/${encodeURIComponent(button.dataset.teamHost)}/hosting`, {hosting});
    const selected = new URL(location.href).searchParams.get("team") || "default";
    if (!hosting && selected === button.dataset.teamHost) {
      location.assign(teamPageUrl("none", location.href));
      return;
    }
    await loadCommandTeams();
    toast(hosting ? "Team connection started" : "Team stopped · history kept");
  } catch (error) { toast(error.message, true); button.disabled = false; }
});

$("commandTeamsList").addEventListener("submit", async (event) => {
  const form = event.target.closest("[data-rename-team]");
  if (!form) return;
  event.preventDefault();
  const teamId = form.dataset.renameTeam;
  const controls = form.closest(".command-team-row").querySelectorAll("input, button");
  controls.forEach(control => { control.disabled = true; });
  try {
    await postJson(`/api/command/teams/${encodeURIComponent(teamId)}/rename`, {name: form.elements.name.value});
    await loadCommandTeams();
    document.querySelector(`[data-rename-team="${CSS.escape(teamId)}"]`)?.closest(".command-team-row").querySelector("[data-team-rename]").focus();
    toast("Team renamed · join code unchanged");
    await refresh();
  } catch (error) { toast(error.message, true); }
  finally { controls.forEach(control => { control.disabled = false; }); }
});

async function initializeWorkspace() {
  const nativeStartup = window.RetiumAndroid?.finishWorkspaceStartup;
  if (!nativeStartup) {
    try { if (await loadCommandTeams(true)) return; } catch { /* Normal state check reports connection errors. */ }
  }
  void refreshWorkspaceMembership();
  if (commandWorkspace && commandAllTeams) {
    document.body.classList.add("all-teams-mode");
    $("roleLabel").textContent = "COMMAND";
    $("networkToggle").classList.add("hidden");
    const {startAllTeamsView} = await import("./all-teams-view.js?v=20261202-14");
    await startAllTeamsView({mapStyle: mapStyleDefinition, initialStyle: mapStyleMode, setStyle: toggleMapStyle, locate: locateInThreeD, places: intelPacks.places, onMapReady: (map, Popup) => {
      overviewMap = map;
      intelPacks.attachMap(map, {Popup});
      mapFiles.attach(map, Popup);
    }});
    return;
  }
  if (commandWorkspace && commandOverview) {
    document.body.classList.add("command-workspace-overview");
    $("roleLabel").textContent = "COMMAND";
    $("commandTeamsPanel").classList.remove("hidden");
    $("commandTeamsToggle").setAttribute("aria-expanded", "true");
    $("closeCommandTeams").classList.add("hidden");
    $("commandTeamsToggle").disabled = true;
    $("networkToggle").classList.add("hidden");
    return;
  }
  window.RetiumAndroid?.workspaceStartupStage?.("team");
  const ready = await refresh();
  connectLiveStream();
  if (nativeStartup) {
    if (ready && fieldMapReady) {
      window.RetiumAndroid.workspaceStartupStage?.("map");
      // Give a fast basemap time to appear, while letting Field open on a slow or offline connection.
      await Promise.race([fieldMapReady.catch(() => {}), new Promise(resolve => setTimeout(resolve, 900))]);
    }
    window.RetiumAndroid.finishWorkspaceStartup(ready === true);
  }
}
initContinuitySettings({apiUrl, escapeHtml, toast});
const membershipSettings = initMembershipSettings({apiUrl, escapeHtml, toast, onChange: async () => { await refresh(); if (role === "field") await refreshFeed(); }});
let placePopup;
const mapSearch = initMapSearch($("mapSearch"), {
  mobile: Boolean(window.RetiumAndroid),
  fetch: globalThis.fetch.bind(globalThis),
  loadMgrs: mgrsLibrary,
  async showPlace(place, signal) {
    const map = commandDisplay()
      ? (commandAllTeams ? overviewMap : await ensureMap())
      : await ensureFieldMap();
    if (!map) throw new Error("The map is still loading.");
    const {Popup} = await import(MAPLIBRE_URL);
    if (signal.aborted) return;
    if (map === fieldMap) localMapPositionHasCentered = true;
    if (map === operationalMap) commandMapHasFramedData = true;
    map.easeTo({center: place.coordinates, zoom: place.zoom,
      duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 450}, {mapSearch: true});
    placePopup?.remove();
    placePopup = new Popup({className: "map-search-pin", focusAfterOpen: false, offset: 8})
      .setLngLat(place.coordinates).setText(place.name).addTo(map);
  },
});
initializeWorkspace();
setInterval(refresh, 15000);
function refreshMembershipIndicators() {
  if (document.hidden || commsOnly) return;
  void membershipSettings.refresh();
  void refreshWorkspaceMembership();
}
setInterval(refreshMembershipIndicators, 15000);
document.addEventListener("visibilitychange", refreshMembershipIndicators);

// Resolve asynchronous landmarks into the currently displayed team immediately.
onLandmarkResolved(() => {
  if (operationalMap) void renderMap(commandEvents, {preserveView: true});
  if (fieldMap) void renderFieldMap(fieldEvents, {preserveView: true});
});
