const GPS_PAIR = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(?:,\s*|\s+)([+-]?(?:\d+(?:\.\d*)?|\.\d+))$/;
const MGRS_REFERENCE = /^(?:\d{1,2}[C-HJ-NP-X]|[ABYZ])[A-HJ-NP-Z]{2}(?:\d{2}){1,5}$/;

export async function searchMap(query, {fetch, loadMgrs, signal}) {
  const gps = GPS_PAIR.exec(query);
  const grid = query.replace(/\s+/g, "").toUpperCase();
  let coordinates;
  if (gps) coordinates = [Number(gps[2]), Number(gps[1])];
  else if (MGRS_REFERENCE.test(grid)) {
    try {
      coordinates = (await loadMgrs()).toPoint(grid);
    } catch {
      throw new Error("Check the MGRS reference and try again.");
    }
  }
  if (coordinates) {
    if (!(Math.abs(coordinates[0]) <= 180 && Math.abs(coordinates[1]) <= 90)) {
      throw new Error("Enter valid latitude and longitude.");
    }
    return {coordinate: {name: query, coordinates, zoom: 16}};
  }
  const response = await fetch("/api/map/search?" + new URLSearchParams({q: query}), {signal, cache: "no-store"});
  if (!response.ok) throw new Error("Place search is unavailable. Try again shortly.");
  return await response.json();
}

export function initMapSearch(root, {mobile, fetch, loadMgrs, showPlace}) {
  root.classList.toggle("map-search-mobile", mobile);
  const toggle = root.querySelector(".map-search-toggle");
  const form = root.querySelector("form"), input = form.querySelector("input");
  const feedback = root.querySelector(".map-search-feedback"), status = feedback.querySelector("p");
  const list = feedback.querySelector("ul"), credit = feedback.querySelector("a");
  let request;

  function reset() {
    request?.abort();
    request = null;
    feedback.hidden = true;
    list.replaceChildren();
    credit.hidden = true;
  }

  function close() {
    reset();
    root.classList.remove("is-open");
    toggle.setAttribute("aria-expanded", "false");
    toggle.setAttribute("aria-label", "Search map");
  }

  async function choose(place, signal) {
    await showPlace(place, signal);
    if (signal.aborted) return;
    input.value = place.name;
    input.blur();
    close();
  }

  function showStatus(message) {
    feedback.hidden = false;
    status.textContent = message;
  }

  toggle.addEventListener("click", () => {
    if (root.classList.contains("is-open")) return close();
    root.classList.add("is-open");
    toggle.setAttribute("aria-expanded", "true");
    toggle.setAttribute("aria-label", "Close map search");
    input.focus();
  });
  input.addEventListener("input", reset);
  root.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    close();
    if (mobile) toggle.focus();
    else input.focus();
  });
  root.ownerDocument.addEventListener("pointerdown", event => {
    if (!root.contains(event.target)) close();
  });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    reset();
    const query = input.value.trim();
    if (query.length < 2) return showStatus("Enter a place, address or coordinates.");
    request = new AbortController();
    const {signal} = request;
    showStatus("Searching…");
    try {
      const {coordinate, results} = await searchMap(query, {fetch, loadMgrs, signal});
      if (signal.aborted) return;
      if (coordinate) return await choose(coordinate, signal);
      showStatus(results.length ? "" : "No places found.");
      credit.hidden = !results.length;
      for (const place of results) {
        const item = list.ownerDocument.createElement("li");
        const button = list.ownerDocument.createElement("button");
        button.type = "button";
        button.textContent = place.name;
        if (place.detail) {
          const detail = list.ownerDocument.createElement("small");
          detail.textContent = place.detail;
          button.append(detail);
        }
        button.addEventListener("click", async () => {
          try { await choose(place, signal); }
          catch (error) { if (!signal.aborted) showStatus(error.message); }
        });
        item.append(button);
        list.append(item);
      }
    } catch (error) {
      if (!signal.aborted) showStatus(error.message);
    }
  });
  return {close};
}
