# Architecture and ownership

## Application boundaries

- **Annotator (Annotator.html)**: Master mode records the existing annotations, KPIs and GPS. Slave mode records GPS and exposes the optional 5 fps video control available in both modes. Master also supports the existing audio modes.
- **Devices (Annotator_devices.html)**: device status and location from XLSX reports in Azure Blob Storage, with manual and inferred device names, map and refresh.
- **Reports Viewer (Annotator_reports_viewer.html)**: session search, KPI analysis, report maps, related Master/Slave sessions, video links and file management.
- **Portal (index.html)**: a lightweight common starting point for the three apps.
- **Shared settings**: deployment environment (account, tokens, endpoint, speech/API credentials and legacy viewer gate). Application-specific state must remain in the owning app until a shared state/data layer is intentionally designed.

## Current data contracts

```mermaid
flowchart TD
  C[config/Metaqueries.csv and KPI_buttons.csv] --> A[Annotator]
  C --> R[Reports Viewer]
  A --> Z[Azure Blob Storage]
  Z --> R
  Z --> D[Devices]
  Z -. external processing .-> P[Generated reports, not supplied]
  P -. report files .-> Z
```

All three apps use the configured Azure session container. New sessions append a
unique suffix to the existing timestamped base name so simultaneous starts can
produce distinct blobs. Existing XLSX sheet names and minimal JSON structure are
retained, with `Session mode` added to `Test details`.

At session end Annotator uploads `<base>_drive.json` when it has GPS fixes. The
version 1 trace contains the role, registered device ID and ordered samples
`[utcTimestampMs, latitude, longitude, cumulativeDistanceMeters]`. Azure metadata
`role`, `startms` and `endms` lets the viewer find candidates before reading traces.
Reports compares opposite roles on distinct device IDs using paired fixes and
shared distance. This is a GPS-based inference. Nearby concurrent drives can
produce ambiguous results. Legacy reports without traces remain readable.

Optional silent video uploads after recording ends as `<base>_video.webm` or
`<base>_video.mp4`, depending on the browser. The open page retains the video
until upload completes and offers a local download if upload fails. Video capture
requires a secure context, permission and a camera exposing a 5 fps setting.

## File ownership

- Annotator: src/apps/annotator/main/01–08 core and lifecycle; 09–13 audio/motion/contexts/map/camera; 14–18 GPS/statistics/logging/buttons/tables; 19–22 permissions/storage/end-session/UI.
- Devices: src/apps/devices/main/01–04 configuration, helpers, manual mapping; 05–07 sources/workbook extraction/automatic mapping; 08–10 status, device display and refresh.
- Reports: src/apps/reports/main/01–08 access/search/cache/file list and summaries; 09–11 overview and test groups; 12–14 scoring and KPI catalogue / true positives; 15–19 comments, downloads, session detail, maps and shared drives.
- project.json: canonical source order and output names per app.

## Deployment and next phase

See the Azure deployment notes in [MIGRATION.md](MIGRATION.md). The browser can
read configured SAS tokens, so scope permissions and expiry to the deployment.
