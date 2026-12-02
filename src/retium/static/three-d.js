import {teamApiUrl} from "./command-teams.js";
import {bindMapPoints} from "./three-d-markers.js?v=20261202-14";
import {bindMapPaths} from "./three-d-paths.js?v=20261202-14";
import {bindThreeDPlaces, placeViewport} from "./three-d-places.js";

export const SATELLITE_TILE_URL = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const assets = new URL("./vendor/cesium/", import.meta.url);
let active;

// MapLibre uses 512 px at zoom zero. Cesium measures FOV across the longer viewport axis.
export function rangeAtZoomZero(latitudeRadians, width, height, fov) {
  return 40075016.69 * Math.cos(latitudeRadians) * Math.max(width, height) / (1024 * Math.tan(fov / 2));
}

export function closeThreeD() {
  active?.close();
}

function waitForTiles(request) {
  let timedOut = false, timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      reject(new Error("Tile provider timed out."));
    }, 10000);
  });
  return Promise.race([request.then(result => {
    if (timedOut) result?.destroy?.();
    return result;
  }), timeout]).finally(() => clearTimeout(timer));
}

async function googleAccess(check = false) {
  const path = "/api/intel-packs/google-3d/access" + (check ? "?check=true" : "");
  const response = await fetch(teamApiUrl(path, location.href), {method: "POST", cache: "no-store", signal: AbortSignal.timeout(10000)});
  const access = await response.json();
  if (!response.ok) throw new Error(access.detail || "Google 3D Tiles access is unavailable.");
  return check ? access.configured === true : access.key;
}

export function addThreeDControl(map, corner, options = {}) {
  let group, generation = 0;
  async function checkAccess() {
    const request = ++generation;
    const available = await googleAccess(true).catch(() => false);
    if (group && request === generation) group.hidden = !available;
  }
  function visible() {
    if (!document.hidden) void checkAccess();
  }
  map.addControl({
    onAdd() {
      group = document.createElement("div");
      group.className = "maplibregl-ctrl maplibregl-ctrl-group map-3d-control";
      group.hidden = true;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "map-3d-button";
      button.textContent = "3D";
      button.setAttribute("aria-label", "Explore in 3D");
      button.title = "Explore in 3D";
      button.onclick = () => openThreeD(map, button, options);
      group.append(button);
      window.addEventListener("reticom-google-access-changed", checkAccess);
      document.addEventListener("visibilitychange", visible);
      void checkAccess();
      return group;
    },
    onRemove() {
      if (active?.map === map) closeThreeD();
      ++generation;
      window.removeEventListener("reticom-google-access-changed", checkAccess);
      document.removeEventListener("visibilitychange", visible);
      group.remove();
      group = undefined;
    },
  }, corner);
}

