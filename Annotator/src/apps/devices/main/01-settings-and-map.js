    // ==========================================================
    // CONFIG
    // ==========================================================

    // Extracted from the existing Annotator Reports Viewer.
    const SAS_TOKEN = window.AnnotatorConfig.viewerSasToken;
    const AZURE_BASE_URL = window.AnnotatorConfig.blobBaseUrl;


    // CSV placed beside this HTML file.
    const DEVICE_MAPPING_CSV = 'config/Device_ID_mapping.csv';

    // User-selectable age filter. Default is one week.
    const DEFAULT_AGE_FILTER = '1w';

    // Re-scan Azure every five minutes.
    const REFRESH_INTERVAL_MS = 5 * 60 * 1000;

    // Automatic naming of devices that are not present in Device_ID_mapping.csv.
    // The inferred mapping is cached as a CSV blob beside the Excel reports in Azure.
    // Normally the viewer only reads this small CSV. A one-month rebuild is done
    // only when the cache is missing or more than 24 hours older than the newest Excel.
    const AUTO_MAPPING_CSV_BLOB = 'Automatic_Device_Mapping.csv';
    const AUTO_MAPPING_MAX_LAG_MS = 24 * 60 * 60 * 1000;
    const AUTO_MAPPING_MIN_APPEARANCES = 3;
    const AUTO_MAPPING_MIN_WEIGHTED_SCORE = 2.0;
    const AUTO_MAPPING_MIN_DOMINANCE = 0.70;
    const AUTO_MAPPING_GROUP_WEIGHT = 0.35;

    // ==========================================================
    // STATE
    // ==========================================================

    const fileCache = new Map();
    // filename -> { lastModifiedMs, deviceId, lat, lon, coordinateTimestamp, filename }

    const map = L.map('map').setView([57.7, 12.0], 6);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(map);

    const markerLayer = L.layerGroup().addTo(map);
    const markersByDevice = new Map();

    // Fit the map so every currently displayed device is visible.
    function zoomToAllDevices() {
      const latLngs = Array.from(markersByDevice.values())
        .map(marker => marker.getLatLng())
        .filter(Boolean);

      if (!latLngs.length) return;

      if (latLngs.length === 1) {
        map.setView(latLngs[0], 13);
      } else {
        map.fitBounds(L.latLngBounds(latLngs), {
          padding: [40, 40],
          maxZoom: 14
        });
      }
    }

    // Leaflet map control: always visible on the map.
    const ZoomOutControl = L.Control.extend({
      options: { position: 'topleft' },
      onAdd() {
        const container = L.DomUtil.create('div', 'leaflet-bar zoom-out-control');
        const button = L.DomUtil.create('button', '', container);
        button.type = 'button';
        button.textContent = 'Zoom out';
        button.title = 'Show all devices';
        button.setAttribute('aria-label', 'Zoom out to show all devices');

        L.DomEvent.disableClickPropagation(container);
        L.DomEvent.disableScrollPropagation(container);
        L.DomEvent.on(button, 'click', (event) => {
          L.DomEvent.stop(event);
          zoomToAllDevices();
        });

        return container;
      }
    });

    map.addControl(new ZoomOutControl());

    let firstSuccessfulRender = true;
    let refreshInProgress = false;
    let selectedDeviceId = null;
    let currentAgeFilter = DEFAULT_AGE_FILTER;
    let refreshGeneration = 0;

    // ==========================================================
    // HELPERS
    // ==========================================================

