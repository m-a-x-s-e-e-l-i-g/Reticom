import {markerSymbolCanvas} from "./marker-symbols.js";
import {policeIconCanvas} from "./place-style.js";

const labelHeight = 24;
const maxTiers = 6;

export function labelOffset(anchor, width, radius, occupied) {
  for (let tier = 0; tier < maxTiers; tier++) {
    const offset = radius + 10 + tier * labelHeight;
    const box = {left: anchor.x - width / 2, right: anchor.x + width / 2, bottom: anchor.y - offset};
    box.top = box.bottom - labelHeight;
    if (box.top < 0) break;
    if (occupied.some(other => box.left < other.right && box.right > other.left &&
      box.top < other.bottom && box.bottom > other.top)) continue;
    occupied.push(box);
    return offset;
  }
}

function markerArtwork(properties, waypointColors) {
  const {markerImage, markerType, kind, symbol, markerColor, color, reportUrgent} = properties;
  if (markerType === "public-police") return policeIconCanvas();
  const pictogram = markerImage && markerSymbolCanvas(markerImage.replace(/^reticom-/, ""));
  if (pictogram && !reportUrgent) return pictogram;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 72;
  const context = canvas.getContext("2d");
  context.scale(2, 2);
  if (pictogram) {
    context.drawImage(pictogram, 0, 0, 36, 36);
    context.strokeStyle = markerColor || "#a48d61";
    context.lineWidth = 3;
    context.beginPath();
    context.arc(18, 18, 16, 0, Math.PI * 2);
    context.stroke();
  } else if (markerType === "waypoint") {
    context.translate(18, 18);
    context.rotate(Math.PI / 4);
    context.fillStyle = waypointColors.outline;
    context.fillRect(-10, -10, 20, 20);
    context.fillStyle = waypointColors.background;
    context.fillRect(-9, -9, 18, 18);
    context.fillStyle = waypointColors.fill;
    context.fillRect(-7, -7, 14, 14);
  } else {
    context.fillStyle = kind === "operator" || kind === "place" ? color || "#82936f" : symbol ? "#090c09" : "#a48d61";
    context.strokeStyle = markerColor || (symbol ? "#a48d61" : "#111711");
    context.lineWidth = reportUrgent ? 4 : 2;
    context.beginPath();
    context.arc(18, 18, symbol ? 14 : kind === "operator" ? 7 : 6, 0, Math.PI * 2);
    context.fill();
    context.stroke();
    if (symbol) {
      context.font = "600 9px system-ui";
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillStyle = markerColor || "#d1d0bf";
      context.fillText(symbol, 18, 18, 24);
    }
  }
  return canvas;
}

export function operatorLocations(features) {
  return new Map(features.flatMap(({geometry, properties}) => {
    const {kind, senderHash, callsign, teamId, teamName, label} = properties;
    if (kind !== "operator" || !(senderHash || callsign)) return [];
    const name = callsign || label || "Operator";
    return [[JSON.stringify([teamId || "", senderHash || callsign]), {
      name: teamName ? `${name} · ${teamName}` : name,
      coordinates: geometry.coordinates.slice(0, 2),
    }]];
  }));
}

