import {drawingPattern} from "./map-drawings.js?v=20261202-13";

const validLine = line => line.length >= 2 && line.every(([lon, lat]) =>
  Number.isFinite(lon) && Number.isFinite(lat) && Math.abs(lat) <= 90);

export function mapPaths(sourceId, data) {
  return (data?.features || []).flatMap(({geometry, properties = {}}) => {
    const shared = properties.kind === "shared-navigation-route";
    if (sourceId === "all-teams" && !shared && !["track", "marker-trail"].includes(properties.kind)) return [];
    const drawing = properties.drawingType;
    const lines = geometry?.type === "LineString" ? [geometry.coordinates]
      : geometry?.type === "MultiLineString" || (drawing === "area" && geometry?.type === "Polygon") ? geometry.coordinates : [];
    const local = sourceId === "field-navigation";
    const color = local ? "#e1c978" : properties.color || "#a3b580";
    const width = local ? (properties.mode === "route" ? 6 : 4) : shared ? 4 : 3;
    const opacity = local ? 1 : shared ? properties.opacity ?? 0.9 : drawing ? 0.95 : 0.75;
    return lines.filter(validLine)
      .map(line => ({coordinates: line.map(([lon, lat]) => [lon, lat]), color, width, opacity}));
  });
}

export function mapAreas(data) {
  return (data?.features || []).flatMap(({geometry, properties = {}}) => {
    if (geometry?.type !== "Polygon" || properties.drawingType !== "area" ||
        !["solid", "lines", "crosses"].includes(properties.fillStyle)) return [];
    const [ring] = geometry.coordinates;
    if (!ring || ring.length < 4 || !validLine(ring)) return [];
    return [{ring, color: properties.color || "#b8a16d", fill: properties.fillStyle}];
  });
}

function groundArea(C, scene, {ring, color, fill}) {
  const cssColor = C.Color.fromCssColorString(color) || C.Color.WHITE;
  let appearance = new C.PerInstanceColorAppearance({flat: true});
  if (fill !== "solid" && C.GroundPrimitive.supportsMaterials(scene)) {
    const tile = drawingPattern(cssColor.toCssHexString(), fill);
    const image = document.createElement("canvas");
    image.width = tile.width;
    image.height = tile.height;
    image.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(tile.data), tile.width, tile.height), 0, 0);
    appearance = new C.MaterialAppearance({
      flat: true,
      material: C.Material.fromType("Image", {image, repeat: new C.Cartesian2(8, 8)}),
    });
  }
  return new C.GroundPrimitive({
    geometryInstances: polygonInstance(C, {ring, color, opacity: .23}, appearance.vertexFormat),
    appearance, allowPicking: false, classificationType: C.ClassificationType.CESIUM_3D_TILE,
  });
}

function polygonInstance(C, {ring, holes = [], color, opacity}, vertexFormat) {
  const positions = line => C.Cartesian3.fromDegreesArray(line.slice(0, -1).flat());
  return new C.GeometryInstance({
    geometry: new C.PolygonGeometry({
      polygonHierarchy: new C.PolygonHierarchy(positions(ring), holes.map(hole => new C.PolygonHierarchy(positions(hole)))),
      vertexFormat,
    }),
    attributes: {color: C.ColorGeometryInstanceAttribute.fromColor((C.Color.fromCssColorString(color) || C.Color.WHITE).withAlpha(opacity))},
  });
}

export function terrainGeometry(C, scene) {
  let signature, primitives = [];
  return (paths, areas) => {
    const next = JSON.stringify([paths, areas]);
    if (signature === next) return;
    for (const primitive of primitives) scene.groundPrimitives.remove(primitive);
    primitives = areas.filter(area => area.fill !== "solid").map(area => scene.groundPrimitives.add(groundArea(C, scene, area)));
    const solids = areas.filter(area => area.fill === "solid");
    if (solids.length) {
      const appearance = new C.PerInstanceColorAppearance({flat: true});
      primitives.push(scene.groundPrimitives.add(new C.GroundPrimitive({
        geometryInstances: solids.map(area => polygonInstance(C, {...area, opacity: area.opacity ?? .23}, appearance.vertexFormat)),
        appearance, allowPicking: false, classificationType: C.ClassificationType.CESIUM_3D_TILE,
      })));
    }
    if (paths.length) primitives.push(scene.groundPrimitives.add(new C.GroundPolylinePrimitive({
      classificationType: C.ClassificationType.CESIUM_3D_TILE,
      allowPicking: false,
      appearance: new C.PolylineColorAppearance(),
      geometryInstances: paths.map(({coordinates, color, width, opacity}) => new C.GeometryInstance({
        geometry: new C.GroundPolylineGeometry({positions: C.Cartesian3.fromDegreesArray(coordinates.flat()), width}),
        attributes: {color: C.ColorGeometryInstanceAttribute.fromColor(
          (C.Color.fromCssColorString(color) || C.Color.WHITE).withAlpha(opacity),
        )},
      })),
    })));
    signature = next;
    scene.requestRender();
  };
}

export function bindMapPaths(C, scene, map, sourceIds) {
  let closed = false;
  const sources = new Map(sourceIds.map(id => [id, {revision: 0, render: terrainGeometry(C, scene)}]));
  async function update(id) {
    const state = sources.get(id);
    const revision = ++state.revision;
    const data = await map.getSource(id)?.getData();
    if (closed || revision !== state.revision) return;
    state.render(mapPaths(id, data), mapAreas(data));
  }
  const refresh = id => { void update(id).catch(() => { /* The 2D style may be rebuilding. */ }); };
  const onSource = event => { if (sources.has(event.sourceId)) refresh(event.sourceId); };
  map.on("sourcedata", onSource);
  sourceIds.forEach(refresh);
  return () => { closed = true; map.off("sourcedata", onSource); };
}
