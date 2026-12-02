const endpoint = "/api/map-files";

function layerPrefix(id) { return `map-file-${id}`; }

function removeLayers(map, id) {
  const prefix = layerPrefix(id);
  for (const layer of [...(map.getStyle()?.layers || [])].reverse()) {
    if (layer.id.startsWith(`${prefix}-`)) map.removeLayer(layer.id);
  }
  for (const source of Object.keys(map.getStyle()?.sources || {})) {
    if (source === prefix || source.startsWith(`${prefix}-`)) map.removeSource(source);
  }
}

function addLayers(map, id, data, apiUrl) {
  const prefix = layerPrefix(id);
  if (map.getSource(prefix)) return;
  const before = map.getStyle()?.layers?.find(layer => /^(field-|verified-|all-team|shared-navigation)/.test(layer.id))?.id;
  for (const [index, overlay] of data.overlays.entries()) {
    const source = `${prefix}-image-${index}`;
    map.addSource(source, {type: "image", coordinates: overlay.coordinates,
      url: apiUrl(`${endpoint}/${id}/image/${overlay.asset}`)});
    map.addLayer({id: `${source}-raster`, type: "raster", source, paint: {"raster-opacity": .82}}, before);
  }
  map.addSource(prefix, {type: "geojson", data: {type: "FeatureCollection", features: data.features}});
  const paint = {
    fill: {"fill-color": "#7053b1", "fill-opacity": .22},
    line: {"line-color": "#9b78e1", "line-width": 3},
    circle: {"circle-color": "#9b78e1", "circle-radius": 6, "circle-stroke-color": "#211a2c", "circle-stroke-width": 1.5},
  };
  for (const [type, filter] of [["fill", ["==", ["geometry-type"], "Polygon"]],
    ["line", ["!=", ["geometry-type"], "Point"]], ["circle", ["==", ["geometry-type"], "Point"]]]) {
    map.addLayer({id: `${prefix}-${type}`, type, source: prefix, filter, paint: paint[type]}, before);
  }
}

