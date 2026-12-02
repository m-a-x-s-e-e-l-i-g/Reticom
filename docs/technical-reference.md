# Reticom technical reference

[Back to the field guide](../README.md)

## How team connectivity works

Reticom is transport-aware but transport-agnostic: the application creates the same signed events whether the available Reticulum path uses local Wi-Fi, Ethernet, an Internet-connected transport node or a configured radio bearer.

1. **Create or join**
   - A Command or Field node creates a team destination and becomes its owner/host.
   - Other devices locate it through a join code, QR code or recent Reticulum announce.
   - The owner verifies and approves each persistent device identity.

2. **Create locally first**
   - Text, audio metadata, map objects, tasks, routes and fixes are normalized and saved on the sending device.
   - Offline work receives a local/queued state instead of disappearing.

3. **Find any valid Reticulum path**
   - Same-LAN devices can discover paths through AutoInterface.
   - Nearby Field devices can connect over Bluetooth Low Energy without Wi-Fi or cellular reception.
   - Remote devices can route through configured/community TCP transports over 4G/5G or fixed Internet.
   - LoRa/RNode uses the same application events when a compatible `RNodeInterface` and reachable path are configured.
   - Reticulum chooses the path; the UI does not need a different workflow for every bearer.

4. **Authenticate and deliver**
   - The sender opens an identified, encrypted Reticulum Link/Channel to the team host.
   - The host validates membership, sender identity, signature, event type, shape and size.
   - Accepted events are stored in the verified SQLite feed and acknowledged.
   - The sender changes queued content to delivered/proven only after the relevant acknowledgement/proof.

5. **Catch up**
   - Recipients retrieve new team events, private mail, tasks, recordings and current mission state.
   - Partial mission snapshots are staged and never replace the last complete local picture.
   - A trusted backup host can replicate state asynchronously and serve approved members if the preferred host disappears.

What is required:

- A Reticulum path between each Field node and the active team host.
- An active Command or Field host for cross-device team exchange.
- Internet only for Internet transports, online routing, satellite imagery and enabled public-data providers.
- No VPN or Tailscale requirement.
- No central Reticom SaaS account or cloud database.
- No assumption that a community transport node is always available.

## Reticom and ATAK

Reticom is not an ATAK clone and is not CoT/TAK-server compatible. It is a smaller, opinionated alternative for teams that value Reticulum-native store-and-forward behavior, integrated voice and a simpler combined Field/Command workflow.

### Where Reticom can be the better fit

- **Built-in PTT and voice fallback**
  - Team and private PTT are core features.
  - Live voice falls back to reliable short clips within the same hold.
  - Local transcription and Android TTS are part of the workflow.
  - TAK's own product material says ATAK includes chat but does not include built-in voice; voice commonly comes from plugins or external radio systems.

- **Reticulum-native connectivity**
  - Persistent cryptographic identities and destinations are fundamental, not added by an account layer.
  - The same application events can move over LAN, Internet transports and Reticulum radio interfaces.
  - Local queueing, later delivery and explicit proofs are visible to the operator.
  - No TAK Server deployment is needed; the team still needs an active Reticom host.

- **Focused user experience**
  - One map-first Android workflow instead of a broad plugin platform.
  - One movable Windows Command canvas instead of a separate general-purpose toolkit.
  - Team comms, PTT, tasks, map editing, local AI and public context use one consistent interaction model.
  - Fewer configuration surfaces can mean faster onboarding for a small team with a defined mission.

- **Local-first AI and privacy boundaries**
  - Whisper transcription and Ollama interpretation run locally.
  - The language model never chooses raw coordinates.
  - Public providers receive only the minimum request relevant to their layer; team history and identities are not sent with those requests.

- **Honest degraded-state handling**
  - Queued work remains visible as queued.
  - Public feeds expose stale/partial/uncovered states.
  - Failed landmark resolution creates no fake pin.
  - Mission snapshots apply only when complete and verified.

