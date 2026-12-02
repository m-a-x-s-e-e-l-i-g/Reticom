export function markerTrail(event) {
  const prior = event.position_view?.trail;
  if (event.type !== "marker.created" || !Array.isArray(prior) || !prior.length) return null;
  const coordinates = [];
  for (const point of [...prior, [event.lon, event.lat]]) {
    if (!Array.isArray(point) || point.length !== 2 || !point.every(Number.isFinite)) return null;
    const [lon, lat] = point;
    const last = coordinates.at(-1);
    // Keep an edit across the dateline on the short side of the map.
    const x = last ? lon + 360 * Math.round((last[0] - lon) / 360) : lon;
    if (!last || last[0] !== x || last[1] !== lat) coordinates.push([x, lat]);
  }
  return coordinates.length > 1 ? {type: "LineString", coordinates} : null;
}

export function markerTrailLayer(id, source) {
  return {id, source, type: "line", filter: ["==", ["get", "kind"], "marker-trail"],
    layout: {"line-cap": "round", "line-join": "round"},
    paint: {"line-color": ["coalesce", ["get", "color"], "#d2c49a"], "line-width": 2,
      "line-dasharray": [2, 2], "line-opacity": 0.75}};
}
