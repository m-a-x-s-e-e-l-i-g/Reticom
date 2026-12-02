// Local report pictograms. Only the unknown-identity frame encodes affiliation.
const reportGlyphs = {
  casualty: { // A person lying on a stretcher.
    mark: "M5 22h26M8 22l-2 4m22-4 2 4M13 18h10l4 2M8 16a2 2 0 1 0 4 0a2 2 0 1 0-4 0",
  },
  medevac: { // A pickup request: a cross with an outgoing arrow.
    mark: "M8 19h10m-5-5v10M19 18l8-8m-7 0h7v7",
  },
  "evac-point": {
    mark: "M18 28s8-8 8-14a8 8 0 1 0-16 0c0 6 8 14 8 14z M16 14a2 2 0 1 0 4 0a2 2 0 1 0-4 0",
  },
  "medical-point": {
    mark: "M9 15l9-7 9 7v12H9z M14 20h8m-4-4v8",
  },
  contact: { // Four-lobed unknown frame, never a hostile diamond.
    frame: "M10 10C10 0 26 0 26 10C36 10 36 26 26 26C26 36 10 36 10 26C0 26 0 10 10 10Z",
    mark: "M14 14c0-5 9-5 9 0 0 4-5 4-5 8m0 4v.2",
  },
};
export const UNIT_MARKER_TYPES = ["car", "tank", "helicopter", "airplane"];

export function markerImageName(type) {
  return Object.hasOwn(reportGlyphs, type) || UNIT_MARKER_TYPES.includes(type) ? `reticom-${type}` : "";
}

export const markerSymbolLayout = {
  "icon-image": ["coalesce", ["get", "markerImage"], ""],
  "icon-allow-overlap": true,
  "icon-ignore-placement": true,
  "text-field": ["case", ["has", "markerImage"], "", ["coalesce", ["get", "symbol"], ""]],
};

function unitMarkerCanvas(type) {
  const size = 72;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  context.scale(2, 2);
  context.lineWidth = 1.8;
  context.lineCap = "round";
  context.lineJoin = "round";
  context.strokeStyle = "#d1d0bf";
  context.fillStyle = "#111711";
  context.beginPath();
  context.arc(18, 18, 16, 0, Math.PI * 2);
  context.fill();
  context.strokeStyle = "#a48d61";
  context.stroke();
  context.strokeStyle = "#d1d0bf";
  context.fillStyle = "#d1d0bf";
  if (type === "car") {
    context.beginPath();
    context.moveTo(6, 22); context.lineTo(8, 16); context.lineTo(13, 13); context.lineTo(24, 13); context.lineTo(29, 18); context.lineTo(30, 22); context.closePath();
    context.stroke();
    context.beginPath(); context.arc(11, 23, 2.2, 0, Math.PI * 2); context.arc(26, 23, 2.2, 0, Math.PI * 2); context.fill();
  } else if (type === "tank") {
    context.strokeRect(6, 19, 24, 8);
    context.strokeRect(11, 14, 12, 5);
    context.beginPath(); context.moveTo(23, 16); context.lineTo(31, 13); context.stroke();
    context.beginPath(); context.moveTo(10, 23); context.lineTo(26, 23); context.stroke();
  } else if (type === "helicopter") {
    context.beginPath(); context.ellipse(15, 19, 7, 4.5, 0, 0, Math.PI * 2); context.stroke();
    context.beginPath(); context.moveTo(22, 18); context.lineTo(30, 14); context.lineTo(31, 18); context.moveTo(8, 12); context.lineTo(24, 12); context.moveTo(16, 12); context.lineTo(16, 9); context.moveTo(10, 26); context.lineTo(23, 26); context.stroke();
  } else {
    context.beginPath();
    context.moveTo(18, 5); context.lineTo(21, 15); context.lineTo(30, 20); context.lineTo(30, 23); context.lineTo(21, 21); context.lineTo(20, 29); context.lineTo(24, 32); context.lineTo(24, 34); context.lineTo(18, 32); context.lineTo(12, 34); context.lineTo(12, 32); context.lineTo(16, 29); context.lineTo(15, 21); context.lineTo(6, 23); context.lineTo(6, 20); context.lineTo(15, 15); context.closePath(); context.fill();
  }
  return canvas;
}

export function markerSymbolCanvas(type) {
  if (UNIT_MARKER_TYPES.includes(type)) return unitMarkerCanvas(type);
  if (!Object.hasOwn(reportGlyphs, type)) return null;
  const {frame, mark} = reportGlyphs[type];
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 72;
  const ctx = canvas.getContext("2d");
  ctx.scale(2, 2);
  ctx.lineWidth = 2;
  ctx.lineJoin = ctx.lineCap = "round";
  const outline = new Path2D(frame || "");
  if (!frame) outline.arc(18, 18, 15, 0, 2 * Math.PI);
  ctx.fillStyle = "#101510";
  ctx.strokeStyle = type === "contact" ? "#efcd6d" : "#e4e2d5";
  ctx.fill(outline);
  ctx.stroke(outline);
  ctx.lineWidth = 2.4;
  ctx.stroke(new Path2D(mark));
  return canvas;
}

export function addMarkerImages(map) {
  for (const type of [...Object.keys(reportGlyphs), ...UNIT_MARKER_TYPES]) {
    const id = markerImageName(type);
    if (map.hasImage(id)) continue;
    const canvas = markerSymbolCanvas(type);
    map.addImage(id, canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height), {pixelRatio: 2});
  }
}
