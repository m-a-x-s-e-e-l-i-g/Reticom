import {captureMapCamera} from "./map-view.js?v=20260903-3";

const editors = new WeakMap();

export function movingMapPoint(map) {
  return editors.has(map);
}

export function cancelPointMove(map) {
  editors.get(map)?.();
}

export function startPointMove(map, point, label, save) {
  cancelPointMove(map);
  const container = map.getContainer();
  const camera = {...captureMapCamera(map), padding: map.getPadding()};
  const panel = document.createElement("form");
  panel.className = "point-move-panel";
  panel.setAttribute("aria-label", "Move point");
  panel.innerHTML = '<strong></strong><small>Pan the map under the crosshair</small><output></output><div><button type="button" data-cancel>Cancel</button><button type="submit">Save position</button></div>';
  panel.querySelector("strong").textContent = "Move " + label;
  const reticle = document.createElement("div");
  reticle.className = "point-move-reticle";
  reticle.setAttribute("aria-hidden", "true");
  container.append(reticle, panel);
  const submit = panel.querySelector('[type="submit"]');
  const cancel = panel.querySelector("[data-cancel]");
  let saving = false;
  function candidate() {
    const {lat, lng} = map.getCenter().wrap();
    return {lat: Number(lat.toFixed(6)), lon: Number(lng.toFixed(6))};
  }
  function update() {
    const {lat, lon} = candidate();
    panel.querySelector("output").value = lat.toFixed(6) + ", " + lon.toFixed(6);
    submit.disabled = saving || (lat === point[1] && lon === point[0]);
  }
  function blockMapClick(event) {
    if (!panel.contains(event.target) && !event.target.closest(".maplibregl-ctrl")) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }
  function onKey(event) {
    if (event.key === "Escape" && !saving) {
      event.preventDefault();
      close();
    }
  }
  function close(center, restore = true) {
    editors.delete(map);
    map.off("move", update);
    map.off("remove", detached);
    container.removeEventListener("click", blockMapClick, true);
    container.removeEventListener("contextmenu", blockMapClick, true);
    document.removeEventListener("keydown", onKey);
    panel.remove();
    reticle.remove();
    if (restore && container.isConnected) {
      map.jumpTo({...camera, center: center || camera.center});
      map.getCanvas().focus({preventScroll: true});
    }
  }
  function detached() {
    close(null, false);
  }
  editors.set(map, close);
  container.addEventListener("click", blockMapClick, true);
  container.addEventListener("contextmenu", blockMapClick, true);
  document.addEventListener("keydown", onKey);
  map.on("remove", detached);
  map.on("move", update);
  map.jumpTo({center: point, zoom: Math.min(map.getMaxZoom(), map.getZoom() + 2), padding: {top: 0, right: 0, bottom: 0, left: 0}});
  update();
  map.getCanvas().focus({preventScroll: true});
  cancel.onclick = () => close();
  panel.onsubmit = async event => {
    event.preventDefault();
    if (saving || submit.disabled) return;
    const position = candidate();
    saving = true;
    cancel.disabled = true;
    update();
    try {
      await save(position);
      if (editors.get(map) === close) close([position.lon, position.lat]);
    } catch (error) {
      if (editors.get(map) !== close) return;
      panel.querySelector("small").textContent = error.message || "Could not move point";
    } finally {
      saving = false;
      cancel.disabled = false;
      if (editors.get(map) === close) update();
    }
  };
}
