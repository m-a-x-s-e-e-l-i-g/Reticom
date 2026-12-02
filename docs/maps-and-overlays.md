# 3D maps, shared overlays and map tools

[Compare the four base maps in the field guide](../README.md#choose-your-map).

## Open the 3D map

1. Open **Map layers → Data source settings → Google 3D Tiles**. Save a billing-enabled key for the Map Tiles API from a project eligible for Photorealistic 3D Tiles. An approved team host can also provide access. [Google Cloud key setup](https://developers.google.com/maps/documentation/tile/get-api-key) · [EEA availability](https://developers.google.com/maps/comms/eea/map-tiles)
2. Select **3D** on the map. The viewer opens at the current map position. It displays team markers, operator positions, routes, and enabled places and infrastructure.
3. Use **Follow operator** to keep an operator in view, or **Go to current position** to recenter on your own fix.
4. On a team map, open the radial menu to report from the terrain, or select **Add waypoint**, line up the crosshair, and choose **Place here**.
5. Select **Back to map** to return to the 2D view at the area you explored.

## Share KML and KMZ files

1. On the host, open **Map layers → Shared map files → Add KML or KMZ files** and select one or more files.
2. Approved members can open **Shared map files** on their devices and check the overlays they want to see. The host's library is available across teams hosted by that installation. Each device saves its own visibility selections.
3. On the host, use **Remove** and then **Confirm remove** beside a file to remove it from the shared library.

Reticom imports points, lines, polygon geometry and supported ground-overlay images embedded in KMZ archives. External network links and image URLs are skipped. Each upload can be up to 32 MiB. Individual embedded images and converted layers have additional size limits.

## Inspect a location and move a marker

- Right-click the map in Command or long-press in Field and select **Location info**. The panel shows the distance from your available position and offers **Copy GPS**, **Copy MGRS**, and **Open Google Maps**.
- Select an editable marker and choose **Move point**. Pan the map under the crosshair, check the coordinates and choose **Save position**. The marker keeps its identity and its previous points appear as a trail.

<p>
  <img src="screenshots/field-location-info.png" width="43%" alt="Field Location info showing distance, GPS and MGRS with copy buttons">
  <img src="screenshots/field-move-point.png" width="43%" alt="Field's Move point tool with a crosshair, coordinates and Save position">
</p>

## Download a map for offline use

Frame the area in a hiking map, then open **User settings → Offline maps & routes → Download current view**. The download includes the more detailed vector tiles for the area and common label glyphs. Offline routing uses separate [routing packs](offline-navigation.md).