export function bindMapPoints(C, scene, map, sourceId, surface, onOperators, drawingSources = []) {
  if (!sourceId) return;
  const icons = scene.primitives.add(new C.BillboardCollection({scene}));
  const labels = document.createElement("div");
  labels.className = "terrain-marker-labels";
  surface.append(labels);
  const pixel = document.createElement("canvas");
  pixel.width = pixel.height = 1;
  const theme = getComputedStyle(document.body);
  const waypointColors = {
    outline: theme.getPropertyValue("--signal-strong").trim() || "#c0cf8b",
    background: theme.getPropertyValue("--bg").trim() || "#111711",
    fill: theme.getPropertyValue("--signal").trim() || "#a3b580",
  };
  const point = new C.Cartesian2();
  const distance = new C.DistanceDisplayCondition(0, 100000);
  let generation = 0, signature, markers = [];
  let placeMarkers = [];
  function layout() {
    const occupied = [];
    for (const {icon, label, width, radius} of markers) {
      const position = icon.computeScreenSpacePosition(scene, point);
      const visible = position && position.x + width / 2 >= 0 && position.x - width / 2 <= scene.canvas.clientWidth &&
        position.y >= 0 && position.y - radius <= scene.canvas.clientHeight &&
        C.Cartesian3.distanceSquared(icon.position, scene.camera.positionWC) <= distance.far ** 2;
      const offset = visible ? labelOffset(position, width, radius, occupied) : undefined;
      label.style.visibility = offset ? "visible" : "hidden";
      if (offset) {
        const x = Math.round(position.x), y = Math.round(position.y - offset);
        label.style.transform = `translate(${x}px, ${y}px)`;
        label.style.setProperty("--stem-length", `${offset - radius}px`);
      }
    }
  }
  const stopLayout = scene.postRender.addEventListener(layout);
  async function update() {
    const request = ++generation;
    const [data, ...drawings] = await Promise.all([sourceId, ...drawingSources].map(id => map.getSource(id)?.getData()));
    if (request !== generation || scene.isDestroyed()) return;
    const features = (data?.features || []).filter(({geometry, properties}) =>
      geometry?.type === "Point" && Number.isFinite(geometry.coordinates[0]) &&
      Number.isFinite(geometry.coordinates[1]) && Math.abs(geometry.coordinates[1]) <= 90 &&
      ["marker", "operator"].includes(properties?.kind));
    onOperators(operatorLocations(features));
    for (const drawing of drawings) {
      for (const {geometry, properties} of drawing?.features || []) {
        if (geometry?.type === "Point" && properties?.drawingLabel && geometry.coordinates.every(Number.isFinite)) {
          features.push({geometry, properties: {...properties, kind: "marker", markerType: "text"}});
        }
      }
    }
    features.push(...placeMarkers);
    const next = JSON.stringify(features.map(({geometry, properties: p}) => [
      geometry.coordinates, p.kind, p.label, p.markerType, p.markerImage, p.symbol, p.markerColor, p.color, p.reportUrgent,
    ]));
    if (signature === next) return;
    signature = next;
    const fragment = document.createDocumentFragment();
    icons.removeAll();
    markers = features.map(({geometry, properties}) => {
      const [lon, lat] = geometry.coordinates;
      const text = properties.label || "Marker";
      const radius = properties.markerType === "text" ? 0
        : properties.markerType === "waypoint" ? 13
          : properties.markerImage || properties.symbol || properties.markerType === "public-police" ? 17 : 8;
      const common = {
        position: C.Cartesian3.fromDegrees(lon, lat),
        heightReference: C.HeightReference.CLAMP_TO_3D_TILE,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
        distanceDisplayCondition: distance,
      };
      const icon = icons.add({...common,
        width: 36, height: 36, color: radius ? C.Color.WHITE : C.Color.TRANSPARENT});
      const {markerType, markerImage, kind, symbol, markerColor, color, reportUrgent} = properties;
      const artwork = JSON.stringify([markerType, markerImage, kind, symbol, markerColor, color, reportUrgent]);
      icon.setImage(artwork, () => radius ? markerArtwork(properties, waypointColors) : pixel);
      const label = document.createElement("div");
      label.className = "terrain-marker-label";
      const caption = document.createElement("span");
      caption.textContent = text;
      label.append(caption);
      fragment.append(label);
      return {icon, label, caption, radius};
    });
    labels.replaceChildren(fragment);
    for (const marker of markers) marker.width = marker.caption.offsetWidth + 4;
    scene.requestRender();
  }
  const refresh = () => { void update().catch(() => { /* The 2D style may be rebuilding. */ }); };
  const onSource = event => { if (event.sourceId === sourceId || drawingSources.includes(event.sourceId)) refresh(); };
  map.on("sourcedata", onSource);
  refresh();
  return {
    update: refresh,
    setPlaces(features) { placeMarkers = features; refresh(); },
    close() { ++generation; stopLayout(); map.off("sourcedata", onSource); labels.remove(); },
  };
}
