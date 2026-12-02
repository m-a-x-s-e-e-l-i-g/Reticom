import {areaLabelPoint} from "./map-drawings.js?v=20261202-13";
import {mergeIntelResults} from "./intel-packs.js?v=20261202-14";
import {AIRFIELD_KINDS, DAYLIGHT_MILITARY, PLACE_COLOR, POLICE_COLOR, POLICE_KINDS} from "./place-style.js";
import {terrainGeometry} from "./three-d-paths.js?v=20261202-14";

const validPosition = point => Number.isFinite(point?.[0]) && Number.isFinite(point?.[1]) && Math.abs(point[1]) <= 90;

export function placeGeometry(features, daylight = false) {
  const paths = [], areas = [], markers = [];
  for (const {geometry, properties = {}} of features) {
    if (!geometry) continue;
    const {kind, title, name} = properties;
    const police = POLICE_KINDS.includes(kind);
    const color = police ? POLICE_COLOR : daylight && !AIRFIELD_KINDS.includes(kind) ? DAYLIGHT_MILITARY : PLACE_COLOR;
    const {type, coordinates} = geometry;
    const lineParts = type === "LineString" ? [coordinates] : type === "MultiLineString" ? coordinates : [];
    const polygons = type === "Polygon" ? [coordinates] : type === "MultiPolygon" ? coordinates : [];
    const outline = line => { if (line.length >= 2 && line.every(validPosition)) paths.push({
      coordinates: line.map(([lon, lat]) => [lon, lat]), width: 2, opacity: .9, color,
    }); };
    for (const line of lineParts) outline(line);
    let anchor = type === "Point" ? coordinates : lineParts[0]?.[Math.floor(lineParts[0].length / 2)];
    for (const polygon of polygons) {
      const [ring, ...holes] = polygon.map(ring => ring.map(([lon, lat]) => [lon, lat]));
      if (!ring || ring.length < 4 || !ring.every(validPosition)) continue;
      const inner = holes.filter(hole => hole.length >= 4 && hole.every(validPosition));
      areas.push({ring, holes: inner, fill: "solid", color, opacity: daylight ? .24 : .18});
      outline(ring);
      inner.forEach(outline);
      anchor ??= areaLabelPoint(ring);
    }
    if (!validPosition(anchor)) continue;
    const label = title || name || (kind || "Place").replaceAll("_", " ");
    const markerType = kind === "police_station" ? "public-police" : type === "Point" ? "" : "text";
    markers.push({geometry: {type: "Point", coordinates: anchor.slice(0, 2)},
      properties: {kind: "place", label, markerType, color}});
  }
  return {paths, areas, markers};
}

export function placeViewport(points, center, zoom) {
  if (!center || !Number.isFinite(zoom)) return;
  const local = points.filter(validPosition).map(([lon, lat]) =>
    [center.lng + ((lon - center.lng + 540) % 360) - 180, lat]);
  if (!local.length) return;
  const level = Math.floor(Math.max(0, Math.min(20, zoom)));
  const step = Math.max(.001, 360 / 2 ** (level + 4));
  const longitude = local.map(point => point[0]), latitude = local.map(point => point[1]);
  const lower = value => Math.floor(value / step) * step - step / 2;
  const upper = value => Math.ceil(value / step) * step + step / 2;
  return {zoom: level, bounds: {
    west: lower(Math.min(...longitude)), east: upper(Math.max(...longitude)),
    south: Math.max(-85, lower(Math.min(...latitude))), north: Math.min(85, upper(Math.max(...latitude))),
  }};
}

export function bindThreeDPlaces(C, scene, map, places, readViewport, setMarkers, button, credit, status) {
  const render = terrainGeometry(C, scene);
  let enabled = false, closed = false, timer, pending, lastView;

  function display(data) {
    const {paths, areas, markers} = placeGeometry(data.features, map.getStyle?.()?.name === "Reticom Daylight Hiking");
    render(paths, areas);
    setMarkers(markers);
    credit.hidden = !paths.length && !areas.length && !markers.length;
  }

  async function update() {
    if (!enabled || closed || pending) return;
    const view = readViewport();
    if (!view) return;
    const signature = JSON.stringify(view);
    if (signature === lastView) return;
    lastView = signature;
    const request = new AbortController();
    pending = request;
    try {
      const data = await places.load(view.bounds, view.zoom, AbortSignal.any([request.signal, AbortSignal.timeout(65000)]));
      if (closed || !enabled || pending !== request) return;
      if (data.status === "disabled") {
        display({features: []});
        status.textContent = "";
      } else {
        const incomplete = !data.worldwide_snapshot && (!data.features.length || data.coverage_complete === false || data.status === "stale");
        const visible = incomplete ? mergeIntelResults([data, places.snapshot(map, true)]) : data;
        display(visible);
        status.textContent = visible.features.length ? ""
          : data.status === "zoom_in" ? "Zoom in to load places" : "No places data for this view";
      }
    } finally {
      if (pending === request) {
        pending = undefined;
        if (enabled && !closed && JSON.stringify(readViewport()) !== signature) schedule();
      }
    }
  }
  function schedule() {
    clearTimeout(timer);
    if (enabled && !closed) timer = setTimeout(() => {
      void update().catch(() => { if (enabled && !closed) status.textContent = "Places data is unavailable"; });
    }, 500);
  }
  const stopMove = scene.camera.moveEnd.addEventListener(schedule);
  const unsubscribe = places.subscribe(value => {
    button.setAttribute("aria-pressed", String(value));
    if (enabled === value) return;
    enabled = value;
    if (value) {
      display(places.snapshot(map));
      schedule();
    } else {
      clearTimeout(timer);
      pending?.abort();
      pending = lastView = undefined;
      display({features: []});
      status.textContent = "";
    }
  });
  button.onclick = async () => {
    button.disabled = true;
    try {
      if (!await places.setEnabled(!enabled)) status.textContent = "Could not change the Places layer";
      else if (enabled && !closed) {
        lastView = undefined;
        schedule();
      }
    } finally { button.disabled = false; }
  };
  return {
    schedule,
    close() {
      closed = true;
      clearTimeout(timer);
      pending?.abort();
      unsubscribe();
      stopMove();
    },
  };
}