async function openThreeD(map, trigger, {pointSource, pathSources = [], drawingSources = [], addWaypoint, locate, mountReports, places}) {
  if (active) return;
  if (!document.getElementById("cesium-widget-css")) {
    const link = document.createElement("link");
    link.id = "cesium-widget-css";
    link.rel = "stylesheet";
    link.href = new URL("Widgets/CesiumWidget/CesiumWidget.css", assets).href;
    document.head.append(link);
  }
  const dialog = document.createElement("dialog");
  dialog.className = "terrain-explorer";
  dialog.setAttribute("aria-label", "3D terrain and buildings");
  dialog.innerHTML = `<div class="terrain-scene"></div><div class="terrain-top"><header>
    <strong>Google 3D Tiles</strong>
    <select class="terrain-follow" aria-label="Follow operator" hidden></select>
    <button class="terrain-locate" type="button" data-locate aria-label="Go to current position" title="Go to current position" disabled>⌖</button>
    ${addWaypoint ? '<button type="button" data-place aria-pressed="false">Add waypoint</button>' : ''}
    <button type="button" data-back autofocus>Back to map</button></header>
    ${places ? '<div class="terrain-places-controls"><button type="button" data-places aria-label="Places &amp; infrastructure" aria-pressed="false">Places</button><small data-places-status aria-live="polite"></small></div>' : ''}
    <p role="status">Loading 3D view…</p></div><span class="point-move-reticle" aria-hidden="true" hidden></span>
    <footer class="terrain-footer"><aside aria-live="polite"></aside>
    ${places ? '<a class="terrain-places-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" hidden>© OpenStreetMap contributors</a>' : ''}
    <div class="terrain-attribution"></div></footer>`;
  const surface = dialog.querySelector(".terrain-scene");
  const creditContainer = dialog.querySelector(".terrain-attribution");
  const compactCredits = matchMedia("(max-width: 600px)");
  const status = dialog.querySelector('[role="status"]');
  const controls = dialog.querySelector("aside");
  const isTouch = matchMedia("(pointer: coarse)").matches;
  const controlsDefault = (isTouch ? "Drag to pan · Pinch to zoom · Two fingers to tilt"
    : "Drag to pan · Scroll to zoom · Ctrl-drag to orbit") +
    (mountReports ? isTouch ? " · Hold for map actions" : " · Right-click for map actions" : "");
  controls.textContent = controlsDefault;
  let widget, returnCamera, markers, stopPaths, googleTimer, updateCredits, reports, cancelReportHold, placeLayer;
  function close(syncCamera = false) {
    if (active?.dialog !== dialog) return;
    active = null;
    clearTimeout(googleTimer);
    markers?.close();
    stopPaths?.();
    placeLayer?.close();
    cancelReportHold?.();
    reports?.close();
    if (syncCamera === true) returnCamera?.();
    document.removeEventListener("visibilitychange", visible);
    window.removeEventListener("pagehide", close);
    if (updateCredits) compactCredits.removeEventListener("change", updateCredits);
    if (widget && !widget.isDestroyed()) widget.destroy();
    dialog.close();
    dialog.remove();
    if (trigger.isConnected) trigger.focus({preventScroll: true});
  }
  function visible() {
    if (document.hidden) close();
  }
  active = {dialog, map, close};
  dialog.querySelector("[data-back]").onclick = () => close(true);
  dialog.oncancel = event => {
    event.preventDefault();
    if (!reports?.dismiss()) close(true);
  };
  dialog.addEventListener("keydown", event => {
    if (event.key !== "Escape" || !reports?.dismiss()) return;
    event.preventDefault();
    event.stopPropagation();
  });
  document.addEventListener("visibilitychange", visible);
  window.addEventListener("pagehide", close);
  document.body.append(dialog);
  dialog.showModal();
  const current = () => active?.dialog === dialog;
  try {
    const C = await import("./vendor/cesium/index.js");
    if (!current()) return;
    C.buildModuleUrl.setBaseUrl(assets.href);
    C.CreditDisplay.cesiumCredit = undefined;
    widget = new C.CesiumWidget(surface, {
      baseLayer: false, globe: false, skyBox: false, scene3DOnly: true,
      creditContainer, creditViewport: dialog,
      requestRenderMode: true, maximumRenderTimeChange: Infinity, shouldAnimate: false,
      targetFrameRate: 30, showRenderLoopErrors: false, useBrowserRecommendedResolution: true,
    });
    const scene = widget.scene;
    const center = map.getCenter();
    const range = C.Math.clamp(rangeAtZoomZero(C.Math.toRadians(center.lat), surface.clientWidth,
      surface.clientHeight, scene.camera.frustum.fov) / 2 ** map.getZoom(), 90, 16000000);
    function frame(lng, lat, height, distance, heading, pitch) {
      scene.camera.lookAt(C.Cartesian3.fromDegrees(lng, lat, height),
        new C.HeadingPitchRange(heading, pitch, distance));
      scene.camera.lookAtTransform(C.Matrix4.IDENTITY);
      scene.requestRender();
    }
    frame(center.lng, center.lat, 0, range, C.Math.toRadians(map.getBearing()), C.Math.toRadians(range > 300000 ? -85 : -45));
    let navigated = false;
    const follow = dialog.querySelector(".terrain-follow");
    let operators = new Map(), operatorOptions, followedFix;
    function stopFollowing() {
      follow.value = "";
      if (follow.options.length) follow.options[0].text = "Follow operator";
      followedFix = undefined;
    }
    function manualCamera() {
      stopFollowing();
      navigated = true;
    }
    surface.addEventListener("pointerdown", manualCamera);
    surface.addEventListener("wheel", manualCamera, {passive: true});
    function readSurface(x = scene.canvas.clientWidth / 2, y = scene.canvas.clientHeight / 2) {
      if (scene.isDestroyed()) return;
      return scene.pickPositionSupported && scene.pickPosition(new C.Cartesian2(x, y));
    }
    function readCamera() {
      const target = readSurface() || scene.camera.pickEllipsoid(new C.Cartesian2(surface.clientWidth / 2, surface.clientHeight / 2));
      if (!target) return;
      const point = C.Cartographic.fromCartesian(target);
      const distance = C.Cartesian3.distance(target, scene.camera.positionWC);
      return {lat: C.Math.toDegrees(point.latitude), lng: C.Math.toDegrees(point.longitude), altitude: point.height,
        range: distance, heading: C.Math.toDegrees(scene.camera.heading), tilt: C.Math.clamp(90 + C.Math.toDegrees(scene.camera.pitch), 0, 90)};
    }
    function cameraZoom(camera) {
      return Math.log2(rangeAtZoomZero(C.Math.toRadians(camera.lat), scene.canvas.clientWidth,
        scene.canvas.clientHeight, scene.camera.frustum.fov) / camera.range);
    }
    function readPlaceViewport() {
      const camera = readCamera();
      if (!camera) return;
      const points = [[camera.lng, camera.lat]];
      for (const y of [0, .5, 1]) for (const x of [0, .5, 1]) {
        if (x === .5 && y === .5) continue;
        const target = scene.camera.pickEllipsoid(new C.Cartesian2(x * scene.canvas.clientWidth, y * scene.canvas.clientHeight));
        if (!target || C.Cartesian3.distance(target, scene.camera.positionWC) > Math.max(1000, camera.range * 4)) continue;
        const point = C.Cartographic.fromCartesian(target);
        points.push([C.Math.toDegrees(point.longitude), C.Math.toDegrees(point.latitude)]);
      }
      return placeViewport(points, camera, cameraZoom(camera));
    }
    returnCamera = () => {
      const camera = navigated && readCamera();
      if (!camera) return;
      const zoom = cameraZoom(camera);
      map.jumpTo({center: [camera.lng, camera.lat], zoom: C.Math.clamp(zoom, map.getMinZoom(), map.getMaxZoom()), bearing: camera.heading});
    };

    function followPosition() {
      const operator = operators.get(follow.value);
      if (!operator) return;
      const [lng, lat] = operator.coordinates;
      if (followedFix?.lng === lng && followedFix?.lat === lat) return;
      const point = C.Cartographic.fromDegrees(lng, lat);
      const height = (scene.sampleHeightSupported ? scene.sampleHeight(point) : undefined) ?? followedFix?.height;
      const camera = readCamera();
      const distance = followedFix?.distance ?? C.Math.clamp(camera?.range || range, 350, 1400);
      const pitch = C.Math.clamp(scene.camera.pitch, -Math.PI / 2, -Math.PI / 6);
      frame(lng, lat, height ?? 0, distance, scene.camera.heading, pitch);
      followedFix = {lng, lat, height, distance};
      navigated = true;
    }
    follow.onchange = () => {
      followedFix = undefined;
      follow.options[0].text = follow.value ? "Stop following" : "Follow operator";
      followPosition();
    };
    function updateOperators(next) {
      operators = next;
      const selected = follow.value;
      const choices = [...next].sort((a, b) => a[1].name.localeCompare(b[1].name));
      const signature = JSON.stringify(choices.map(([id, {name}]) => [id, name]));
      if (operatorOptions !== signature) {
        operatorOptions = signature;
        const keepFollowing = next.has(selected);
        follow.replaceChildren(new Option(keepFollowing ? "Stop following" : "Follow operator", ""),
          ...choices.map(([id, {name}]) => new Option(name, id)));
        follow.hidden = !choices.length;
        if (keepFollowing) follow.value = selected;
        else stopFollowing();
      }
      followPosition();
    }

    function setStatus(text) {
      status.textContent = text;
      status.hidden = !text;
    }
    scene.renderError.addEventListener(() => {
      if (current()) setStatus("3D rendering stopped. Return to the map to retry.");
    });

    const locateButton = dialog.querySelector("[data-locate]");
    locateButton.onclick = async () => {
      locateButton.disabled = true;
      controls.textContent = "Finding your position…";
      try {
        const {coords} = await locate();
        if (!current()) return;
        const {longitude, latitude, altitude} = coords;
        const point = C.Cartographic.fromDegrees(longitude, latitude);
        const height = scene.sampleHeightSupported ? scene.sampleHeight(point) : undefined;
        const currentCamera = readCamera();
        const distance = height == null && altitude == null ? 1500 : C.Math.clamp(currentCamera?.range || range, 350, 1400);
        const pitch = C.Math.clamp(scene.camera.pitch, -Math.PI / 2, -Math.PI / 6);
        stopFollowing();
        frame(longitude, latitude, height ?? altitude ?? 0, distance, scene.camera.heading, pitch);
        navigated = true;
        controls.textContent = controlsDefault;
      } catch (error) {
        if (current()) controls.textContent = error.message || "Could not find your current position.";
      } finally {
        locateButton.disabled = false;
      }
    };
    async function loadGoogle() {
      setStatus("Loading Google 3D Tiles…");
      try {
        const key = await googleAccess();
        if (!current()) return;
        const tiles = await waitForTiles(C.createGooglePhotorealistic3DTileset({key, onlyUsingWithGoogleGeocoder: true}, {
          showCreditsOnScreen: !compactCredits.matches, maximumScreenSpaceError: 12, cacheBytes: 96 * 1024 * 1024,
          maximumCacheOverflowBytes: 32 * 1024 * 1024,
        }));
        if (!current()) { tiles.destroy(); return; }
        scene.primitives.add(tiles);
        const creditLink = creditContainer.querySelector(".cesium-credit-expand-link");
        creditLink.textContent = "Data sources";
        updateCredits = () => {
          tiles.showCreditsOnScreen = !compactCredits.matches;
          scene.requestRender();
        };
        compactCredits.addEventListener("change", updateCredits);
        updateCredits();
        const firstMesh = tiles.tileVisible.addEventListener(tile => {
          if (!tile.content?.trianglesLength) return;
          firstMesh();
          clearTimeout(googleTimer);
          setStatus("");
          placeLayer?.schedule();
        });
        googleTimer = setTimeout(() => {
          if (current()) setStatus("Google 3D Tiles are taking longer than expected.");
        }, 18000);
        locateButton.disabled = false;
      } catch (error) {
        if (!current()) return;
        if (error.statusCode === 403) setStatus("Google denied direct tiles. Check Map Tiles API access and billing region.");
        else setStatus(error.statusCode || error.message?.includes("http") ? "Google 3D Tiles could not load. Check the key and network." : error.message);
      }
    }
    markers = bindMapPoints(C, scene, map, pointSource, surface, updateOperators, drawingSources);
    stopPaths = bindMapPaths(C, scene, map, pathSources);
    if (places && markers) placeLayer = bindThreeDPlaces(C, scene, map, places, readPlaceViewport,
      features => markers.setPlaces(features), dialog.querySelector("[data-places]"),
      dialog.querySelector(".terrain-places-credit"), dialog.querySelector("[data-places-status]"));
    if (mountReports) {
      const canvas = scene.canvas;
      const sketch = document.createElement("canvas");
      sketch.className = "terrain-sketch";
      surface.append(sketch);
      const pen = sketch.getContext("2d");
      let firstPoint;
      reports = mountReports(dialog, (text = controlsDefault) => { if (current()) controls.textContent = text; }, {
        canvas,
        pickDrawingPoint(x, y) {
          const target = readSurface(x, y);
          if (!target) return;
          const point = C.Cartographic.fromCartesian(target);
          return [C.Math.toDegrees(point.longitude), C.Math.toDegrees(point.latitude)];
        },
        setDrawingInput(active) {
          if (active) stopFollowing();
          scene.screenSpaceCameraController.enableInputs = !active;
          canvas.classList.toggle("free-draw-active", active);
          sketch.width = canvas.clientWidth;
          sketch.height = canvas.clientHeight;
          firstPoint = undefined;
        },
        stroke(point, previous, shape) {
          firstPoint ??= point;
          if (!previous) return;
          if (shape === "arrow") pen.clearRect(0, 0, sketch.width, sketch.height);
          pen.strokeStyle = "#e1c978";
          pen.lineWidth = 3;
          pen.lineCap = "round";
          pen.beginPath();
          pen.moveTo(...(shape === "arrow" ? firstPoint : previous));
          pen.lineTo(...point);
          pen.stroke();
        },
      });
    }
    if (reports) {
      const canvas = scene.canvas;
      function reportAt(clientX, clientY, fromHold = false) {
        if (reports.isDrawing()) return;
        const bounds = canvas.getBoundingClientRect();
        const x = clientX == null ? canvas.clientWidth / 2 : clientX - bounds.left;
        const y = clientY == null ? canvas.clientHeight / 2 : clientY - bounds.top;
        const target = readSurface(x, y);
        if (!target) {
          controls.textContent = "Choose a point on loaded 3D tiles";
          return;
        }
        const point = C.Cartographic.fromCartesian(target);
        controls.textContent = controlsDefault;
        reports.open({lat: C.Math.toDegrees(point.latitude), lon: C.Math.toDegrees(point.longitude)}, x, y, fromHold);
      }
      let held, holdTimer, lastPointerType;
      cancelReportHold = () => {
        clearTimeout(holdTimer);
        held = undefined;
      };
      canvas.addEventListener("contextmenu", event => {
        event.preventDefault();
        const fromKeyboard = !event.pointerType && !event.clientX && !event.clientY;
        if (fromKeyboard) reportAt();
        else if (lastPointerType !== "touch") reportAt(event.clientX, event.clientY);
      });
      canvas.addEventListener("pointerdown", event => {
        cancelReportHold();
        lastPointerType = event.pointerType;
        if (reports.isDrawing() || event.pointerType !== "touch" || !event.isPrimary) return;
        held = {id: event.pointerId, x: event.clientX, y: event.clientY};
        holdTimer = setTimeout(() => {
          if (current() && held) reportAt(held.x, held.y, true);
          held = undefined;
        }, 550);
      });
      canvas.addEventListener("pointermove", event => {
        if (held?.id === event.pointerId && Math.hypot(event.clientX - held.x, event.clientY - held.y) > 10) cancelReportHold();
      });
      for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
        canvas.addEventListener(type, event => {
          if (held?.id === event.pointerId) cancelReportHold();
        });
      }
    }
    const place = dialog.querySelector("[data-place]");
    if (place) {
      const reticle = dialog.querySelector(".point-move-reticle");
      const help = controls.textContent;
      place.onclick = async () => {
        if (reticle.hidden) {
          reticle.hidden = false;
          place.setAttribute("aria-pressed", "true");
          place.textContent = "Place here";
          controls.textContent = "Line up the crosshair, then select Place here";
          return;
        }
        const target = readSurface();
        if (!target) {
          controls.textContent = "Aim the crosshair at a loaded surface";
          return;
        }
        const point = C.Cartographic.fromCartesian(target);
        controls.textContent = "Saving waypoint…";
        try {
          const saved = await addWaypoint({lat: C.Math.toDegrees(point.latitude), lon: C.Math.toDegrees(point.longitude)}, place);
          if (!current()) return;
          if (!saved) { controls.textContent = "Could not save waypoint. Select Place here to retry."; return; }
          reticle.hidden = true;
          place.setAttribute("aria-pressed", "false");
          place.textContent = "Add waypoint";
          controls.textContent = help;
        } catch {
          controls.textContent = "Could not refresh the map. Return to the team map to check the waypoint.";
          reticle.hidden = true;
          place.setAttribute("aria-pressed", "false");
          place.textContent = "Add waypoint";
        }
      };
    }
    void loadGoogle();
  } catch {
    if (current()) {
      status.hidden = false;
      status.textContent = "3D could not start. This view needs WebGL 2.";
    }
  }
}
