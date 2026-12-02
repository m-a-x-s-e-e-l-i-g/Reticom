// Use the existing close controls so Back and a tap run the same cleanup.
const closeSelectors = [
  "dialog[open] .cesium-credit-lightbox-close",
  "dialog[open] .map-draw-controls:not(.hidden) [data-cancel-map-drawing]",
  "dialog[open] .map-text-composer:not(.hidden) [data-cancel-map-text]",
  "dialog[open] .map-location-info:not(.hidden) [data-location-close]",
  "dialog[open] .map-report-composer:not(.hidden) [data-report-cancel]",
  "dialog[open] .map-marker-palette:not(.hidden) [data-close-map-radial]",
  "dialog[open] .terrain-report-wheel:not(.hidden) [data-close-map-radial]",
  "dialog[open] [data-back]",
  "#membershipPanel #closeMembership",
  "#continuityPanel #closeContinuity",
  "#adminSettingsPanel #closeAdminSettings",
  "#userSettingsPanel #closeUserSettings",
  "#connectivityPanel #closeConnectivity",
  "#intelPacksPanel [data-intel-close]",
  "#mapSearch.is-open .map-search-toggle",
  "#qrScanner #stopQr",
  "#privateChatPanel #closePrivateChat",
  ".point-move-panel [data-cancel]",
  "#fieldMapPage [data-traffic-close]",
  "#fieldMapPage .maplibregl-popup-close-button",
];

export function createFieldBack(doc, navigate, closeMapTools) {
  const history = [];
  const currentPage = () => doc.querySelector('[data-field-page][aria-current="page"]')?.dataset.fieldPage || "map";
  return {
    visit(page) {
      const previous = currentPage();
      if (page === previous) return;
      history.push(previous);
      navigate(page);
    },
    goBack() {
      for (const selector of closeSelectors) {
        const button = doc.querySelector(selector);
        if (!button?.getClientRects().length) continue;
        if (!button.disabled) button.click();
        return true;
      }
      if (closeMapTools()) return true;
      if (!doc.body.classList.contains("field-comms-only") && doc.getElementById("fieldView").getClientRects().length) {
        const page = history.pop();
        if (page || currentPage() !== "map") {
          navigate(page || "map");
          return true;
        }
      }
      return false;
    },
  };
}
