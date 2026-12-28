# Structural migration checklist

## Input file mapping

| Original file | New location |
|---|---|
| Annotator(1).html | src/apps/annotator/page.html, styles-*.css, launch.js, audio-feedback.js and main/*.js |
| Annotator_devices_beta(1).html | src/apps/devices/page.html, styles-*.css and main/*.js |
| Annotator_reports_viewer_beta(2).html | src/apps/reports/page.html, styles-*.css and main/*.js |
| Metaqueries(2).csv | config/Metaqueries.csv |
| KPI_buttons(4).csv | config/KPI_buttons.csv |

## Intentional changes

1. Split markup, CSS and JavaScript into app directories; preserve script execution order and existing HTML IDs and CSS order.
2. Split the main scripts into 50 concatenated source fragments. A zero-dependency build creates static files from them.
3. Share the two supplied CSVs using the config/ path.
4. Extract API credentials and deployment settings into a shared runtime config. The template is intentionally unconfigured.
5. Add the common portal, retain separate pages with the conventional legacy URLs.
6. Link Reports Viewer to the local Devices page, and Devices links Azure records to the local Reports Viewer (URL-encoded session name).
7. Make original optional visual asset paths relative to assets/.
8. Show a configuration message if the portal has no cloud tokens and stop Reports Viewer startup if its viewer password is missing.

## Azure-only deployment

1. In the existing Azure Blob Storage account, create a private container such as `annotator-sessions`. See [Azure container setup](https://learn.microsoft.com/azure/storage/blobs/blob-containers-portal).
2. Set `blobAccount` and `sessionBlobContainer` in the private `config/local.js`. The new container field is required. Set `annotatorSasUrl` to the new container's write SAS URL and `viewerSasToken` to a token for the same container. Give the readers list/read access, with write or delete access only for deployments that use those actions. Authorize the app's origin in Blob Storage CORS, including `Content-Type`, `x-ms-blob-type` and `x-ms-meta-*` request headers. Expose the `Date` response header if using the Azure clock diagnostic.
3. If historical reports should appear in the new viewer, copy the existing session files into the new container. Update any external report processor to watch the new container and accept the unique suffix on new session base names.
4. Configure a different existing `?device=` ID for each tablet. Start one in Master mode and the other in Slave mode. End both sessions to publish their GPS traces to Azure, then open either report. The initial matching settings allow up to 3 minutes between fixes, up to 300 m separation and require at least 3 km of shared driving. Adjust `driveMatch` in `config/local.js` for the deployment.

The legacy internal source, external launch redirect and internal dashboard links
have been removed. Legacy issue ZIPs remain readable in Reports Viewer.

## Missing configuration files (place under config/)

Only the two shared CSV files were supplied. For all original modes/assets:
- tsi_ncap_buttons.csv
- tsi_real_vs_dim_speed.csv
- KPI_Trig_buttons.csv
- APA_buttons.csv
- Benchmark_capability_buttons.csv
- Tuning_buttons.csv
- annotator_buttons_gt_roadtypes.csv
- annotator_gt_buttons.csv
- annotator_gt_buttons_YN.csv
- NOA_buttons.csv
- NOA_fault_tracing.csv
- corrections.csv
- Device_ID_mapping.csv
- sectionTexts.json

The original logos/favicon files go under assets/ (see its README). The cloud
cache Automatic_Device_Mapping.csv is managed by Devices and does not belong
in the static config folder. AI post-processing and CAN/NUC tooling are external.

## Verify

```sh
npm run build
npm run check
```

Checks: syntax of generated JavaScript, local stylesheet/script existence,
bundle source-order equivalence and exact CSV copy integrity. Functional
hardware/cloud behavior still requires authorized integration testing against
the intended deployment.