export function createMapFiles(panel, fetchImpl, apiUrl, pausedInitially) {
  const section = document.createElement("details");
  section.className = "map-file-library";
  section.dataset.layerDetails = "";
  section.innerHTML = `<summary>Shared map files</summary>
    <div class="layer-options">
      <label data-file-manage hidden>Add KML or KMZ files<input type="file" accept=".kml,.kmz" multiple></label>
      <div data-file-list></div>
      <button type="button" class="secondary compact" data-file-more hidden>Load more</button>
      <small role="status" data-file-status></small>
    </div>`;
  panel.querySelector(".intel-packs-notice").before(section);
  const input = section.querySelector("input");
  const list = section.querySelector("[data-file-list]");
  const more = section.querySelector("[data-file-more]");
  const status = section.querySelector("[data-file-status]");
  const manage = section.querySelector("[data-file-manage]");
  const maps = new Map(), files = new Map(), loaded = new Map(), pending = new Map();
  let enabled = new Set(), library, next, paging = false, canManage = false, paused = pausedInitially;
  let session = new AbortController(), listing, lastRefresh = 0, armed;

  function remember() {
    if (!library) return;
    try { localStorage.setItem(`retium.map-files.${library}`, JSON.stringify([...enabled])); } catch {}
  }

  function remove(id) {
    loaded.delete(id);
    for (const map of maps.keys()) {
      maps.get(map).popup?.remove();
      removeLayers(map, id);
    }
  }

  function reset() {
    session.abort();
    session = new AbortController();
    for (const id of loaded.keys()) remove(id);
    enabled.clear();
    files.clear();
    pending.clear();
    library = next = listing = armed = undefined;
    paging = canManage = false;
    lastRefresh = 0;
    status.textContent = "";
    render();
  }

  async function request(url, options = {}) {
    const response = await fetchImpl(url, {cache: "no-store", signal: session.signal, ...options});
    if (response.ok) return response.status === 204 ? null : response.json();
    const body = await response.json().catch(() => ({}));
    throw Object.assign(new Error(body.detail || "Shared map files are unavailable"), {status: response.status});
  }

  function render() {
    manage.hidden = !canManage;
    more.hidden = !next;
    const fragment = document.createDocumentFragment();
    for (const file of files.values()) {
      const row = document.createElement("div");
      row.className = "map-file-row";
      const label = document.createElement("label");
      const toggle = document.createElement("input");
      toggle.type = "checkbox";
      toggle.dataset.file = file.id;
      toggle.checked = enabled.has(file.id);
      label.append(toggle, file.name);
      row.append(label);
      if (canManage) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "text-button";
        button.dataset.remove = file.id;
        button.textContent = armed === file.id ? "Confirm remove" : "Remove";
        button.setAttribute("aria-label", `${button.textContent} ${file.name}`);
        row.append(button);
      }
      fragment.append(row);
    }
    list.replaceChildren(fragment);
  }

  async function load(id) {
    if (paused || !library || pending.has(id) || loaded.has(id)) return;
    const signal = session.signal;
    const job = request(`${endpoint}/${id}`);
    pending.set(id, job);
    try {
      const data = await job;
      if (signal.aborted || !enabled.has(id)) return;
      loaded.set(id, data);
      for (const map of maps.keys()) {
        if (map.getStyle()?.layers) addLayers(map, id, data, apiUrl);
      }
    } catch (error) {
      if (signal.aborted) return;
      if (error.status === 404) files.delete(id);
      enabled.delete(id);
      remove(id);
      remember();
      render();
      status.textContent = error.message;
    } finally {
      if (pending.get(id) === job) pending.delete(id);
    }
  }

  async function refresh(after = "") {
    if (paused || listing) return;
    const signal = session.signal;
    const job = request(after ? `${endpoint}?after=${after}` : endpoint);
    listing = job;
    lastRefresh = Date.now();
    try {
      const data = await job;
      if (signal.aborted) return;
      if (data.library !== library) {
        for (const id of loaded.keys()) remove(id);
        files.clear();
        library = data.library;
        paging = false;
        enabled = new Set();
        try {
          const saved = JSON.parse(localStorage.getItem(`retium.map-files.${library}`) || "[]");
          enabled = new Set(saved.filter(id => /^[a-f0-9]{64}$/.test(id)));
        } catch {}
      }
      canManage = data.can_manage;
      // Reconcile just the refreshed page. Keep rows from other pages available.
      if (!after) {
        const edge = data.files.at(-1)?.id;
        const present = new Set(data.files.map(file => file.id));
        for (const id of files.keys()) if ((!data.next || id <= edge) && !present.has(id)) {
          files.delete(id);
          enabled.delete(id);
          remove(id);
        }
      }
      for (const file of data.files) files.set(file.id, file);
      if (after || !paging) next = data.next;
      if (after) paging = true;
      render();
      status.textContent = files.size ? "" : "No shared map files";
      for (const id of enabled) void load(id);
    } catch (error) {
      if (signal.aborted) return;
      if (error.status === 403) reset();
      status.textContent = error.message;
    } finally {
      if (listing === job) listing = undefined;
    }
  }

  section.addEventListener("toggle", () => {
    if (section.open) { paging = false; void refresh(); }
  });
  more.onclick = () => { if (next) void refresh(next); };
  list.addEventListener("change", event => {
    const id = event.target.dataset.file;
    if (!files.has(id)) return;
    if (event.target.checked) { enabled.add(id); void load(id); }
    else { enabled.delete(id); remove(id); }
    remember();
  });
  list.addEventListener("click", async event => {
    const id = event.target.closest("[data-remove]")?.dataset.remove;
    if (!id || !canManage) return;
    if (armed !== id) { armed = id; render(); list.querySelector(`[data-remove="${id}"]`)?.focus(); return; }
    armed = undefined;
    const signal = session.signal;
    try {
      await request(`${endpoint}/${id}`, {method: "DELETE"});
      if (signal.aborted) return;
      files.delete(id);
      enabled.delete(id);
      remove(id);
      remember();
      render();
    } catch (error) { if (!signal.aborted) status.textContent = error.message; }
  });
  input.addEventListener("change", async () => {
    if (!canManage || !input.files.length) return;
    const selected = [...input.files];
    const signal = session.signal;
    input.disabled = true;
    const notes = [];
    for (const file of selected) {
      if (signal.aborted) break;
      status.textContent = `Importing ${file.name}…`;
      try {
        const saved = await request(`${endpoint}?name=${encodeURIComponent(file.name)}`, {method: "POST", body: file});
        if (signal.aborted) break;
        files.set(saved.id, saved);
        enabled.add(saved.id);
        void load(saved.id);
        if (saved.skipped) notes.push(`${file.name}: ${saved.skipped} unsupported or external items skipped`);
      } catch (error) { if (!signal.aborted) notes.push(`${file.name}: ${error.message}`); }
    }
    input.value = "";
    input.disabled = false;
    if (signal.aborted) return;
    remember();
    render();
    status.textContent = notes.join(" · ") || "Shared map files imported";
  });

  return {
    attach(map, Popup) {
      const context = {};
      maps.set(map, context);
      map.on("style.load", () => { for (const [id, data] of loaded) addLayers(map, id, data, apiUrl); });
      map.on("remove", () => maps.delete(map));
      map.on("click", event => {
        const layers = (map.getStyle()?.layers || []).filter(layer => layer.id.startsWith("map-file-") && layer.type !== "raster");
        if (!layers.length) return;
        const feature = map.queryRenderedFeatures(event.point, {layers: layers.map(layer => layer.id)})[0];
        const text = feature && [feature.properties.name, feature.properties.description].filter(Boolean).join("\n");
        if (!text || !Popup) return;
        context.popup?.remove();
        context.popup = new Popup({focusAfterOpen: false}).setLngLat(event.lngLat).setText(text).addTo(map);
      });
      for (const [id, data] of loaded) if (map.getStyle()?.layers) addLayers(map, id, data, apiUrl);
      if (!library) void refresh();
    },
    accessChanged() { reset(); if (maps.size || section.open) void refresh(); },
    refreshIfOpen() { if (section.open && !panel.classList.contains("hidden") && Date.now() - lastRefresh > 30000) void refresh(); },
    setPaused(value) { paused = value; if (paused) reset(); else if (maps.size) void refresh(); },
  };
}
