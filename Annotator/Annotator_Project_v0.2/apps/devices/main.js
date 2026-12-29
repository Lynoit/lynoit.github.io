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

    function setStatus(text, isError = false) {
      const el = document.getElementById('status');
      el.textContent = text;
      el.classList.toggle('error', isError);
    }

    function setReadProgress(done, total) {
      const progress = document.getElementById('read-progress');
      const fill = document.getElementById('read-progress-fill');
      if (!progress || !fill) return;

      const safeTotal = Math.max(1, Number(total) || 1);
      const safeDone = Math.max(0, Math.min(safeTotal, Number(done) || 0));
      const percent = (safeDone / safeTotal) * 100;

      progress.classList.add('visible');
      progress.setAttribute('aria-valuenow', String(Math.round(percent)));
      fill.style.width = percent + '%';
      setStatus(`Analyzing test data files ${safeDone} / ${safeTotal}…`);
    }

    function hideReadProgress() {
      const progress = document.getElementById('read-progress');
      const fill = document.getElementById('read-progress-fill');
      if (progress) {
        progress.classList.remove('visible');
        progress.setAttribute('aria-valuenow', '0');
      }
      if (fill) fill.style.width = '0%';
    }


    function setAutoMapProgress(done, total) {
      const wrap = document.getElementById('auto-map-progress-wrap');
      const progress = document.getElementById('auto-map-progress');
      const fill = document.getElementById('auto-map-progress-fill');
      const label = document.getElementById('auto-map-progress-label');
      if (!wrap || !progress || !fill || !label) return;

      const safeTotal = Math.max(1, Number(total) || 1);
      const safeDone = Math.max(0, Math.min(safeTotal, Number(done) || 0));
      const percent = (safeDone / safeTotal) * 100;

      wrap.classList.add('visible');
      progress.setAttribute('aria-valuenow', String(Math.round(percent)));
      fill.style.width = percent + '%';
      label.textContent = 'Automatic mapping of devices';
    }

    function finishAutoMapProgress(total) {
      hideAutoMapProgress();
    }

    function hideAutoMapProgress() {
      const wrap = document.getElementById('auto-map-progress-wrap');
      const progress = document.getElementById('auto-map-progress');
      const fill = document.getElementById('auto-map-progress-fill');
      const label = document.getElementById('auto-map-progress-label');
      if (wrap) wrap.classList.remove('visible');
      if (progress) progress.setAttribute('aria-valuenow', '0');
      if (fill) fill.style.width = '0%';
      if (label) label.textContent = 'Automatic mapping of devices';
    }

    function nc(url) {
      return url + (url.includes('?') ? '&' : '?') + 'ts=' + Date.now();
    }

    function escapeHtml(value) {
      return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function normalizeKey(value) {
      return String(value ?? '')
        .trim()
        .toLowerCase()
        .replace(/[\s_\-:]+/g, '');
    }

    function isValidCoordinate(lat, lon) {
      return Number.isFinite(lat) && Number.isFinite(lon) &&
             lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180 &&
             !(lat === 0 && lon === 0);
    }

    function getAgeCutoffMs(filterValue = currentAgeFilter) {
      const cutoff = new Date();

      if (filterValue === '1w') {
        cutoff.setDate(cutoff.getDate() - 7);
      } else if (filterValue === '2w') {
        cutoff.setDate(cutoff.getDate() - 14);
      } else if (filterValue === '1m') {
        cutoff.setMonth(cutoff.getMonth() - 1);
      } else if (filterValue === '3m') {
        cutoff.setMonth(cutoff.getMonth() - 3);
      } else {
        cutoff.setDate(cutoff.getDate() - 14);
      }

      return cutoff.getTime();
    }

    function getAgeFilterLabel(filterValue = currentAgeFilter) {
      return ({
        '1w': '1 week',
        '2w': '2 weeks',
        '1m': '1 month',
        '3m': '3 months'
      })[filterValue] || '1 week';
    }

    // Prefer the session date encoded in filenames such as
    // Annotator_report_2026-08-21_100401.xlsx.
    // Fall back to Azure Last-Modified if no date exists in the name.
    function getSessionTimestampMs(blob) {
      const m = String(blob.name || '').match(/(\d{4}-\d{2}-\d{2})(?:[_T](\d{2})(\d{2})(\d{2})?)?/);
      if (m) {
        const hh = m[2] || '00';
        const mm = m[3] || '00';
        const ss = m[4] || '00';
        const parsed = Date.parse(`${m[1]}T${hh}:${mm}:${ss}`);
        if (!Number.isNaN(parsed)) return parsed;
      }
      return blob.lastModifiedMs || 0;
    }

    function formatDateTime(ms) {
      if (!ms) return 'Unknown';
      const d = new Date(ms);
      return d.toLocaleString();
    }

    // ==========================================================
    // DEVICE NAME CSV
    // ==========================================================

    async function loadDeviceMapping() {
      const map = new Map();

      try {
        const res = await fetch(nc(DEVICE_MAPPING_CSV), { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);

        const text = await res.text();
        const wb = XLSX.read(text, { type: 'string' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(ws, { header: 1, blankrows: false });

        if (!rows.length) return map;

        const headers = rows[0].map(normalizeKey);
        let deviceIdx = headers.findIndex(h => ['deviceid', 'id', 'deviceidentifier'].includes(h));
        let nameIdx   = headers.findIndex(h => ['name', 'devicename', 'friendlyname', 'displayname'].includes(h));

        // If no recognized header exists, accept a simple 2-column CSV.
        let startRow = 1;
        if (deviceIdx < 0 || nameIdx < 0) {
          deviceIdx = 0;
          nameIdx = 1;
          startRow = 0;
        }

        for (let r = startRow; r < rows.length; r++) {
          const deviceId = String(rows[r]?.[deviceIdx] ?? '').trim();
          const friendly = String(rows[r]?.[nameIdx] ?? '').trim();
          if (deviceId && friendly) map.set(deviceId, friendly);
        }
      } catch (err) {
        console.warn('Could not load device mapping CSV:', err);
      }

      return map;
    }

    // ==========================================================
    // EXCEL SOURCES: AZURE
    // ==========================================================

    async function listAzureBlobs() {
      if (!AZURE_BASE_URL) throw new Error('Configure the Azure session container.');
      const all = [];
      let marker = '';

      do {
        let url = `${AZURE_BASE_URL}?restype=container&comp=list&${SAS_TOKEN}`;
        if (marker) url += `&marker=${encodeURIComponent(marker)}`;

        const res = await fetch(nc(url), { cache: 'no-store' });
        if (!res.ok) throw new Error(`Azure list failed: HTTP ${res.status}`);

        const xml = await res.text();
        const doc = new DOMParser().parseFromString(xml, 'application/xml');

        const parserError = doc.querySelector('parsererror');
        if (parserError) throw new Error('Could not parse Azure blob list XML');

        for (const b of Array.from(doc.getElementsByTagName('Blob'))) {
          const name = b.getElementsByTagName('Name')[0]?.textContent || '';
          const lm = b.getElementsByTagName('Last-Modified')[0]?.textContent || '';
          all.push({
            name,
            lastModifiedMs: Date.parse(lm) || 0,
            source: 'azure'
          });
        }

        marker = doc.getElementsByTagName('NextMarker')[0]?.textContent || '';
      } while (marker);

      return all;
    }

    function getWorkbookUrl(blob) {
      return `${AZURE_BASE_URL}/${encodeURIComponent(blob.name)}?${SAS_TOKEN}`;
    }

    // ==========================================================
    // WORKBOOK EXTRACTION
    // ==========================================================

    function extractDeviceIdFromStatistics(wb) {
      const sheetName = wb.SheetNames.find(n => /statistics/i.test(n));
      if (!sheetName) return null;

      const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], {
        header: 1,
        blankrows: false,
        defval: ''
      });

      const acceptedLabels = new Set([
        'deviceid',
        'deviceidentifier',
        'deviceidentifierid'
      ]);

      for (let r = 0; r < rows.length; r++) {
        const row = rows[r] || [];

        for (let c = 0; c < row.length; c++) {
          const normalized = normalizeKey(row[c]);
          if (!acceptedLabels.has(normalized)) continue;

          // Most likely layout: label in one cell, value directly to the right.
          for (let offset = 1; offset <= 3; offset++) {
            const candidate = String(row[c + offset] ?? '').trim();
            if (candidate) return candidate;
          }

          // Fallback: value directly below the label.
          const below = String(rows[r + 1]?.[c] ?? '').trim();
          if (below) return below;
        }
      }

      return null;
    }

    function extractValueFromSheetByLabel(wb, sheetRegex, acceptedLabels) {
      const sheetName = wb.SheetNames.find(n => sheetRegex.test(n));
      if (!sheetName) return null;

      const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], {
        header: 1,
        blankrows: false,
        defval: ''
      });

      const labels = new Set(acceptedLabels.map(normalizeKey));
      for (let r = 0; r < rows.length; r++) {
        const row = rows[r] || [];
        for (let c = 0; c < row.length; c++) {
          if (!labels.has(normalizeKey(row[c]))) continue;

          for (let offset = 1; offset <= 3; offset++) {
            const candidate = String(row[c + offset] ?? '').trim();
            if (candidate) return candidate;
          }

          const below = String(rows[r + 1]?.[c] ?? '').trim();
          if (below) return below;
        }
      }
      return null;
    }

    function getLastCityFromValue(value) {
      const text = String(value ?? '').trim();
      if (!text) return null;

      // The Statistics sheet can store the driven city sequence in one cell,
      // e.g. "Santa Oliva - ... - Tarragona - el Catllar".
      // Only the final city is relevant for the device's latest location.
      const cities = text
        .split(/\s+-\s+/)
        .map(v => v.trim())
        .filter(Boolean);

      return cities.length ? cities[cities.length - 1] : text;
    }

    function extractCityFromStatistics(wb) {
      const sheetName = wb.SheetNames.find(n => /statistics/i.test(n));
      if (!sheetName) return null;

      const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], {
        header: 1,
        blankrows: false,
        defval: ''
      });

      // There can be more than one City/Cities entry. Use the LAST one in the sheet.
      // If its value contains a city history separated by " - ", use only the last city.
      for (let r = rows.length - 1; r >= 0; r--) {
        const row = rows[r] || [];
        for (let c = row.length - 1; c >= 0; c--) {
          const cityKey = normalizeKey(row[c]);
          if (cityKey !== 'city' && cityKey !== 'cities') continue;

          for (let offset = 1; offset <= 3; offset++) {
            const candidate = String(row[c + offset] ?? '').trim();
            if (candidate) return getLastCityFromValue(candidate);
          }

          const below = String(rows[r + 1]?.[c] ?? '').trim();
          if (below) return getLastCityFromValue(below);
        }
      }
      return null;
    }

    function extractStatisticsSummary(wb) {
      return {
        totalTestTime: extractValueFromSheetByLabel(
          wb,
          /statistics/i,
          ['Total test time', 'Test time', 'Total time']
        ),
        totalTestDistance: extractValueFromSheetByLabel(
          wb,
          /statistics/i,
          ['Total test distance', 'Test distance', 'Total distance']
        )
      };
    }

    function buildStreetViewUrl(lat, lon) {
      // Google Street View embed centered on the latest GPS position.
      // This no-key embed format opens Street View when imagery is available.
      const ll = `${Number(lat).toFixed(6)},${Number(lon).toFixed(6)}`;
      return `https://www.google.com/maps?layer=c&cbll=${encodeURIComponent(ll)}&cbp=11,0,0,0,0&output=svembed`;
    }

    function buildStreetViewOpenUrl(lat, lon) {
      const ll = `${Number(lat).toFixed(6)},${Number(lon).toFixed(6)}`;
      return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${encodeURIComponent(ll)}`;
    }

    function extractTestDetails(wb) {
      const details = {};
      const sheetName = wb.SheetNames.find(n => /test\s*details/i.test(n));
      if (!sheetName) return details;

      const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], {
        header: 1,
        blankrows: false,
        defval: ''
      });

      for (const row of rows) {
        if (!row || row.length < 2) continue;
        const key = String(row[0] ?? '').trim().toLowerCase();
        const value = String(row[1] ?? '').trim();
        if (key && value) details[key] = value;
      }
      return details;
    }

    function findColumn(headers, patterns) {
      return headers.findIndex(header => patterns.some(p => p.test(header)));
    }

    function parseSamplingTimestamp(raw) {
      if (raw instanceof Date) return raw.getTime();
      if (typeof raw === 'number' && Number.isFinite(raw)) {
        const parsed = XLSX.SSF.parse_date_code(raw);
        if (parsed) {
          return new Date(parsed.y, parsed.m - 1, parsed.d, parsed.H || 0, parsed.M || 0, parsed.S || 0).getTime();
        }
      }
      const parsed = Date.parse(String(raw || ''));
      return Number.isNaN(parsed) ? null : parsed;
    }

    function extractLatestGpsFromSampling(wb) {
      const sheetName = wb.SheetNames.find(n => /^sampling$/i.test(n.trim())) ||
                        wb.SheetNames.find(n => /sampling/i.test(n));
      if (!sheetName) return null;

      const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], {
        header: 1, blankrows: false, defval: ''
      });
      if (rows.length < 2) return null;

      const headers = rows[0].map(v => String(v ?? '').trim().toLowerCase());
      const latIdx = findColumn(headers, [/^lat$/, /latitude/, /gps.*lat/, /lat.*gps/]);
      const lonIdx = findColumn(headers, [/^lon$/, /^lng$/, /^long$/, /longitude/, /gps.*lon/, /lon.*gps/]);
      const timeIdx = findColumn(headers, [/^timestamp$/, /^time$/, /sampling.*time/, /timestamp/, /datetime/, /date.*time/]);
      const countryIdx = findColumn(headers, [/^country$/, /country/]);
      if (latIdx < 0 || lonIdx < 0) return null;

      const validPoints = [];
      for (let r = 1; r < rows.length; r++) {
        const lat = parseFloat(String(rows[r][latIdx]).replace(',', '.'));
        const lon = parseFloat(String(rows[r][lonIdx]).replace(',', '.'));
        if (!isValidCoordinate(lat, lon)) continue;
        validPoints.push({
          lat, lon,
          timestamp: timeIdx >= 0 ? parseSamplingTimestamp(rows[r][timeIdx]) : null,
          country: countryIdx >= 0 ? String(rows[r][countryIdx] ?? '').trim() : ''
        });
      }
      if (!validPoints.length) return null;

      const latest = validPoints[validPoints.length - 1];
      let trace = [];
      if (latest.timestamp) {
        const cutoff = latest.timestamp - 2 * 60 * 1000;
        trace = validPoints.filter(p => p.timestamp && p.timestamp >= cutoff);
      }
      if (!trace.length) trace = validPoints.slice(-30);
      if (trace.length > 30) trace = trace.slice(-30);

      return {
        lat: latest.lat,
        lon: latest.lon,
        coordinateTimestamp: latest.timestamp,
        country: latest.country || null,
        trace,
        // Full GPS route for the complete test session.
        // Kept separately from the short trace used for the blue direction arrow.
        fullTrace: validPoints
      };
    }

    function calculateBearing(lat1, lon1, lat2, lon2) {
      const toRad = deg => deg * Math.PI / 180;
      const toDeg = rad => rad * 180 / Math.PI;
      const phi1 = toRad(lat1);
      const phi2 = toRad(lat2);
      const dLon = toRad(lon2 - lon1);
      const y = Math.sin(dLon) * Math.cos(phi2);
      const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLon);
      return (toDeg(Math.atan2(y, x)) + 360) % 360;
    }

    function getTraceBearing(trace) {
      if (!Array.isArray(trace) || trace.length < 2) return 0;
      const last = trace[trace.length - 1];
      for (let i = trace.length - 2; i >= 0; i--) {
        const prev = trace[i];
        if (Math.abs(last.lat - prev.lat) > 0.000001 || Math.abs(last.lon - prev.lon) > 0.000001) {
          return calculateBearing(prev.lat, prev.lon, last.lat, last.lon);
        }
      }
      return 0;
    }

    async function readWorkbookInfo(blob) {
      const cacheKey = `${blob.source || 'azure'}:${blob.name}`;
      const cached = fileCache.get(cacheKey);

      // Azure exposes Last-Modified, so its cache can be validated precisely.
      if (cached && cached.lastModifiedMs === blob.lastModifiedMs) {
        return cached;
      }

      const url = getWorkbookUrl(blob);
      const res = await fetch(nc(url), { cache: 'no-store' });
      if (!res.ok) throw new Error(`${blob.name}: HTTP ${res.status}`);

      const buffer = await res.arrayBuffer();
      const wb = XLSX.read(new Uint8Array(buffer), { type: 'array', cellDates: true });

      const deviceId = extractDeviceIdFromStatistics(wb);
      const city = extractCityFromStatistics(wb);
      const details = extractTestDetails(wb);
      const stats = extractStatisticsSummary(wb);
      const gps = extractLatestGpsFromSampling(wb);

      const testPurpose =
        details['purpose'] ||
        details['test purpose'] ||
        null;

      const participants =
        details['participants'] ||
        details['participant'] ||
        null;

      const info = {
        filename: blob.name,
        lastModifiedMs: blob.lastModifiedMs,
        sessionTimestampMs: getSessionTimestampMs(blob),
        deviceId,
        city,
        country: gps?.country ?? null,
        trace: gps?.trace ?? [],
        fullTrace: gps?.fullTrace ?? [],
        testPurpose,
        participants,
        totalTestTime: stats.totalTestTime || null,
        totalTestDistance: stats.totalTestDistance || null,
        lat: gps?.lat ?? null,
        lon: gps?.lon ?? null,
        coordinateTimestamp: gps?.coordinateTimestamp ?? null,
        source: blob.source || 'azure'
      };

      fileCache.set(cacheKey, info);
      return info;
    }

    // ==========================================================
    // AUTOMATIC DEVICE NAME INFERENCE
    // ==========================================================

    function splitParticipants(value) {
      const text = String(value ?? '').trim();
      if (!text) return [];

      // Participant fields are normally comma separated, but also accept
      // semicolons, slashes, ampersands, line breaks and the word "and".
      const parts = text
        .replace(/\s+and\s+/gi, ',')
        .replace(/\s+och\s+/gi, ',')
        .split(/[,;\/&\n\r]+/)
        .map(v => v.trim())
        .filter(Boolean);

      // Avoid counting the same person twice in one test session.
      const unique = new Map();
      for (const part of parts) {
        const key = part.toLocaleLowerCase();
        if (!unique.has(key)) unique.set(key, part);
      }
      return Array.from(unique.values());
    }

    function makePhoneName(personName) {
      const name = String(personName || '').trim();
      if (!name) return 'Unregistered device';
      return /s$/i.test(name) ? `${name}' phone` : `${name}'s phone`;
    }

    function inferAutomaticDeviceNames(records, manualDeviceNames) {
      // Device ID -> participant key -> accumulated evidence.
      const evidenceByDevice = new Map();

      for (const record of records) {
        const deviceId = String(record.deviceId || '').trim();
        if (!deviceId || manualDeviceNames.has(deviceId)) continue;

        const participants = splitParticipants(record.participants);
        if (!participants.length) continue;

        // A participant listed alone is strong evidence. If several people
        // participated, each gets only a weak contribution for that session.
        const weight = participants.length === 1 ? 1.0 : AUTO_MAPPING_GROUP_WEIGHT;

        let deviceEvidence = evidenceByDevice.get(deviceId);
        if (!deviceEvidence) {
          deviceEvidence = new Map();
          evidenceByDevice.set(deviceId, deviceEvidence);
        }

        for (const participant of participants) {
          const key = participant.toLocaleLowerCase();
          const current = deviceEvidence.get(key) || {
            name: participant,
            score: 0,
            appearances: 0,
            soloAppearances: 0
          };
          current.score += weight;
          current.appearances += 1;
          if (participants.length === 1) current.soloAppearances += 1;
          deviceEvidence.set(key, current);
        }
      }

      const inferred = new Map();

      for (const [deviceId, participantMap] of evidenceByDevice) {
        const candidates = Array.from(participantMap.values())
          .sort((a, b) => b.score - a.score || b.appearances - a.appearances);
        if (!candidates.length) continue;

        const best = candidates[0];
        const second = candidates[1] || null;
        const totalScore = candidates.reduce((sum, item) => sum + item.score, 0);
        const dominance = totalScore > 0 ? best.score / totalScore : 0;
        const clearlyAhead = !second || best.score >= second.score * 1.5;

        if (
          best.appearances >= AUTO_MAPPING_MIN_APPEARANCES &&
          best.score >= AUTO_MAPPING_MIN_WEIGHTED_SCORE &&
          dominance >= AUTO_MAPPING_MIN_DOMINANCE &&
          clearlyAhead
        ) {
          inferred.set(deviceId, {
            friendlyName: makePhoneName(best.name),
            participant: best.name,
            appearances: best.appearances,
            soloAppearances: best.soloAppearances,
            weightedScore: best.score,
            dominance
          });
        }
      }

      return inferred;
    }

    function combineDeviceNames(manualDeviceNames, automaticMapping) {
      const combined = new Map(manualDeviceNames);
      for (const [deviceId, info] of automaticMapping || []) {
        if (!combined.has(deviceId)) {
          const friendlyName = typeof info === 'string' ? info : info?.friendlyName;
          if (friendlyName) combined.set(deviceId, friendlyName);
        }
      }
      return combined;
    }

    function parseAutomaticMappingCsv(text) {
      const mapping = new Map();
      const wb = XLSX.read(String(text || ''), { type: 'string' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      if (!ws) return mapping;

      const rows = XLSX.utils.sheet_to_json(ws, { header: 1, blankrows: false, defval: '' });
      if (!rows.length) return mapping;

      const headers = rows[0].map(normalizeKey);
      const deviceIdx = headers.findIndex(h => ['deviceid', 'id', 'deviceidentifier'].includes(h));
      const nameIdx = headers.findIndex(h => ['friendlyname', 'name', 'devicename', 'displayname'].includes(h));
      const participantIdx = headers.findIndex(h => h === 'participant');
      const appearancesIdx = headers.findIndex(h => h === 'appearances');
      const soloIdx = headers.findIndex(h => h === 'soloappearances');
      const scoreIdx = headers.findIndex(h => ['weightedscore', 'score'].includes(h));
      const dominanceIdx = headers.findIndex(h => h === 'dominance');

      if (deviceIdx < 0 || nameIdx < 0) return mapping;

      for (let r = 1; r < rows.length; r++) {
        const deviceId = String(rows[r]?.[deviceIdx] ?? '').trim();
        const friendlyName = String(rows[r]?.[nameIdx] ?? '').trim();
        if (!deviceId || !friendlyName) continue;

        mapping.set(deviceId, {
          friendlyName,
          participant: participantIdx >= 0 ? String(rows[r]?.[participantIdx] ?? '').trim() : '',
          appearances: appearancesIdx >= 0 ? Number(rows[r]?.[appearancesIdx]) || 0 : 0,
          soloAppearances: soloIdx >= 0 ? Number(rows[r]?.[soloIdx]) || 0 : 0,
          weightedScore: scoreIdx >= 0 ? Number(rows[r]?.[scoreIdx]) || 0 : 0,
          dominance: dominanceIdx >= 0 ? Number(rows[r]?.[dominanceIdx]) || 0 : 0
        });
      }
      return mapping;
    }

    async function loadAutomaticMappingFromAzure(cacheBlob) {
      if (!cacheBlob) return new Map();
      try {
        const url = `${AZURE_BASE_URL}/${encodeURIComponent(AUTO_MAPPING_CSV_BLOB)}?${SAS_TOKEN}`;
        const res = await fetch(nc(url), { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return parseAutomaticMappingCsv(await res.text());
      } catch (err) {
        console.warn('Could not load automatic device mapping CSV:', err);
        return new Map();
      }
    }

    function csvEscape(value) {
      const text = String(value ?? '');
      return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    }

    function buildAutomaticMappingCsv(inferred) {
      const generatedUtc = new Date().toISOString();
      const rows = [[
        'Device ID',
        'Friendly name',
        'Participant',
        'Appearances',
        'Solo appearances',
        'Weighted score',
        'Dominance',
        'Generated UTC'
      ]];

      for (const [deviceId, info] of Array.from(inferred.entries()).sort((a, b) => a[0].localeCompare(b[0]))) {
        rows.push([
          deviceId,
          info.friendlyName || '',
          info.participant || '',
          info.appearances ?? '',
          info.soloAppearances ?? '',
          Number(info.weightedScore || 0).toFixed(3),
          Number(info.dominance || 0).toFixed(3),
          generatedUtc
        ]);
      }

      return rows.map(row => row.map(csvEscape).join(',')).join('\r\n') + '\r\n';
    }

    async function uploadAutomaticMappingToAzure(inferred) {
      const url = `${AZURE_BASE_URL}/${encodeURIComponent(AUTO_MAPPING_CSV_BLOB)}?${SAS_TOKEN}`;
      const csv = buildAutomaticMappingCsv(inferred);
      const res = await fetch(url, {
        method: 'PUT',
        headers: {
          'x-ms-blob-type': 'BlockBlob',
          'x-ms-version': '2023-11-03',
          'Content-Type': 'text/csv; charset=utf-8',
          'Cache-Control': 'no-cache'
        },
        body: csv
      });
      if (!res.ok) {
        const detail = await res.text().catch(() => '');
        throw new Error(`Azure CSV upload failed: HTTP ${res.status}${detail ? ` - ${detail}` : ''}`);
      }
    }

    function automaticMappingIsStale(blobs, cacheBlob) {
      if (!cacheBlob?.lastModifiedMs) return true;

      const newestExcelMs = blobs
        .filter(b => /\.xlsx$/i.test(b.name))
        .reduce((latest, b) => Math.max(
          latest,
          b.lastModifiedMs || 0,
          getSessionTimestampMs(b) || 0
        ), 0);

      if (!newestExcelMs) return false;
      return (newestExcelMs - cacheBlob.lastModifiedMs) > AUTO_MAPPING_MAX_LAG_MS;
    }

    function applyAutomaticMapping(latestDevices, manualDeviceNames, automaticMapping, baseStatusText) {
      const combinedNames = combineDeviceNames(manualDeviceNames, automaticMapping);
      renderDevices(latestDevices, combinedNames);

      const visibleAutoMapped = latestDevices.filter(record =>
        !manualDeviceNames.has(record.deviceId) && automaticMapping.has(record.deviceId)
      ).length;

      setStatus(
        visibleAutoMapped > 0
          ? `${baseStatusText} · ${visibleAutoMapped} device(s) auto-mapped`
          : baseStatusText
      );
    }

    async function rebuildAutomaticDeviceMapping(blobs, alreadyReadRecords, latestDevices, manualDeviceNames, generation, baseStatusText) {
      try {
        const monthCutoff = new Date();
        monthCutoff.setMonth(monthCutoff.getMonth() - 1);
        const monthCutoffMs = monthCutoff.getTime();

        const monthExcel = blobs
          .filter(b => /\.xlsx$/i.test(b.name))
          .filter(b => getSessionTimestampMs(b) >= monthCutoffMs)
          .sort((a, b) => getSessionTimestampMs(b) - getSessionTimestampMs(a));

        const recordsByFilename = new Map(
          alreadyReadRecords.map(record => [record.filename, record])
        );

        const remaining = monthExcel.filter(blob => !recordsByFilename.has(blob.name));
        let completedMappingFiles = monthExcel.length - remaining.length;
        setAutoMapProgress(completedMappingFiles, monthExcel.length);

        let nextIndex = 0;
        const CONCURRENCY = 2;

        async function worker() {
          while (true) {
            const index = nextIndex++;
            if (index >= remaining.length) break;
            if (generation !== refreshGeneration) return;

            const blob = remaining[index];
            try {
              const info = await readWorkbookInfo(blob);
              recordsByFilename.set(blob.name, info);
            } catch (err) {
              console.warn('Automatic device mapping read failed:', blob.name, err);
            } finally {
              completedMappingFiles++;
              if (generation === refreshGeneration) {
                setAutoMapProgress(completedMappingFiles, monthExcel.length);
              }
            }
          }
        }

        await Promise.all(Array.from({ length: Math.min(CONCURRENCY, Math.max(1, remaining.length)) }, worker));
        if (generation !== refreshGeneration) return;

        const monthRecords = monthExcel
          .map(blob => recordsByFilename.get(blob.name))
          .filter(Boolean);

        const inferred = inferAutomaticDeviceNames(monthRecords, manualDeviceNames);
        if (generation !== refreshGeneration) return;

        // Update what the user sees before uploading the cache. Even if Azure
        // rejects the write (for example because of CORS), this page load still
        // benefits from the newly calculated names.
        applyAutomaticMapping(latestDevices, manualDeviceNames, inferred, baseStatusText);

        try {
          await uploadAutomaticMappingToAzure(inferred);
        } catch (uploadErr) {
          console.warn('Automatic device mapping was calculated but the CSV cache could not be saved:', uploadErr);
        }
      } catch (err) {
        console.warn('Automatic device mapping failed:', err);
        if (generation === refreshGeneration) setStatus(baseStatusText);
      } finally {
        if (generation === refreshGeneration) hideAutoMapProgress();
      }
    }

    // ==========================================================
    // MAP RENDERING
    // ==========================================================

    function chooseLatestPerDevice(records) {
      const latest = new Map();

      for (const record of records) {
        if (!record.deviceId || !isValidCoordinate(record.lat, record.lon)) continue;

        const effectiveTime = record.coordinateTimestamp || record.sessionTimestampMs || record.lastModifiedMs || 0;
        const previous = latest.get(record.deviceId);
        const previousTime = previous
          ? (previous.coordinateTimestamp || previous.sessionTimestampMs || previous.lastModifiedMs || 0)
          : -Infinity;

        if (!previous || effectiveTime > previousTime) {
          latest.set(record.deviceId, record);
        }
      }

      return Array.from(latest.values());
    }

    function getEffectiveSeenTime(record) {
      return record.coordinateTimestamp || record.sessionTimestampMs || record.lastModifiedMs || 0;
    }

    function getDeviceStatus(record) {
      const seen = getEffectiveSeenTime(record);
      if (!seen) return { label: 'No GPS', className: 'status-nogps' };

      const ageMs = Date.now() - seen;
      if (ageMs <= 15 * 60 * 1000) return { label: 'Active', className: 'status-active' };
      if (ageMs <= 24 * 60 * 60 * 1000) return { label: 'Recent', className: 'status-recent' };
      return { label: 'Offline', className: 'status-offline' };
    }

    function formatAge(ms) {
      if (!ms) return 'Unknown';
      const diff = Math.max(0, Date.now() - ms);
      const min = Math.floor(diff / 60000);
      if (min < 1) return 'Now';
      if (min < 60) return `${min} min ago`;
      const hours = Math.floor(min / 60);
      if (hours < 24) return `${hours} h ago`;
      const days = Math.floor(hours / 24);
      return `${days} d ago`;
    }

    function selectDevice(deviceId, panToMarker = false) {
      selectedDeviceId = deviceId;

      document.querySelectorAll('#device-table tbody tr').forEach(tr => {
        tr.classList.toggle('selected', tr.dataset.deviceId === deviceId);
      });

      const marker = markersByDevice.get(deviceId);
      if (marker && panToMarker) {
        map.setView(marker.getLatLng(), Math.max(map.getZoom(), 13));
        marker.openPopup();
      }
    }

    function renderDeviceTable(records, deviceNames) {
      const tbody = document.querySelector('#device-table tbody');
      const summary = document.getElementById('device-summary');
      tbody.innerHTML = '';

      const sorted = [...records].sort((a, b) => getEffectiveSeenTime(b) - getEffectiveSeenTime(a));
      const counts = { Active: 0, Recent: 0, Offline: 0, 'No GPS': 0 };

      for (const record of sorted) {
        const friendlyName = deviceNames.get(record.deviceId) || 'Unregistered device';
        const status = getDeviceStatus(record);
        counts[status.label] = (counts[status.label] || 0) + 1;

        const tr = document.createElement('tr');
        tr.dataset.deviceId = record.deviceId;
        if (selectedDeviceId === record.deviceId) tr.classList.add('selected');

        const values = [
          friendlyName,
          null,
          formatAge(getEffectiveSeenTime(record)),
          [record.city, record.country].filter(Boolean).join(' / ') || '—',
          record.testPurpose || '—',
          record.participants || '—'
        ];

        values.forEach((value, index) => {
          const td = document.createElement('td');
          if (index === 1) {
            const pill = document.createElement('span');
            pill.className = `status-pill ${status.className}`;
            pill.textContent = status.label;
            td.appendChild(pill);
          } else {
            td.textContent = value;
            if (index === 0) td.style.fontWeight = '700';
            if (value === '—') td.classList.add('muted');
          }
          tr.appendChild(td);
        });

        tr.title = `${friendlyName}\nLast seen: ${formatDateTime(getEffectiveSeenTime(record))}`;
        tr.addEventListener('click', () => selectDevice(record.deviceId, true));
        tbody.appendChild(tr);
      }

      summary.textContent =
        `Devices: ${sorted.length} · Active: ${counts.Active} · Recent: ${counts.Recent} · Offline: ${counts.Offline}`;
    }

    function renderDevices(records, deviceNames) {
      markerLayer.clearLayers();
      markersByDevice.clear();
      const bounds = [];

      for (const record of records) {
        const friendlyName = deviceNames.get(record.deviceId) || 'Unregistered device';
        const status = getDeviceStatus(record);
        const locationText = [record.city, record.country].filter(Boolean).join(' / ') || 'Unknown';
        let marker;

        // Show the complete route only for ACTIVE sessions.
        // This uses every valid GPS coordinate from the Sampling sheet.
        const fullRouteLatLngs = (record.fullTrace || [])
          .filter(p => isValidCoordinate(p.lat, p.lon))
          .map(p => [p.lat, p.lon]);

        if (status.label === 'Active' && fullRouteLatLngs.length >= 2) {
          // White halo under the route improves contrast against the map.
          L.polyline(fullRouteLatLngs, {
            color: '#ffffff',
            weight: 6,
            opacity: 0.55,
            lineCap: 'round',
            lineJoin: 'round',
            interactive: false
          }).addTo(markerLayer);

          // Main route: darker and more opaque than before.
          L.polyline(fullRouteLatLngs, {
            color: '#6f7680',
            weight: 3,
            opacity: 0.80,
            lineCap: 'round',
            lineJoin: 'round',
            interactive: false
          }).addTo(markerLayer);
        }

        if (status.label === 'Active') {
          const traceLatLngs = (record.trace || [])
            .filter(p => isValidCoordinate(p.lat, p.lon))
            .map(p => [p.lat, p.lon]);

          if (traceLatLngs.length >= 2) {
            L.polyline(traceLatLngs, {
              weight: 5, opacity: 0.65, lineCap: 'round', lineJoin: 'round'
            }).addTo(markerLayer);

            traceLatLngs.slice(0, -1).forEach((ll, index) => {
              const opacity = 0.18 + 0.55 * ((index + 1) / traceLatLngs.length);
              L.circleMarker(ll, { radius: 3, weight: 0, fillOpacity: opacity }).addTo(markerLayer);
            });
          }

          const bearing = getTraceBearing(record.trace || []);
          const arrowIcon = L.divIcon({
            className: '',
            html: `<div class="active-direction-marker"><div class="active-direction-arrow" style="transform:rotate(${bearing}deg)"></div></div>`,
            iconSize: [34, 34],
            iconAnchor: [17, 17]
          });
          marker = L.marker([record.lat, record.lon], { icon: arrowIcon, zIndexOffset: 1000 });
        } else {
          marker = L.marker([record.lat, record.lon]);
        }

        marker.bindTooltip(escapeHtml(friendlyName), {
          permanent: true, direction: 'top', offset: [0, -10], className: 'device-label', interactive: true
        });

        const streetViewUrl = buildStreetViewUrl(record.lat, record.lon);
        const streetViewOpenUrl = buildStreetViewOpenUrl(record.lat, record.lon);
        const testSessionUrl = 'Annotator_reports_viewer.html#session=' + encodeURIComponent(record.filename);

        marker.bindPopup(`
          <div class="device-popup">
            <strong>${escapeHtml(friendlyName)}</strong><br>
            Status: ${escapeHtml(status.label)}<br>
            Location: ${escapeHtml(locationText)}<br>
            Test purpose: ${escapeHtml(record.testPurpose || 'Unknown')}<br>
            Participants: ${escapeHtml(record.participants || 'Unknown')}<br>
            Total test time: ${escapeHtml(record.totalTestTime || 'Unknown')}<br>
            Total test distance: ${escapeHtml(record.totalTestDistance || 'Unknown')}<br>
            Position: ${record.lat.toFixed(6)}, ${record.lon.toFixed(6)}<br>
            GPS time: ${escapeHtml(formatDateTime(getEffectiveSeenTime(record)))}<br>
            <a href="${escapeHtml(testSessionUrl)}" target="_blank" rel="noopener noreferrer">Open test session</a>
            <div class="streetview-wrap">
              <div class="streetview-title">Street View</div>
              <iframe
                class="streetview-frame"
                src="${escapeHtml(streetViewUrl)}"
                loading="lazy"
                referrerpolicy="no-referrer-when-downgrade"
                title="Street View at ${escapeHtml(friendlyName)}">
              </iframe>
              <a class="streetview-link" href="${escapeHtml(streetViewOpenUrl)}" target="_blank" rel="noopener noreferrer">Open Street View</a>
            </div>
          </div>
        `, { maxWidth: 380, minWidth: 320 });

        marker.on('click', () => selectDevice(record.deviceId, false));
        marker.on('tooltipopen', (e) => {
          const tooltipEl = e.tooltip.getElement();
          if (!tooltipEl) return;
          tooltipEl.style.cursor = 'pointer';
          tooltipEl.addEventListener('click', (ev) => {
            ev.stopPropagation();
            marker.openPopup();
            selectDevice(record.deviceId, false);
          });
        });
        marker.addTo(markerLayer);
        markersByDevice.set(record.deviceId, marker);
        bounds.push([record.lat, record.lon]);
      }

      renderDeviceTable(records, deviceNames);

      if (firstSuccessfulRender && bounds.length) {
        if (bounds.length === 1) map.setView(bounds[0], 13);
        else map.fitBounds(bounds, { padding: [40, 40], maxZoom: 14 });
        firstSuccessfulRender = false;
      }

      setTimeout(() => map.invalidateSize(), 0);
    }

    // ==========================================================
    // REFRESH LOOP
    // ==========================================================

    async function refresh() {
      hideAutoMapProgress();
      if (refreshInProgress) return;
      refreshInProgress = true;
      const generation = ++refreshGeneration;

      const refreshButton = document.getElementById('refresh-now');
      if (refreshButton) {
        refreshButton.disabled = true;
        refreshButton.textContent = 'Refreshing…';
      }

      try {
        setStatus('Scanning Azure…');

        const [deviceNames, blobs] = await Promise.all([
          loadDeviceMapping(),
          listAzureBlobs()
        ]);

        // Automatic_Device_Mapping.csv remains an Azure-managed cache.
        const autoMappingCacheBlob = blobs.find(b => b.name === AUTO_MAPPING_CSV_BLOB) || null;
        // Start the tiny cache download immediately while the Excel files are being read.
        const cachedAutomaticMappingPromise = loadAutomaticMappingFromAzure(autoMappingCacheBlob);

        const cutoffMs = getAgeCutoffMs();
        const recentExcel = blobs
          .filter(b => /\.xlsx$/i.test(b.name))
          .filter(b => getSessionTimestampMs(b) >= cutoffMs)
          .sort((a, b) => getSessionTimestampMs(b) - getSessionTimestampMs(a));

        if (!recentExcel.length) {
          markerLayer.clearLayers();
          markersByDevice.clear();
          document.querySelector('#device-table tbody').innerHTML = '';
          document.getElementById('device-summary').textContent = 'No devices found for the selected period.';
          hideReadProgress();
          setStatus(`No Excel sessions found from the latest ${getAgeFilterLabel()}.`);
          return;
        }

        const results = [];
        const CONCURRENCY = 4;
        let nextIndex = 0;
        let completedCount = 0;
        setReadProgress(0, recentExcel.length);

        async function worker() {
          while (true) {
            const index = nextIndex++;
            if (index >= recentExcel.length) break;

            const blob = recentExcel[index];
            try {
              const info = await readWorkbookInfo(blob);
              results.push(info);
            } catch (err) {
              console.warn('Workbook read failed:', blob.name, err);
            } finally {
              completedCount++;
              setReadProgress(completedCount, recentExcel.length);
            }
          }
        }

        await Promise.all(Array.from({ length: Math.min(CONCURRENCY, recentExcel.length) }, worker));

        hideReadProgress();

        const latestDevices = chooseLatestPerDevice(results);
        const cachedAutomaticMapping = await cachedAutomaticMappingPromise;

        const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        const baseStatusText = `${latestDevices.length} device(s) shown · ${recentExcel.length} Azure sessions checked · Updated ${now}`;

        // Manual Device_ID_mapping.csv always has priority over the automatic cache.
        applyAutomaticMapping(latestDevices, deviceNames, cachedAutomaticMapping, baseStatusText);

        // Only rebuild the expensive one-month mapping when the Azure cache is
        // missing or more than 24 hours behind the newest Excel blob. The page
        // is already fully usable before this background phase begins.
        if (automaticMappingIsStale(blobs, autoMappingCacheBlob)) {
          void rebuildAutomaticDeviceMapping(
            blobs,
            results,
            latestDevices,
            deviceNames,
            generation,
            baseStatusText
          );
        }
      } catch (err) {
        hideReadProgress();
        console.error(err);
        setStatus(`Update failed: ${err.message || err}`, true);
      } finally {
        refreshInProgress = false;
        if (refreshButton) {
          refreshButton.disabled = false;
          refreshButton.textContent = 'Refresh now';
        }
      }
    }

    const ageFilterSelect = document.getElementById('age-filter');
    if (ageFilterSelect) {
      ageFilterSelect.value = DEFAULT_AGE_FILTER;
      currentAgeFilter = ageFilterSelect.value;
      ageFilterSelect.addEventListener('change', () => {
        currentAgeFilter = ageFilterSelect.value || DEFAULT_AGE_FILTER;
        refresh();
      });
    }

    document.getElementById('refresh-now')?.addEventListener('click', () => refresh());

    refresh();
    setInterval(refresh, REFRESH_INTERVAL_MS);
