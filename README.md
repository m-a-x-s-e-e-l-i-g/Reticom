# RETICOM

**Team maps and push-to-talk for field exercises.** Run Field on Android and Command at the command post on Windows. Your team hosts its own data and brings its own network.

Try the [interactive demo on reticom.app](https://reticom.app/). Explore a harbour map and see how a field phone delivers queued updates when its connection returns.

[Download Field and Command](https://github.com/m-a-x-s-e-e-l-i-g/Reticom/releases/latest) · [Bring your own network](#bring-your-own-network) · [Browse map layers](#map-layers) · [See the maps](#choose-your-map) · [Run a first exercise](#run-a-first-exercise)

![Command with operator positions, a rendezvous point and team comms over Valletta](docs/screenshots/command-team-workspace.png)

*Harbour Survey exercise. The screenshots use demo operators, messages and positions.*

## Bring your own network

**Reticom works without a central server or cloud account.** A Command laptop or Field phone runs your team, approves members, and keeps the team's map, messages and recordings. Reticulum carries signed team updates over encrypted links between members and the host.

```mermaid
flowchart LR
    field["Approved Field phones"] <--> network["Reticulum over your links"]
    network <--> host["Your Command or Field team host"]
```

- Use **local Wi-Fi or Ethernet** on site, even without Internet access. Nearby Field phones can use Bluetooth fallback when a Field phone is hosting and the devices support it.
- Connect teams at different sites through **a Reticulum TCP node** you run or a community node you trust. A transport node forwards traffic. Your team host handles membership and keeps the shared history.
- Use a **configured RNode over LoRa** for a radio link. Live push-to-talk depends on the capacity of the link. [Reticulum hardware and network options](https://reticulum.network/hardware.html)

Downloaded maps and local GPS work offline. Satellite imagery and public live layers need Internet access. [Network setup and delivery](docs/technical-reference.md#how-team-connectivity-works) · [Team continuity](docs/team-continuity.md)

## Map layers

Open **Layers** in Command or the stacked-layers button in Field. Expand a group to see its layers and filters. **Active only** shows what's already on.

| Group | Available layers |
| --- | --- |
| **Traffic & transport** | **Live aircraft** with a **Gliders & drones** sublayer, **Live boats & ships**, and **Public transport** with sublayers for **Available taxis**, **Parked shared bicycles**, and **Parked shared e-scooters**. |
| **Terrain & map** | **Contour lines**, **National LiDAR elevation**, **Global bathymetry**, and **Night lights** from historical satellite imagery. |
| **Alerts & disruptions** | **Road closures & disruptions**, **International NOTAMs** for aviation notices, **Disaster alerts**, and **Satellite heat detections** from NASA FIRMS. |
| **Places & infrastructure** | **Military areas, airstrips & police**, based on publicly mapped features. |

![Command's Map layers panel showing the base map picker, layer groups, shared overlays, and data source settings](docs/screenshots/command-intel-packs.png)

Your team markers, routes and movement trails sit alongside the MGRS grid and any KML or KMZ files shared by the host. Public layer coverage varies by region and zoom. Layers such as NOTAMs and NASA FIRMS need provider access from your device or the team host. [Layer sources and coverage](docs/intel-providers.md) · [Shared map files](docs/maps-and-overlays.md#share-kml-and-kmz-files)

## Run a first exercise

1. **Set up the team.** Open Command, create a team and show its join QR code. Scan it in Field and approve each operator as they check in.
2. **Brief from the map.** Drop a waypoint for the rendezvous (RV), mark a checkpoint and share any KML or KMZ overlays you want the team to see. Download the area and an offline routing pack before heading out if you expect patchy coverage.
3. **Check in on the move.** Hold PTT for a quick voice update, or message the team from the feed. Tap a teammate to see when their position was last reported.
4. **Rendezvous and regroup.** Choose **Direct Line**, **Walking Route** or **Driving Route**. Choose **Follow** if you want the map to stay centered on a teammate as their position updates. Drag the map to pause it.

[Team setup and approvals](docs/team-membership.md) · [Operator navigation and shared routes](docs/shared-navigation.md) · [Offline route packs](docs/offline-navigation.md)

## Choose your map

The same stretch of Valletta in four views. Switch base maps from **Layers** as the exercise moves from briefing to ground work.

| Daylight hiking | Hiking (dark) |
| --- | --- |
| [![Daylight hiking view of Valletta with team markers](docs/screenshots/map-daylight.png)](docs/screenshots/map-daylight.png) | [![Dark hiking view of the same area with team markers](docs/screenshots/map-night.png)](docs/screenshots/map-night.png) |
| Use the light map for a daylight brief, with streets, paths and terrain layers available. | Switch to the dark map when you want a dimmer screen. Both hiking maps support offline downloads. |

| Satellite | Satellite hybrid |
| --- | --- |
| [![Satellite imagery of Valletta and the harbour with team markers](docs/screenshots/map-satellite.png)](docs/screenshots/map-satellite.png) | [![Satellite hybrid view of Valletta with roads and place names over the imagery](docs/screenshots/map-satellite-hybrid.png)](docs/screenshots/map-satellite-hybrid.png) |
| Identify a building, coastline or landmark from overhead imagery. | Keep that imagery and add roads, names and places to help orient the team. |

You can also open **3D** with a Google Map Tiles API key. Tilt the view to look at the terrain and buildings, see team markers and routes, and drop a waypoint from the 3D view. [Set up 3D and import overlays](docs/maps-and-overlays.md)

## Out with the team

<p>
  <img src="docs/screenshots/field-map-actions.png" width="31%" alt="Field radial menu open with waypoint, draw and location actions">
  <img src="docs/screenshots/field-operator-navigation.png" width="31%" alt="Field operator menu with three route options and Follow">
  <img src="docs/screenshots/field-radio-mode.png" width="31%" alt="Field in Comms-only mode showing the Intel feed and push-to-talk">
</p>

- **Get a grid.** Long-press the map for quick actions. Open **Location info** to copy GPS or MGRS, check the distance from your fix, or open the point in Google Maps.
- **Mark the right spot.** Add a waypoint, note, area or drawing. Use **Move point** to line up the crosshair for a more precise position. The marker keeps a trail of its previous locations.
- **Call in a hazard.** With local speech interpretation enabled, “Road blocked 200 metres east” can create a map report using the speaker’s recent position. [Set up voice reports](docs/speech-markers.md)
- **Keep the radio handy.** The battery button switches Field to **Comms-only**. The Intel feed and PTT stay available while the map and continuous position sharing pause. Field can include your latest position when you send a message or transmit.

[Map and marker tools](docs/maps-and-overlays.md#inspect-a-location-and-move-a-marker) · [Voice and transcripts](docs/transcription.md)

## At the command post

Keep the map between **Ops** and **Comms**, move the panels where you want them, or switch to **Map only** for a briefing. Open **All Teams** when you need an overview across exercises. Individual team maps keep their own history, shared routes and settings.

Select a traffic marker to see where and when it was reported. Details and Follow depend on what the provider supplies. [Command workspace](docs/command-workspace.md) · [Traffic and transport layers](docs/live-traffic.md)

![Command displaying a taxi's report time, vehicle details, Follow and Navigate controls](docs/screenshots/command-taxi-details.png)

*Sample public taxi report. Reports from public feeds appear separately from team messages and positions.*

## When the link drops

Downloaded maps and your own GPS stay available. Reticom keeps unsent messages and map updates on the device and retries them when it finds a path to the host. PTT can fall back to a recorded clip if live voice drops. Nearby Field phones can use Bluetooth fallback when supported and allowed on the devices.

[Team continuity](docs/team-continuity.md) · [Transport setup, delivery and privacy](docs/technical-reference.md#how-team-connectivity-works)

## Run it locally

[Windows and Docker setup](docs/technical-reference.md#run-it-locally) · [Build Field and Command](docs/technical-reference.md#build-the-apps) · [Source layout, tests and releases](docs/technical-reference.md#development) · [Reticom and ATAK](docs/technical-reference.md#reticom-and-atak)

## License

Copyright © 2026 [m-a-x-s-e-e-l-i-g](https://github.com/m-a-x-s-e-e-l-i-g). Reticom is licensed under [CC BY-NC-ND 4.0](LICENSE). [Third-party components and prototype limits](docs/technical-reference.md#status-and-license)
