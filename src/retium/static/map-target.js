import {locationTime, positionUpdateLabel} from "./location-filter.js?v=20261130-1";

export function mapTargetCapabilities({role, kind, markerType, senderHash, localIdentityHash}) {
  const waypoint = kind === "marker" && markerType === "waypoint";
  const operator = kind === "operator";
  const peer = operator && Boolean(senderHash) && senderHash !== localIdentityHash;
  const navigate = role === "field" && (waypoint || operator) || role === "gateway" && peer;
  return {
    navigate,
    follow: peer,
    privateChat: role === "field" && peer,
    targetKind: operator ? "operator" : "waypoint",
  };
}

export function latestOperatorMapTarget(locations, senderHash) {
  const position = (locations || []).find((event) => (
    event?.type === "position.updated"
      && (event.network?.sender_hash || event.callsign) === senderHash
      && Number.isFinite(event.lon)
      && Number.isFinite(event.lat)
  ));
  if (!position) return null;
  return {
    target: [position.lon, position.lat],
    label: position.callsign || "Operator",
    observedAt: locationTime(position),
  };
}

export function mapClickTarget(features) {
  const first = features[0];
  if (!String(first?.properties?.kind).startsWith("shared-navigation-")) return first;
  return features.find(feature => feature.properties?.kind === "operator") || first;
}

export function createOperatorMapFocus(map, popup, button, position, senderHash, initialTarget) {
  let target = initialTarget, following = false;
  function center() {
    if (!following) return;
    const current = map.getCenter();
    const [lon, lat] = target;
    const lng = lon + 360 * Math.round((current.lng - lon) / 360);
    if (Math.abs(lng - current.lng) > 1e-8 || Math.abs(lat - current.lat) > 1e-8) map.jumpTo({center: [lng, lat]});
  }
  function setFollowing(value) {
    following = value;
    button.textContent = value ? "Pause follow" : "Follow";
    if (value) center();
  }
  const pause = () => setFollowing(false);
  button.addEventListener("click", () => setFollowing(!following));
  map.on("dragstart", pause);
  map.on("moveend", center);
  popup.once("close", () => {
    map.off("dragstart", pause);
    map.off("moveend", center);
  });
  return {
    get following() { return following; },
    get target() { return target; },
    update(locations) {
      const latest = latestOperatorMapTarget(locations, senderHash);
      if (!latest) return;
      if (target[0] !== latest.target[0] || target[1] !== latest.target[1]) {
        target = latest.target;
        popup.setLngLat(target);
      }
      position.textContent = positionUpdateLabel(latest.observedAt);
      if (!map.isMoving()) center();
    },
  };
}