### Where ATAK/TAK is stronger

- A much larger, mature ecosystem of official and mission-specific plugins.
- Broad Cursor-on-Target interoperability with existing TAK deployments.
- Established TAK Server federation, data packages and enterprise deployment patterns.
- More platform variants, including ATAK, WinTAK, TAKX, iTAK, WebTAK and specialist clients.
- Richer integrations for video, sensors, radios and established operational systems.
- A far larger installed base, training ecosystem and organizational support footprint.
- Better fit when interoperability with an existing TAK network is mandatory.

The practical choice:

- Choose **Reticom** for a compact Reticulum-native stack, integrated voice, local-first operation and a deliberately narrow Field/Command experience.
- Choose **ATAK/TAK** when CoT interoperability, plugin breadth, video/sensor integration, mature federation or existing TAK infrastructure matters more.
- Do not treat either product as certified for a mission merely because it can display a tactical map.

Comparison references: [official TAK overview](https://tak.gov/), [official TAK products and TAK Server description](https://tak.gov/products), and [official TAK communication/plugin overview](https://tak.gov/solutions/military).

## Technical details

### Networking, storage and trust

- Field and Command are independent nodes with separate persistent identities, Reticulum configuration and local databases.
- Windows development uses a real `TCPClientInterface → TCPServerInterface` carrier at `127.0.0.1:4242`; it does not shortcut events between the two HTTP UIs.
- Separate devices use AutoInterface on reachable Ethernet/Wi-Fi and configured TCP or radio paths beyond the LAN.
- Android includes a multi-region community bootstrap pool; **Advanced Network** accepts a trusted custom node.
- On Android 12 and later, Bluetooth fallback is on by default. Allow Nearby devices when Android asks and leave Bluetooth on. A Field phone hosting the team advertises while Reticom is running. A nearby phone discovers it automatically when the normal Reticulum connection is unavailable. Use the existing team join and approval flow for new members. The connection panel has a **Bluetooth fallback** control to turn the feature off.
- Network events expose verified sender identity, packet hash, delivery proof and receiving interface.
- Application deletions use signed tombstones.
- Command is a trusted mailbox/relay for offline recipients.
- Private text/PTT is displayed only to sender and addressed Field identity, but **Command can process its contents; this is not host-blind end-to-end encryption**.
- Public TCP entrypoints can observe IP addresses, timing and traffic volume, but not protected application payloads.
- The host stores provider credentials locally. With provider sharing enabled, approved members can request its Google 3D Tiles key. Map choices, TTS voices, transcription caches and downloaded maps stay device-local.
- The local HTTP/WebSocket control plane must remain loopback-bound or otherwise private; do not expose it directly to an untrusted network.

Current prototype limits:

- Community transport nodes can disappear without notice.
- Backup replication is asynchronous; the latest disconnected changes may be missing during takeover.
- The original owner is still required for new membership approvals.
- Formal group rekeying, managed key recovery and production deployment hardening remain outside this prototype.
- Bluetooth fallback supports one nearby Field phone per host at a time. It retries after a disconnect when the usual connection is unavailable.
- Satellite imagery is online-only.
- Reticom does not provide CoT/TAK interoperability, video streaming or the breadth of ATAK's plugin ecosystem.

### Audio and transcription

- Live team PTT uses an authenticated Channel and low-bitrate Opus/WebM fragments.
- If the live route disappears, the same hold falls back to reliable clips of up to **8 seconds**.
- Swiping cancels buffered recording or stops future live audio; already received audio cannot be recalled.
- Voice Focus uses RNNoise on outgoing live and recorded PTT. It defaults to on and can be turned off in **User settings → Voice messages**.
- Command runs `faster-whisper` locally and caches results by audio hash.
- Command defaults to English. Android uses a bundled multilingual model and detects the spoken language by default.
- Command can pass grounded structured references to a local Ollama model; speech audio and text do not go to a cloud model.

```powershell
$env:RETIUM_TRANSCRIPTION_LANGUAGE = "nl"   # Set Command to Dutch
$env:RETIUM_TRANSCRIPTION_LANGUAGE = "auto" # Enable language detection in Command
$env:RETIUM_TRANSCRIPTION_MODEL = "base"    # Default Command Whisper model
```

See [transcription](transcription.md), [local speech interpretation](speech-markers.md) and [automatic marker rules](automatic-markers.md).

### Position, trail and offline rules

- Position sharing is at most every **15 seconds** while moving, with a **60-second** stationary heartbeat.
- Sharing rejects accuracy worse than **100 metres**.
- Own GPS still appears locally while offline without automatically becoming a delivered team fix.
- Trails reject fixes worse than **150 metres** and quarantine implausible jumps until a second consistent fix arrives.
- Trails keep at most **48 points / 30 minutes** and hide **10 minutes** after the latest fix.
- Routine fixes do not enter Intel; `OPERATOR ACTIVE` appears only after sharing resumes following more than one hour.
- Arrival uses an accuracy-aware radius of at least **35 metres** and ignores fixes worse than **75 metres**.
- New online routes send origin/destination to the selected routing provider.
- Following an already shared route does not generate a new provider request.

See [offline navigation](offline-navigation.md), [shared navigation](shared-navigation.md) and [live pointing](live-pointing.md).

## Run it locally

### Windows

Requires **Python 3.11+ and PowerShell**.

```powershell
py -m venv .venv
.\.venv\Scripts\python -m pip install -e .
.\start-local.ps1
.\smoke-test.ps1  # Field → Reticulum → Command signed round-trip
.\stop-local.ps1
```

Then open:

- **Command:** <http://127.0.0.1:8780>
- **Field:** <http://127.0.0.1:8781>

The smoke test waits for its exact event and reports delivery, RTT, bytes, sender identity, packet hash and receiving interface. Runtime files and logs live in `runtime/`; startup refuses occupied application/carrier ports.

For local speech interpretation:

```powershell
.\start-local-ai.ps1
```

This starts the local Ollama service and downloads the default model. Docker retains it in the `language-models` volume.

### Docker

Requires **Docker Desktop using Linux containers** or Docker Engine with Compose.

```sh
docker compose up -d --build --wait
docker compose stop
```

Then open:

- **Command:** <http://localhost:8780>
- **Field:** <http://localhost:8781>

Each container runs a real Reticulum node connected over TCP. Separate volumes preserve identities, teams, audio, public-data caches and offline maps across rebuilds. Existing Windows/Android data is not imported. See the [Docker guide](../docker/README.md) for ports, phone access, transcription and development.

## Build the apps

### Android Field

Requires **Windows, WSL 2 and an ARM64 phone running Android 8.0+**. The first build downloads isolated Java, Python, Gradle and Android SDK tooling into WSL.

```powershell
.\build-android.ps1
.\build-android.ps1 -TransportHost rns.example.org -TransportPort 4242
.\build-android.ps1 -VersionName 0.7.0 -VersionCode 7000
```

**Field Settings → Advanced Network** can also set a hostname/IP and port after installation while retaining community fallback. Fully restart Reticom after changing network settings.

The internal Python package, Android application ID, browser storage keys and destination aspect retain `retium` for compatible in-place upgrades that preserve identity, team route and settings.

### Windows Command

Requires **Windows and Python 3.11** to build; end users need no Python installation. The standalone application bundles Python, FastAPI, Reticulum and the Command UI while using the installed Microsoft Edge WebView2 runtime.

```powershell
.\build-windows.ps1 -Version 0.7.0
```

Output: `dist/Reticom-Command-0.7.0-windows-x64.exe` plus SHA-256. Identities, team data, offline maps and logs live in `%LOCALAPPDATA%\Reticom`, not beside the executable.

## Development

<details>
<summary>Source layout</summary>

- `src/retium/server.py` — FastAPI, HTTP/WebSocket API and role startup.
- `src/retium/protocol.py` — event validation, normalization and size limits.
- `src/retium/transport.py` — destinations, Links, delivery and receiving.
- `src/retium/live_voice.py` — authenticated live PTT Channel.
- `src/retium/store.py` — verified SQLite event store and tombstones.
- `src/retium/outbox.py` — persistent Field queue and delivery state.
- `src/retium/team.py` — teams, announces, joining and modules.
- `src/retium/membership.py` — signed approvals, revocation and removal policy.
- `src/retium/mission.py` — paged mission snapshots and catch-up.
- `src/retium/continuity.py` — trusted backup-host replication.
- `src/retium/tasks.py` — shared assignments.
- `src/retium/ptt.py` — recorded audio and metadata.
- `src/retium/transcription.py` — local Whisper processing and cache.
- `src/retium/speech_markers.py` — local language-model interpretation and grounded marker publication.
- `src/retium/intel_packs.py`, `intel_sources.py` — public-layer catalogue, adapters, caching and endpoints.
- `src/retium/traffic.py`, `road_disruptions.py` — aircraft, vessel and road-report normalization.
- `src/retium/offline_maps.py`, `offline_routing.py` — local map and route packs.
- `src/retium/static/app.js`, `index.html`, `styles.css` — shared Field/Command client.
- `src/retium/static/command-workspace.js` — movable desktop Command canvas.
- `src/retium/static/automatic-reports.js`, `marker-catalog.js` — report geometry and manual markers.
- `src/retium/static/location-filter.js`, `route-navigation.js` — GPS filtering and in-app routing.
- `android/app/src/main/java/com/retium/field/` — native WebView, foreground service, location and TTS.
- `android/app/src/main/python/mobile_main.py` — standalone on-device server.
- `windows/`, `scripts/`, `configs/`, `tests/` — packaging, tools, node configs and verification.

</details>

### Tests

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m pytest -q
node --test tests/*.test.mjs
.\smoke-test.ps1
```

Coverage includes protocol/signatures/packet limits/tombstones, membership, operator removal, mission catch-up, continuity, tasks, private mailboxes, audio, automatic reports, all **34 manual marker types**, GPS filtering, map preservation, MGRS/UPS, traffic, road disruptions, navigation and Command workspace behavior.

Android changes also require a real build, `adb install -r` and physical-device checks for permissions, foreground service, native TTS, microphone and background alerts. Browser tests cannot verify those native behaviors.

### Releases

Push an unused `vMAJOR.MINOR.PATCH` tag. GitHub Actions builds versioned Android and Windows packages in parallel, runs browser/Python tests and the frozen Windows backend smoke test, then publishes both binaries and SHA-256 files together.

```powershell
git tag vMAJOR.MINOR.PATCH
git push origin vMAJOR.MINOR.PATCH
```

The tag sets Android `versionName`; `versionCode = major × 1000000 + minor × 1000 + patch`. Never reuse a release tag.

## Status and license

Reticom is a working vertical slice and field prototype running on real Reticulum infrastructure and Android hardware. It is **not a certified command-and-control, emergency-dispatch, navigation or safety product**. Public layers are incomplete context, not authoritative intelligence.

Copyright © 2026 [m-a-x-s-e-e-l-i-g](https://github.com/m-a-x-s-e-e-l-i-g). [CC BY-NC-ND 4.0](../LICENSE): sharing requires attribution, noncommercial use and no distribution of modified versions. See `LICENSE` for the full terms.

Bundled components retain their own licenses, including **geographiclib-mgrs — MIT**, **CesiumJS 1.147.0 — Apache-2.0**, **MapLibre GL JS — BSD-3-Clause**, **maplibre-contour — BSD-3-Clause** and the bundled Valhalla components documented beside their source.
