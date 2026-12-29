
    console.log('main script executing');

    const isTouchDevice =
      ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);

    if (isTouchDevice) {
      document.addEventListener('contextmenu', e => {
        e.preventDefault();
      }, { passive: false });
    }
    // DOM refs
    const appStartTime = new Date();
    const appStartDateStr = appStartTime.toISOString().slice(0, 10); // "YYYY-MM-DD"
    const metaAnswers = {};

    const toggleBtn = document.getElementById('toggleSidebar');
    const sidebar = document.getElementById('sidebar');
    const locEl = document.getElementById('location');
    const roadTypeEl = document.getElementById('roadType');
    const streetCityEl = document.getElementById('streetCity');
    const tempEl = document.getElementById('temperature');
    const iconEl = document.getElementById('weatherIcon');
    const distEl = document.getElementById('totalDistance');
    const speedEl = document.getElementById('speed');
    const countTbl = document.getElementById('countTable');
    const streetTbl = document.getElementById('streetTable');
    const countryTable = document.getElementById('countryTable');
    const logContainer = document.getElementById('logTableContainer');
    const buttonGroups = document.getElementById('buttonGroups');
    const micLamp = document.getElementById('micLamp');
    const audioRecordToggle = document.getElementById('audioRecordToggle');
    const recordingLamp = document.getElementById('recordingLamp');
    const audioRecordingStatus = document.getElementById('audioRecordingStatus');
    const textBox = document.getElementById('textBox');

    const showAccelMonitorsCb = document.getElementById('showAccelMonitors');
    const accelMonitorSection = document.getElementById('accelMonitorSection');

    const usedButtonSetups = new Set();

    let batteryStartText = 'Unavailable';
    let batteryEndText = 'Unavailable';

    if (showAccelMonitorsCb && accelMonitorSection) {
      showAccelMonitorsCb.addEventListener('change', () => {
        accelMonitorSection.style.display = showAccelMonitorsCb.checked ? 'block' : 'none';
      });
    }

    let motionPermissionGranted = false;
    let motionListening = false;

    let currentAccel = {
      x: 0,
      y: 0,
      z: 0,
      lateral: 0,
      longitudinal: 0,
      ts: 0
    };

    let accelBaseline = { x: 0, y: 0, z: 0 };
    let accelSmoothed = { x: 0, y: 0, z: 0 };

    const accelAutoState = {
      lateralEnabled: false,
      longitudinalEnabled: false,
      lateralThreshold: 2.5,       // m/s², adjust as needed
      longitudinalThreshold: 2.5,  // m/s², adjust as needed
      cooldownMs: 3000,
      lastLateralLogTs: 0,
      lastLongitudinalLogTs: 0
    };

    // --- button sorting for tri-state toggles ---
    let triToggleSerial = 0;   // stable original order among tri toggles
    let sortTimeoutId = null;
    const SORT_DELAY_MS = 30000;  // 30 seconds before resorting

    // --- usage sorting for normal KPI buttons only ---
    const groupUsageCounts = {};      // total presses per column/group
    const buttonUsageCounts = {};     // total presses per button
    let groupOriginalOrder = 0;       // keeps original CSV order for columns
    let buttonOriginalOrder = 0;      // keeps original CSV order for buttons

    function getButtonCountKey(groupKey, logName) {
      return `${groupKey}||${logName}`;
    }

    function isSortableKpiButton(btn) {
      // Exclude all toggle buttons from this sorter
      if (btn.dataset.toggleKind === 'tri') return false;
      if (btn.classList.contains('toggleButton')) return false;
      if (btn.classList.contains('group-header')) return false;

      return (
        btn.classList.contains('redButton') ||
        btn.classList.contains('greenButton') ||
        btn.classList.contains('blueButton') ||
        btn.classList.contains('orangeButton')
      );
    }

    if (buttonGroups) {
      // any click on a KPI button restarts the timer
      buttonGroups.addEventListener('click', () => {
        if (sortTimeoutId) clearTimeout(sortTimeoutId);
        sortTimeoutId = setTimeout(resortTriToggles, SORT_DELAY_MS);
      });
    }

    let sessionRole = 'Master';
    let wantsSessionVideo = false;

    const AZURE_KEY = window.AnnotatorConfig.speechKey;
    const AZURE_REGION = window.AnnotatorConfig.speechRegion;
    const PHASE_THROTTLE = 5 * 60 * 1000;
    const TABLE_THROTTLE = 10 * 1000;
    const UPLOAD_THROTTLE = 5 * 60 * 1000
    const citySet = new Set();   // unique city names encountered
    const legalSpeedEl = document.getElementById('legalSpeed');
    const hereLegalSpeedEl = document.getElementById('hereLegalSpeed');
    const samplingTable = [];

    // --- Toggle system ---
    const toggleState = {};
    const triToggleTouched = {};   // signals for tri-toggles that have been changed

    let toggleDefs = [];
    let toggleNotes = {};   // per-signal free-text notes for tri-state toggles

    let toggleDistanceEnabled = false;

    function setToggleDistanceEnabled() {
      if (toggleDistanceEnabled) return;
      toggleDistanceEnabled = true;

      const c = document.getElementById('toggleDistanceContainer');
      if (c) c.style.display = ''; // show section
    }

    // Accumulated distance per toggle (meters)
    const toggleDistances = {};  // { [signal]: meters }

    // Decide if a toggle is "active" for distance accumulation
    function isToggleActive(def) {
      const v = toggleState[def.signal];

      // Tri-state: count only "Yes"
      if (def.kind === 'tri') return v === 'Yes';

      // Binary: count when it equals onValue
      return v === def.onValue;
    }

    // Called each GPS segment: add segDist meters to any active toggles
    function accumulateToggleDistances(segDist) {
      if (!segDist || segDist <= 0) return;
      if (!Array.isArray(toggleDefs) || toggleDefs.length === 0) return;

      let anyActiveThisSegment = false;

      toggleDefs.forEach(def => {
        if (!def?.signal) return;

        if (isToggleActive(def)) {
          anyActiveThisSegment = true;
          toggleDistances[def.signal] = (toggleDistances[def.signal] || 0) + segDist;
        }
      });

      // ✅ first time any toggle is active during movement → show section
      if (anyActiveThisSegment) setToggleDistanceEnabled();
    }

    // Render the table
    function updateToggleDistanceTable() {
      if (!toggleDistanceEnabled) return;
      const tbl = document.getElementById('toggleDistanceTable');
      if (!tbl) return;

      let html = `
    <tr>
      <th>Toggle</th>
      <th>Signal</th>
      <th>Current state</th>
      <th>Distance (km)</th>
      <th>Distance (%)</th>
    </tr>`;

      // show rows in the same order as toggleDefs
      const total = totalDist || 0;

      toggleDefs.forEach(def => {
        const sig = def.signal;
        const label = def.label || sig;
        const state = toggleState[sig] ?? (def.kind === 'tri' ? (def.states?.[0] || 'Not tested') : def.offValue);

        const meters = toggleDistances[sig] || 0;
        const km = (meters / 1000).toFixed(2);
        const pct = total > 0 ? ((meters / total) * 100).toFixed(1) : '0.0';

        html += `
      <tr>
        <td>${label}</td>
        <td>${sig}</td>
        <td>${state}</td>
        <td>${km}</td>
        <td>${pct}%</td>
      </tr>`;
      });

      // if there are no toggles yet, show a placeholder
      if (!toggleDefs.length) {
        html += `<tr><td colspan="5">No toggle definitions loaded yet</td></tr>`;
      }

      tbl.innerHTML = html;
    }

    let lastLimit = null;
    let limitChanges = 0;
    let roundaboutCount = 0;
    let trafficLightCount = 0;
    let lastWasRoundabout = false;   // debounce flags
    let lastWasTrafficLight = false;
    let bridgeCount = 0;
    let tunnelCount = 0;
    let lastWasBridge = false;   // debounce flags
    let lastWasTunnel = false;
    let bridgeStreak = 0;
    let corrections = {};
    let lastUploadTime = 0;


    let currentLegalSpeed = null;
    let currentRoadType = 'Unknown';  // ← track latest road type for sampling

    // --- HERE speed-limit lookup ---
    const HERE_API_KEY = window.AnnotatorConfig.hereApiKey;

    let currentHereLegalSpeed = null;

    let hereLookupSeq = 0;
    let lastHereLookupMs = 0;
    let lastHereLookupPos = null;

    const HERE_MIN_INTERVAL_MS = 500;
    const HERE_MIN_DISTANCE_M = 10;

    const hereTracePoints = [];
    const HERE_TRACE_MAX_POINTS = 6;

    let sessionEnded = false;

    let geoWatchId = null;
    let samplingIntervalId = null;
    let dateTimeIntervalId = null;
    let uploadAgoIntervalId = null; // if you added the minutes-since-upload label

    let uploadInFlight = null;
    let pendingUploadAfterCurrent = false;

    function maybeLogTestStart() {
      if (sessionRole === 'Slave') return;
      if (testStartLogged) return;
      if (totalDist < 100) return;

      const countryForStart = lastCountry || initialCountry || 'Unknown';
      logButton(`Test started. Country: ${countryForStart}`, false);
      testStartLogged = true;
    }

    function applyExcelPercentFormat(ws, percentColIndex = 2) {
      if (!ws || !ws['!ref']) return;

      const range = XLSX.utils.decode_range(ws['!ref']);

      for (let row = range.s.r + 1; row <= range.e.r; row++) {
        const cellRef = XLSX.utils.encode_cell({ r: row, c: percentColIndex });
        const cell = ws[cellRef];
        if (!cell) continue;

        let v = cell.v;

        // Skip blanks
        if (v == null || v === '') continue;

        // Case 1: text like "18.3%"
        if (typeof v === 'string') {
          const trimmed = v.trim();

          if (trimmed.endsWith('%')) {
            const num = Number(trimmed.slice(0, -1).trim().replace(',', '.'));
            if (Number.isFinite(num)) {
              cell.t = 'n';
              cell.v = num / 100;
              cell.z = '0.0%';
            }
            continue;
          }

          // Case 2: text like "0.183" or "18.3"
          const num = Number(trimmed.replace(',', '.'));
          if (Number.isFinite(num)) {
            cell.t = 'n';
            cell.v = num > 1 ? num / 100 : num;
            cell.z = '0.0%';
          }
          continue;
        }

        // Case 3: already numeric
        if (typeof v === 'number') {
          // If it's 18.3, convert to 0.183. If already 0.183, keep it.
          cell.v = v > 1 ? v / 100 : v;
          cell.z = '0.0%';
        }
      }
    }

    function shouldLookupHere(lat, lon) {
      const now = Date.now();

      if (!HERE_API_KEY || HERE_API_KEY === 'YOUR_HERE_API_KEY_HERE') {
        return false;
      }

      if (now - lastHereLookupMs < HERE_MIN_INTERVAL_MS) {
        return false;
      }

      if (lastHereLookupPos) {
        const d = calculateDistance(
          lastHereLookupPos.lat,
          lastHereLookupPos.lon,
          lat,
          lon
        );

        if (d < HERE_MIN_DISTANCE_M) {
          return false;
        }
      }

      return true;
    }

    function addHereTracePoint(lat, lon, gpsTs) {
      hereTracePoints.push({
        lat,
        lon,
        ts: new Date(gpsTs || Date.now()).toISOString()
      });

      while (hereTracePoints.length > HERE_TRACE_MAX_POINTS) {
        hereTracePoints.shift();
      }
    }

    function buildHereGpx(points) {
      const trkpts = points.map(p =>
        `<trkpt lat="${p.lat}" lon="${p.lon}"><time>${p.ts}</time></trkpt>`
      ).join('');

      return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Annotator">
  <trk><name>annotator-live-trace</name><trkseg>${trkpts}</trkseg></trk>
</gpx>`;
    }

    function extractHereSpeedLimitKmh(json) {
      const candidates = [];

      function walk(node) {
        if (!node || typeof node !== 'object') return;

        // HERE speed-limit layer fields
        const fromRef = node.FROM_REF_SPEED_LIMIT ?? node.fromRefSpeedLimit;
        const toRef = node.TO_REF_SPEED_LIMIT ?? node.toRefSpeedLimit;
        const unit = String(node.UNIT ?? node.unit ?? 'K').toUpperCase();

        [fromRef, toRef].forEach(v => {
          const n = Number(v);
          if (Number.isFinite(n) && n > 0) {
            candidates.push(unit === 'M' ? Math.round(n * 1.60934) : Math.round(n));
          }
        });

        // Fallback for possible normalized response names
        for (const [k, v] of Object.entries(node)) {
          if (/speed.*limit/i.test(k)) {
            const n = Number(v);
            if (Number.isFinite(n) && n > 0) {
              candidates.push(Math.round(n));
            }
          }

          if (v && typeof v === 'object') {
            walk(v);
          }
        }
      }

      walk(json);

      // Use the last candidate because the latest route link is usually the current one.
      return candidates.length ? candidates[candidates.length - 1] : null;
    }

    async function updateHereSpeedLimit(lat, lon, gpsTs) {
      addHereTracePoint(lat, lon, gpsTs);

      // Route matching needs a trace, not just one standalone point.
      if (hereTracePoints.length < 2) return;

      lastHereLookupMs = Date.now();
      lastHereLookupPos = { lat, lon };

      const seq = ++hereLookupSeq;

      const url =
        `https://routematching.hereapi.com/v8/match/routelinks` +
        `?routeMatch=1` +
        `&mode=fastest;car` +
        `&attributes=SPEED_LIMITS_FCn(FROM_REF_SPEED_LIMIT,TO_REF_SPEED_LIMIT,UNIT),LINK_ATTRIBUTE_FCn(*)` +
        `&apiKey=${encodeURIComponent(HERE_API_KEY)}`;

      const gpx = buildHereGpx(hereTracePoints);

      const resp = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/binary'
        },
        body: gpx
      });

      if (!resp.ok) {
        throw new Error(`HERE HTTP ${resp.status}`);
      }

      const data = await resp.json();

      // Ignore stale slow responses.
      if (seq !== hereLookupSeq) return;

      const speed = extractHereSpeedLimitKmh(data);

      // For road-category classification, missing must really mean missing in
      // the latest HERE lookup. The existing speed-sign behaviour can still
      // retain its last valid displayed value.
      latestHereSpeedForRoadCategory = speed != null ? Number(speed) : null;

      if (speed != null) {
        currentHereLegalSpeed = speed;

        if (hereLegalSpeedEl) {
          hereLegalSpeedEl.textContent = String(speed);
          hereLegalSpeedEl.title = 'HERE speed limit';
        }
      }

      const hereRoadType = extractHereRoadType(data);

      if (hereRoadType) {
        currentHereRoadType = hereRoadType;
      }

      updateRoadCategoryDisplay();

    }

    function runCloudUploads(reason = 'auto') {
      if (!uploadsEnabled || sessionEnded) return Promise.resolve();

      if (uploadInFlight) {
        pendingUploadAfterCurrent = true;
        return uploadInFlight;
      }

      uploadInFlight = (async () => {
        for (const upload of [uploadMinimalJsonToAzure, uploadWorkbookToAzure]) {
          try {
            await upload();
          } catch (error) {
            console.error(`Report upload failed (${reason}):`, error);
          }
        }
        lastUploadTime = Date.now();
      })().finally(() => {
        uploadInFlight = null;
        if (pendingUploadAfterCurrent) {
          pendingUploadAfterCurrent = false;
          void runCloudUploads('queued');
        }
      });
      return uploadInFlight;
    }

    function triggerImmediateUploadOnNewIssue() {
      checkUploadEligibility();
      if (!uploadsEnabled) return;
      runCloudUploads('new-issue');
    }

    // ── Whitelist of road types we care about ──
    const allowedRoadTypes = new Set([
      'motorway', 'motorway_link',
      'trunk', 'trunk_link',
      'primary', 'primary_link',
      'secondary', 'secondary_link',
      'tertiary', 'tertiary_link',
      'unclassified', 'residential', 'service', 'construction'
    ]);

    const workbookTables = [
      { id: 'metaTable', name: 'Test details' },
      { id: 'logTable', name: 'Issues' },
      { id: 'countTable', name: 'KPI' },
      { id: 'toggleDistanceTable', name: 'Toggle distance' },
      { id: 'statsTable', name: 'Statistics' },
      { id: 'streetTable', name: 'Road types' },
      { id: 'countryTable', name: 'Country' },
      { id: 'weatherTable', name: 'Weather' },
      { id: 'phaseTable', name: 'Phase' }
    ];


    let startTime = null;        // timestamp of the first GPS fix (ms)
    const topSpeeds = [];   // running list of the 10 highest samples

    let maxSpeed = 0;    // value that ends up in the Statistics table
    let lastTableUpdate = 0;
    let lastPhaseUpdate = 0;
    let logTable = [], redCounts = {}, lastPos = null, lastAcceptedPos = null, totalDist = 0;
    let issueMarkers = [];   // one Leaflet marker per issue row
    let positions = [], timeData = [], distData = [], speedData = [];
    let map, trackLine, distanceChart, speedChart;
    let roadTypes = new Set(), lastChartTs = 0, posCount = 0, lastCity = null;
    let lastCountry = null;
    let roadDistances = {};
    const weatherDistances = {};
    const phaseDistances = {};
    let currentDistMarker = null;
    let map2, circle2;
    let roadRedCounts = {};
    let countryRedCounts = {};
    let weatherRedCounts = {};    // red presses per weather condition
    let phaseRedCounts = {};    // (optional) red presses per day phase
    let isDirty = false;
    let wakeLock = null;
    let lastSpeedKmh = 0;
    let azureClockOffsetMs = null;  // device vs Azure time (ms, + = device ahead)
    // --- Auto "test started" trigger ---
    let testStartLogged = false;
    let initialCountry = null;  // country at first successful reverse-geocode

    // ── Country-change hysteresis (distance-based) ──
    const COUNTRY_HYST_M = 500;     // 500 meters stable inside new country

    let pendingCountry = null;      // candidate country
    let pendingCountryStartDist = 0; // totalDist (meters) when candidate first appeared

    // ── Auto phase change logging with hysteresis ──
    let lastLoggedPhase = null;   // the last phase we actually "accepted"/logged
    let phaseCandidate = null;   // phase we might switch to
    let phaseCandidateSince = 0;      // when we first saw the candidate

    const PHASE_HYST_MS = 2 * 60 * 1000; // require 2 minutes stable before logging

    // near other globals
    let uploadsEnabled = false;

    let currentHereRoadType = '';

    // --- Fused road category for sidebar: Highway / Country / City ---
    // Keep the raw OSM/HERE road types separately for Sampling/export.
    let currentOsmRoadTypeRaw = 'unknown';
    let latestHereSpeedForRoadCategory = null;
    let latestOsmSpeedForRoadCategory = null;
    let currentRoadCategory = 'Unknown';
    let lastObservedRoadCategory = null;
    let roadTypeWarningTimer = null;

    function normalizeHereFc(hereRoadType) {
      const m = String(hereRoadType || '').match(/\bFC([1-5])\b/i);
      return m ? `FC${m[1]}`.toUpperCase() : '';
    }

    function classifyRoadCategory() {
      const hereType = String(currentHereRoadType || '');
      const hereFc = normalizeHereFc(hereType);
      const osmType = String(currentOsmRoadTypeRaw || '').toLowerCase();
      const hereSpeed = Number.isFinite(latestHereSpeedForRoadCategory)
        ? latestHereSpeedForRoadCategory
        : null;
      const osmSpeed = Number.isFinite(latestOsmSpeedForRoadCategory)
        ? latestOsmSpeedForRoadCategory
        : null;

      // 1) HERE controlled-access always wins.
      if (/controlled-access/i.test(hereType)) {
        return 'Highway';
      }

      // 2) HERE speed available.
      if (hereSpeed != null) {
        if (hereSpeed <= 50) {
          return 'City';
        }

        if (osmType === 'motorway' || osmType === 'motorway_link') {
          return 'Highway';
        }

        if (
          hereFc === 'FC1' &&
          osmType === 'trunk' &&
          [70, 80, 100].includes(Math.round(hereSpeed))
        ) {
          return 'Highway';
        }

        if (
          hereFc === 'FC3' &&
          osmType === 'trunk' &&
          Math.round(hereSpeed) === 80
        ) {
          return 'Highway';
        }

        return 'Country';
      }

      // 3) HERE speed missing -> use OSM evidence.
      if (osmType === 'motorway' || osmType === 'motorway_link') {
        return 'Highway';
      }

      if (osmSpeed != null) {
        return osmSpeed <= 50 ? 'City' : 'Country';
      }

      // Last fallback: HERE road type only.
      // FC5 is the strongest city-class fallback; FC1-FC4 are treated as Country
      // unless controlled-access was already detected above.
      if (hereFc === 'FC5') return 'City';
      if (['FC1', 'FC2', 'FC3', 'FC4'].includes(hereFc)) return 'Country';

      return 'Unknown';
    }

    function triggerRoadTypeChangeWarning() {
      const cb = document.getElementById('warnRoadTypeChanges');
      if (!cb?.checked) return;

      // Haptic feedback where supported (notably Android browsers).
      try {
        if (typeof navigator.vibrate === 'function') {
          navigator.vibrate([250, 125, 250, 125, 250]);
        }
      } catch (e) {
        console.warn('Road type vibration failed:', e);
      }

      // Restart the visual pulse even if another change happens quickly.
      if (roadTypeEl) {
        roadTypeEl.classList.remove('roadTypeWarningPulse');
        void roadTypeEl.offsetWidth;
        roadTypeEl.classList.add('roadTypeWarningPulse');

        if (roadTypeWarningTimer) clearTimeout(roadTypeWarningTimer);
        roadTypeWarningTimer = setTimeout(() => {
          roadTypeEl?.classList.remove('roadTypeWarningPulse');
        }, 4700);
      }
    }

    function updateRoadCategoryDisplay() {
      const nextCategory = classifyRoadCategory();
      const previousCategory = lastObservedRoadCategory;

      currentRoadCategory = nextCategory;

      if (roadTypeEl) {
        roadTypeEl.textContent = `Road type: ${currentRoadCategory}`;
        roadTypeEl.title =
          `HERE: ${currentHereRoadType || 'missing'}, ` +
          `HERE speed: ${latestHereSpeedForRoadCategory ?? 'missing'}, ` +
          `OSM: ${currentOsmRoadTypeRaw || 'missing'}, ` +
          `OSM speed: ${latestOsmSpeedForRoadCategory ?? 'missing'}`;
      }

      // Establish the first valid category silently. After that, warn only
      // when the fused Highway/Country/City category actually changes.
      if (['Highway', 'Country', 'City'].includes(nextCategory)) {
        if (
          ['Highway', 'Country', 'City'].includes(previousCategory) &&
          previousCategory !== nextCategory
        ) {
          triggerRoadTypeChangeWarning();
        }
        lastObservedRoadCategory = nextCategory;
      }
    }

    function checkUploadEligibility() {
      uploadsEnabled = sessionRole === 'Slave' ? Boolean(lastPos) : totalDist >= 100 || logTable.length > 0;
      const btn = document.getElementById('uploadNowButton');
      if (btn) btn.disabled = !uploadsEnabled; // optional UX: grey out button until allowed
    }

    function markDirty() { isDirty = true; }
    function markClean() { isDirty = false; }

    function formatAppStartTimestamp() {
      const d = appStartTime;
      const pad = n => String(n).padStart(2, '0');
      const YYYY = d.getFullYear();
      const MM = pad(d.getMonth() + 1);
      const DD = pad(d.getDate());
      const hh = pad(d.getHours());
      const mm = pad(d.getMinutes());
      const ss = pad(d.getSeconds());
      return `${YYYY}-${MM}-${DD}_${hh}${mm}${ss}`;
    }

    let lastXlsxUploadMs = 0;

    function formatMinutesAgo(ms) {
      if (!ms) return 'never';
      const mins = Math.floor((Date.now() - ms) / 60000); // milliseconds → minutes
      if (mins === 0) return 'just now';
      if (mins === 1) return '1 minute ago';
      return `${mins} minutes ago`;
    }

    function nudge(el) {
      if (!el) return;
      el.classList.add('updated');
      setTimeout(() => el.classList.remove('updated'), 250);
    }

    function updateUploadAgo() {
      const el = document.getElementById('xlsxAgo');
      if (!el) return;
      el.textContent = `Last upload: ${formatMinutesAgo(lastXlsxUploadMs)}`;
      nudge(el);
    }

    const reportId = Array.from(crypto.getRandomValues(new Uint8Array(12)),
      byte => byte.toString(16).padStart(2, '0')).join('');
    const reportBaseName = `Annotator_report_${formatAppStartTimestamp()}_${reportId}`;

    window.addEventListener('beforeunload', e => {
      if (!isDirty) return;
      e.preventDefault();
      e.returnValue = '';
    });

    toggleBtn.onclick = () => {
      const exp = sidebar.classList.toggle('expanded');
      sidebar.classList.toggle('collapsed', !exp);
      toggleBtn.setAttribute('aria-expanded', exp);
    };


    function extractHereRoadType(json) {
      const candidates = [];

      function walk(node) {
        if (!node || typeof node !== 'object') return;

        const functionalClass =
          node.FUNCTIONAL_CLASS ??
          node.functionalClass ??
          node.FC ??
          node.fc;

        const controlledAccess =
          node.CONTROLLED_ACCESS ??
          node.controlledAccess;

        const ramp =
          node.RAMP ??
          node.ramp;

        if (functionalClass != null) {
          let label = `FC${functionalClass}`;

          if (String(controlledAccess).toUpperCase() === 'Y' || controlledAccess === true) {
            label += ' controlled-access';
          }

          if (String(ramp).toUpperCase() === 'Y' || ramp === true) {
            label += ' ramp';
          }

          candidates.push(label);
        }

        for (const v of Object.values(node)) {
          if (v && typeof v === 'object') walk(v);
        }
      }

      walk(json);

      return candidates.length ? candidates[candidates.length - 1] : '';
    }

    async function requestWakeLock() {
      if ('wakeLock' in navigator) {
        try {
          wakeLock = await navigator.wakeLock.request('screen');
          console.log('Wake lock acquired');
          wakeLock.addEventListener('release', () => {
            console.log('Wake lock released');
          });
        } catch (err) {
          console.error('Failed to acquire wake lock:', err);
        }
      } else {
        console.warn('Wake Lock API not supported on this browser');
      }
    }

    async function releaseWakeLock() {
      if (wakeLock) {
        try {
          await wakeLock.release();
          wakeLock = null;
          console.log('Wake lock released manually');
        } catch (err) {
          console.error('Error releasing wake lock:', err);
        }
      }
    }

    document.addEventListener('visibilitychange', () => {
      if (wakeLock !== null && document.visibilityState === 'visible') {
        requestWakeLock();
      }
    });

    // Acquire wake lock on first user interaction too (one-time)
    ['click', 'touchstart', 'keydown'].forEach(evt =>
      window.addEventListener(evt, () => requestWakeLock(), { once: true, passive: true })
    );

    // Stop testing + final upload
    // Stop testing + final upload + end-screen
    async function stopTesting() {
      try {
        if (arguments?.[0]?.type === 'click') {
          const ok = await showEndSessionConfirmation();
          if (!ok) return;
        }
      } catch (e) {
        console.warn('End-session confirmation failed:', e);
        return;
      }

      if (typeof sessionEnded !== 'undefined' && sessionEnded) return;
      sessionEnded = true;
      stopSlaveIdleView?.();

      showEndSessionOverlay();
      updateEndSessionUi('Ending session...', 'Do not close this window until upload is complete.', 2);

      try { stopMotionAccess(); } catch { }

      try {
        try {
          document.querySelectorAll('#buttonGroups button, #micToggle, #audioRecordToggle, #uploadNowButton, #stopTestingBtn')
            .forEach(b => b && (b.disabled = true));
        } catch { }

        if (lastPos && samplingTable.at(-1)?.gpsTimestampMs !== lastPos.ts) recordSample('');

        try { if (samplingIntervalId) clearInterval(samplingIntervalId); } catch { }
        try { if (dateTimeIntervalId) clearInterval(dateTimeIntervalId); } catch { }
        try { if (uploadAgoIntervalId) clearInterval(uploadAgoIntervalId); } catch { }
        try {
          if (geoWatchId !== null) {
            navigator.geolocation.clearWatch(geoWatchId);
            geoWatchId = null;
          }
        } catch { }

        // Finalize whichever audio mode is active before building the ZIP.
        const videoFinalization = finishSessionVideo();
        if (sessionRole === 'Master') {
          setEndStep('endStepAudioStop', 'Finalizing audio recording', 'working');
          updateEndSessionUi('Finalizing audio...', 'Closing the active microphone safely.', 5);
          try { await stopVoiceControl({ dispose: true }); } catch (e) { console.warn(e); }
          try { await stopContinuousAudioRecording(); } catch (e) { console.error('Final audio stop failed:', e); }
          setEndStep('endStepAudioStop', 'Audio recording finalized', 'done');
        } else {
          setEndStep('endStepAudioStop', 'Audio is off in Slave mode', 'skip');
        }

        try { await releaseWakeLock(); } catch { }

        void getBatteryStatusText().then(status => {
          batteryEndText = status;
          updateStatsTable();
        }).catch(err => console.warn('Could not update final battery status:', err));

        try { displayLogTable(); } catch { }
        try { updateStatsTable(); } catch { }
        try { updateCountTable(); } catch { }
        try { updateToggleDistanceTable(); } catch { }
        try { updateStreetTable(); } catch { }
        try { updateCountryTable(); } catch { }
        try { updateWeatherTable(); } catch { }
        try { updatePhaseTable(); } catch { }

        // Build one audio ZIP for the complete session. Opus is already compressed,
        // so STORE avoids wasting CPU/battery on recompression.
        if (sessionRole === 'Master') {
          setEndStep('endStepAudioZip', 'Creating audio ZIP', 'working');
          try {
            const audioZip = await createAudioZipBlob();
            finalAudioZipBlob = audioZip.blob;
            if (audioZip.blob) {
              setEndStep('endStepAudioZip', `Audio ZIP created (${audioZip.count} segments, ${(audioZip.blob.size / 1024 / 1024).toFixed(1)} MB)`, 'done');
            } else {
              setEndStep('endStepAudioZip', 'No continuous audio was recorded', 'skip');
            }
          } catch (e) {
            console.error('Audio ZIP creation failed:', e);
            setEndStep('endStepAudioZip', `Audio ZIP creation failed: ${e.message || e}`, 'error');
          }
        } else {
          setEndStep('endStepAudioZip', 'No audio ZIP in Slave mode', 'skip');
        }

        await uploadInFlight;
        let reportUploadOk = true;
        setEndStep('endStepJson', 'Uploading JSON', 'working');
        updateEndSessionUi('Uploading report data...', 'JSON', 32);
        try {
          await uploadMinimalJsonToAzure();
          setEndStep('endStepJson', 'JSON uploaded', 'done');
        } catch (e) {
          reportUploadOk = false;
          console.error('Final JSON upload failed:', e);
          setEndStep('endStepJson', 'JSON upload failed / local fallback used', 'error');
        }

        setEndStep('endStepXlsx', 'Uploading XLSX', 'working');
        updateEndSessionUi('Uploading report data...', 'XLSX workbook', 42);
        try {
          await uploadWorkbookToAzure();
          lastXlsxUploadMs = Date.now();
          updateUploadAgo();
          setEndStep('endStepXlsx', 'XLSX uploaded', 'done');
        } catch (e) {
          reportUploadOk = false;
          console.error('Final XLSX upload failed:', e);
          setEndStep('endStepXlsx', 'XLSX upload failed / local fallback used', 'error');
        }

        try {
          const hasTrace = await uploadDriveTrace();
          setEndStep('endStepDriveTrace', hasTrace ? 'GPS trace uploaded' : 'No GPS fixes recorded', hasTrace ? 'done' : 'skip');
        } catch (e) {
          reportUploadOk = false;
          console.error('GPS trace upload failed:', e);
          setEndStep('endStepDriveTrace', 'GPS trace upload failed', 'error');
        }

        const videoUploadOk = await uploadSessionVideo(await videoFinalization);

        let audioUploadOk = true;
        if (finalAudioZipBlob) {
          setEndStep('endStepAudioUpload', 'Uploading audio ZIP', 'working');
          updateEndSessionUi('Uploading audio ZIP...', 'Starting upload', 70);
          try {
            await uploadFinalAudioZip();
            setEndStep('endStepAudioUpload', `Audio ZIP uploaded (${finalAudioZipName})`, 'done');
          } catch (e) {
            audioUploadOk = false;
            console.error('Final audio ZIP upload failed:', e);
            setEndStep('endStepAudioUpload', `Audio ZIP upload failed: ${e.message || e}`, 'error');
            updateEndSessionUi('Audio upload failed', 'Audio segments are still stored locally in this browser. You can retry now.', 70);

            const retryBtn = document.getElementById('retryAudioUploadBtn');
            if (retryBtn) {
              retryBtn.style.display = '';
              retryBtn.onclick = async () => {
                retryBtn.disabled = true;
                retryBtn.textContent = 'Retrying...';
                setEndStep('endStepAudioUpload', 'Retrying audio ZIP upload', 'working');
                try {
                  await uploadFinalAudioZip();
                  setEndStep('endStepAudioUpload', `Audio ZIP uploaded (${finalAudioZipName})`, 'done');
                  updateEndSessionUi(reportUploadOk && videoUploadOk ? 'All data uploaded successfully' : 'Session ended with upload or recording issues', 'See the session status above.', 100);
                  retryBtn.style.display = 'none';
                  markClean();
                } catch (retryErr) {
                  setEndStep('endStepAudioUpload', `Retry failed: ${retryErr.message || retryErr}`, 'error');
                  updateEndSessionUi('Audio upload still failed', 'Audio remains stored locally in this browser. Check network and retry.', 70);
                  retryBtn.disabled = false;
                  retryBtn.textContent = 'Retry audio upload';
                }
              };
            }
          }
        } else {
          setEndStep('endStepAudioUpload', 'No audio ZIP to upload', 'skip');
        }

        if (audioUploadOk && reportUploadOk && videoUploadOk) {
          updateEndSessionUi('All data uploaded successfully', 'Session ended. Reload window to start a new test.', 100);
          const h2 = document.querySelector('#endSessionCard h2');
          if (h2) h2.textContent = 'Session ended';
          try { markClean(); } catch { }
        } else if (audioUploadOk) {
          updateEndSessionUi('Session ended with upload or recording issues', 'See the session status above.', 100);
        }

      } finally {
        const sb = document.getElementById('sidebar');
        const tgl = document.getElementById('toggleSidebar');
        if (sb) sb.style.display = 'none';
        if (tgl) tgl.style.display = 'none';
        console.log('✔ Session shutdown sequence completed');
      }
    }

    async function getBatteryStatusText() {
      try {
        if (!navigator.getBattery) {
          return 'Unavailable';
        }

        const battery = await navigator.getBattery();
        const levelPct = Math.round((battery.level ?? 0) * 100);

        let stateText = 'Unknown';
        if (battery.charging === true) stateText = 'Charging';
        else if (battery.charging === false) stateText = 'Not charging';

        return `${levelPct}% (${stateText})`;
      } catch (err) {
        console.warn('Battery status fetch failed:', err);
        return 'Unavailable';
      }
    }

    let stopSlaveIdleView;

    function startSlaveIdleView() {
      const view = document.getElementById('slaveIdle');
      const clock = document.getElementById('idleTime');
      const distance = document.getElementById('idleDistance');
      const route = view.querySelector('svg');
      const line = route.querySelector('polyline');
      const listeners = new AbortController();
      let timeout, tick, drawnCount = -1;
      let suppressWakeClick = false;

      function drawRoute() {
        drawnCount = positions.length;
        route.style.visibility = drawnCount ? 'visible' : 'hidden';
        if (!drawnCount) return;

        // Fit the entire track in the SVG, correcting longitude scale for latitude.
        let [south, west] = positions[0];
        let north = south, east = west;
        for (const [lat, lon] of positions) {
          south = Math.min(south, lat);
          north = Math.max(north, lat);
          west = Math.min(west, lon);
          east = Math.max(east, lon);
        }
        const xScale = Math.cos((north + south) * Math.PI / 360);
        const scale = Math.min(280 / ((east - west) * xScale), 160 / (north - south));
        const project = ([lat, lon]) => Number.isFinite(scale) ? [
          Math.round(150 + (lon - (west + east) / 2) * xScale * scale),
          Math.round(90 + ((north + south) / 2 - lat) * scale)
        ] : [150, 90];
        const points = [];
        for (const position of positions) {
          const point = project(position).join(',');
          if (point !== points[points.length - 1]) points.push(point);
        }
        line.setAttribute('points', points.join(' '));
        function mark(id, position) {
          const marker = document.getElementById(id);
          const [x, y] = project(position);
          marker.setAttribute('cx', x);
          marker.setAttribute('cy', y);
        }
        mark('idleStart', positions[0]);
        mark('idleCurrent', positions[drawnCount - 1]);
      }

      function refresh() {
        const seconds = startTime == null ? 0 : Math.max(0, Math.floor((Date.now() - startTime) / 1000));
        clock.textContent = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
          .map(value => String(value).padStart(2, '0')).join(':');
        distance.textContent = (totalDist / 1000).toFixed(2) + ' km';
        if (positions.length !== drawnCount) drawRoute();
      }

      function arm() {
        clearTimeout(timeout);
        timeout = setTimeout(() => {
          refresh();
          view.showModal();
          tick = setInterval(refresh, 1000);
        }, 60_000);
      }

      function interact(event) {
        if (event.type === 'pointermove' && !event.movementX && !event.movementY) return;
        // A click can be retargeted to the page after the dialog closes on press.
        if (event.type === 'pointerdown') suppressWakeClick = view.open;
        if (event.type === 'click' && suppressWakeClick && event.detail > 0) {
          suppressWakeClick = false;
          event.preventDefault();
          event.stopImmediatePropagation();
          return;
        }
        if (view.open) {
          // Cancel touchstart itself to suppress the browser's subsequent tap click.
          if (event.type === 'pointerdown' && event.pointerType === 'touch' && 'ontouchstart' in window) return;
          // Consume the wake gesture so it cannot activate a control underneath.
          event.preventDefault();
          event.stopImmediatePropagation();
          clearInterval(tick);
          view.close();
        }
        arm();
      }
      for (const type of ['pointerdown', 'touchstart', 'pointermove', 'wheel', 'keydown', 'click']) {
        window.addEventListener(type, interact, { capture: true, passive: false, signal: listeners.signal });
      }
      view.addEventListener('cancel', interact, { signal: listeners.signal });
      arm();
      return () => {
        listeners.abort();
        clearTimeout(timeout);
        clearInterval(tick);
        view.close();
      };
    }

    function startApp() {
      document.body.dataset.sessionRole = sessionRole;
      document.getElementById('activeSessionMode').textContent = `${sessionRole} mode`;
      void requestWakeLock();

      void getBatteryStatusText().then(status => {
        batteryStartText = status;
        if (!sessionEnded) updateStatsTable();
      }).catch(err => console.warn('Could not update session statistics:', err));
      try {
        initMap();
      } catch (err) {
        showMapUnavailable(err);
      }
      updateDateTime();
      dateTimeIntervalId = setInterval(updateDateTime, 1000);
      updateUploadAgo();
      uploadAgoIntervalId = setInterval(updateUploadAgo, 60 * 1000);
      measureAzureClockOffset();
      startGpsWatch();
      void startSessionVideo();

      if (sessionRole === 'Slave') {
        stopSlaveIdleView = startSlaveIdleView();
        return;
      }
      void ensureMotionAccess().then(() => {
        if (sessionEnded) stopMotionAccess();
      });
      initAccelMonitorUi();
      loadCorrections().catch(err => console.warn('Corrections load failed:', err));
      const configSelect = document.getElementById('buttonConfig');
      configSelect.addEventListener('change', e => buildButtons(e.target.value));
      buildButtons(configSelect.value);
    }

    function startGpsWatch() {
      if (window.isSecureContext === false) {
        showError({ message: 'GPS requires HTTPS on a phone or tablet. Open the secure app link.' });
        return;
      }
      if (!navigator.geolocation) {
        showError({ message: 'This browser does not provide location access.' });
        return;
      }

      setGpsStatus('Waiting for GPS. Allow location access if prompted.');
      let lastSampleMeters = 0;
      let lastSampleTimeMs = 0;
      function takeGpsSample() {
        recordSample('');
        lastSampleMeters = totalDist;
        lastSampleTimeMs = Date.now();
      }
      geoWatchId = navigator.geolocation.watchPosition(pos => {
        if (sessionEnded) return;
        try {
          showPosition(pos);
          setGpsStatus('GPS active. Location is being recorded.');
        } catch (err) {
          console.warn('GPS display update failed:', err);
          setGpsStatus('GPS position received. The live display could not be updated.');
        }
        if (!lastSampleTimeMs && lastPos) takeGpsSample();
      }, error => {
        if (!sessionEnded) showError(error);
      }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 });
      samplingIntervalId = setInterval(() => {
        if (sessionEnded) return;
        const now = Date.now();
        updateGpsFixDetails(now);
        if (!lastPos || samplingTable.at(-1)?.gpsTimestampMs === lastPos.ts) return;
        if (totalDist - lastSampleMeters >= 25 || now - lastSampleTimeMs >= 10_000) takeGpsSample();
      }, 2_000);
    }

    // ─────────────────────────────────────────────
    // Audio modes: Azure voice control OR continuous raw audio recording.
    // They are intentionally mutually exclusive.
    // ─────────────────────────────────────────────
    let recognizer = null;
    let recogniserRunning = false;

    let audioRecorder = null;
    let audioRecorderStream = null;
    let audioRecorderChunks = [];
    let audioRecordingRunning = false;
    let audioSegmentStartMs = 0;
    let audioSegmentTimerId = null;
    let audioRecordingUiTimerId = null;
    let audioRecordingStartedMs = 0;
    let audioSegmentSerial = 0;
    let audioStopPromise = null;
    let finalAudioZipBlob = null;
    let finalAudioZipName = '';

    const AUDIO_SEGMENT_MS = 5 * 60 * 1000;
    const AUDIO_BITRATE = 32000;
    const AUDIO_DB_NAME = 'AnnotatorAudioDB';
    const AUDIO_DB_VERSION = 1;
    const AUDIO_STORE = 'segments';

    function formatAudioClock(ms) {
      const totalSec = Math.max(0, Math.floor(ms / 1000));
      const h = String(Math.floor(totalSec / 3600)).padStart(2, '0');
      const m = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
      const sec = String(totalSec % 60).padStart(2, '0');
      return `${h}:${m}:${sec}`;
    }

    function formatAudioFileTime(ms) {
      const d = new Date(ms);
      const pad = n => String(n).padStart(2, '0');
      return `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
    }

    function setAudioModeUi() {
      const micBtn = document.getElementById('micToggle');
      if (micBtn) micBtn.textContent = recogniserRunning ? 'Stop voice control' : 'Start voice control';
      if (micLamp) micLamp.style.background = recogniserRunning ? '#f44336' : '#888';

      if (audioRecordToggle) {
        audioRecordToggle.textContent = audioRecordingRunning
          ? 'Stop continuous audio recording'
          : 'Start continuous audio recording';
      }
      if (recordingLamp) recordingLamp.style.background = audioRecordingRunning ? '#f44336' : '#888';

      if (!audioRecordingRunning && audioRecordingStatus) {
        audioRecordingStatus.textContent = 'Audio recording off';
      }
    }

    function updateAudioRecordingTimer() {
      if (!audioRecordingRunning || !audioRecordingStatus) return;
      const elapsed = Date.now() - audioRecordingStartedMs;
      audioRecordingStatus.textContent = `REC ${formatAudioClock(elapsed)} · 5 min segments`;
    }

    function openAudioDb() {
      return new Promise((resolve, reject) => {
        const req = indexedDB.open(AUDIO_DB_NAME, AUDIO_DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(AUDIO_STORE)) {
            const store = db.createObjectStore(AUDIO_STORE, { keyPath: 'id' });
            store.createIndex('session', 'session', { unique: false });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('Could not open audio IndexedDB'));
      });
    }

    async function saveAudioSegmentToDb(record) {
      const db = await openAudioDb();
      try {
        await new Promise((resolve, reject) => {
          const tx = db.transaction(AUDIO_STORE, 'readwrite');
          tx.objectStore(AUDIO_STORE).put(record);
          tx.oncomplete = resolve;
          tx.onerror = () => reject(tx.error || new Error('Audio segment IndexedDB write failed'));
          tx.onabort = () => reject(tx.error || new Error('Audio segment IndexedDB write aborted'));
        });
      } finally {
        db.close();
      }
    }

    async function getAudioSegmentsForSession() {
      const db = await openAudioDb();
      try {
        return await new Promise((resolve, reject) => {
          const tx = db.transaction(AUDIO_STORE, 'readonly');
          const idx = tx.objectStore(AUDIO_STORE).index('session');
          const req = idx.getAll(reportBaseName);
          req.onsuccess = () => {
            const rows = req.result || [];
            rows.sort((a, b) => a.segmentNo - b.segmentNo);
            resolve(rows);
          };
          req.onerror = () => reject(req.error || new Error('Could not read audio segments'));
        });
      } finally {
        db.close();
      }
    }

    async function clearAudioSegmentsForSession() {
      const rows = await getAudioSegmentsForSession();
      if (!rows.length) return;
      const db = await openAudioDb();
      try {
        await new Promise((resolve, reject) => {
          const tx = db.transaction(AUDIO_STORE, 'readwrite');
          const store = tx.objectStore(AUDIO_STORE);
          rows.forEach(r => store.delete(r.id));
          tx.oncomplete = resolve;
          tx.onerror = () => reject(tx.error || new Error('Could not clear uploaded audio segments'));
        });
      } finally {
        db.close();
      }
    }

    function chooseAudioMimeType() {
      const candidates = [
        'audio/webm;codecs=opus',
        'audio/ogg;codecs=opus',
        'audio/mp4;codecs=mp4a.40.2',
        'audio/mp4'
      ];
      for (const type of candidates) {
        if (window.MediaRecorder?.isTypeSupported?.(type)) return type;
      }
      return '';
    }

    function extensionForAudioMime(type) {
      const t = String(type || '').toLowerCase();
      if (t.includes('ogg')) return 'ogg';
      if (t.includes('mp4')) return 'm4a';
      return 'webm';
    }

    async function stopVoiceControl({ dispose = true } = {}) {
      if (!recognizer) {
        recogniserRunning = false;
        setAudioModeUi();
        return;
      }

      const r = recognizer;
      await new Promise(resolve => {
        if (!recogniserRunning) return resolve();
        try {
          r.stopContinuousRecognitionAsync(
            () => resolve(),
            err => {
              console.warn('Voice control stop error:', err);
              resolve();
            }
          );
        } catch (e) {
          console.warn('Voice control stop exception:', e);
          resolve();
        }
      });

      recogniserRunning = false;
      if (dispose) {
        try { r.close(); } catch { }
        if (recognizer === r) recognizer = null;
      }
      setAudioModeUi();
    }

    async function startVoiceControl() {
      if (audioRecordingRunning) {
        await stopContinuousAudioRecording();
      }

      if (!recognizer) {
        await initAzureSpeech();
      }
      if (!recognizer) throw new Error('Azure speech recognizer could not be initialized');
      if (recogniserRunning) return;

      await new Promise((resolve, reject) => {
        recognizer.startContinuousRecognitionAsync(
          () => resolve(),
          err => reject(err instanceof Error ? err : new Error(String(err)))
        );
      });
      recogniserRunning = true;
      setAudioModeUi();
    }

    async function startAudioSegment() {
      if (!audioRecordingRunning || !audioRecorderStream) return;

      const mimeType = chooseAudioMimeType();
      const options = { audioBitsPerSecond: AUDIO_BITRATE };
      if (mimeType) options.mimeType = mimeType;

      audioRecorderChunks = [];
      audioSegmentStartMs = Date.now();
      const thisSegmentNo = ++audioSegmentSerial;

      audioRecorder = new MediaRecorder(audioRecorderStream, options);
      audioRecorder.ondataavailable = e => {
        if (e.data && e.data.size > 0) audioRecorderChunks.push(e.data);
      };

      audioRecorder.onerror = e => {
        console.error('MediaRecorder error:', e.error || e);
        if (recordingLamp) recordingLamp.style.background = '#ffc107';
      };

      audioRecorder.onstop = async () => {
        const endMs = Date.now();
        const actualMime = audioRecorder?.mimeType || mimeType || audioRecorderChunks[0]?.type || 'audio/webm';
        const blob = new Blob(audioRecorderChunks, { type: actualMime });
        const ext = extensionForAudioMime(actualMime);
        const filename = `audio_${String(thisSegmentNo).padStart(4, '0')}_${formatAudioFileTime(audioSegmentStartMs)}-${formatAudioFileTime(endMs)}.${ext}`;

        try {
          if (blob.size > 0) {
            await saveAudioSegmentToDb({
              id: `${reportBaseName}:${String(thisSegmentNo).padStart(6, '0')}`,
              session: reportBaseName,
              segmentNo: thisSegmentNo,
              startMs: audioSegmentStartMs,
              endMs,
              mimeType: actualMime,
              filename,
              size: blob.size,
              blob
            });
            console.log(`✔ Audio segment saved locally: ${filename} (${blob.size} bytes)`);
          }
        } catch (err) {
          console.error('Failed to save audio segment locally:', err);
          if (recordingLamp) recordingLamp.style.background = '#ffc107';
        } finally {
          audioRecorderChunks = [];
          audioRecorder = null;
          if (audioRecordingRunning) {
            try { await startAudioSegment(); } catch (err) { console.error('Could not start next audio segment:', err); }
          }
        }
      };

      audioRecorder.start();
      clearTimeout(audioSegmentTimerId);
      audioSegmentTimerId = setTimeout(() => {
        if (audioRecorder && audioRecorder.state === 'recording') audioRecorder.stop();
      }, AUDIO_SEGMENT_MS);
    }

    async function startContinuousAudioRecording() {
      if (audioRecordingRunning) return;
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
        throw new Error('Continuous audio recording is not supported by this browser');
      }

      await stopVoiceControl({ dispose: true });

      audioRecorderStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: { ideal: 1 },
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        },
        video: false
      });

      audioRecordingRunning = true;
      audioRecordingStartedMs = Date.now();
      setAudioModeUi();
      updateAudioRecordingTimer();
      clearInterval(audioRecordingUiTimerId);
      audioRecordingUiTimerId = setInterval(updateAudioRecordingTimer, 1000);
      await startAudioSegment();
    }

    async function stopContinuousAudioRecording() {
      if (audioStopPromise) return audioStopPromise;
      if (!audioRecordingRunning && !audioRecorder) {
        setAudioModeUi();
        return;
      }

      audioStopPromise = (async () => {
        audioRecordingRunning = false;
        clearTimeout(audioSegmentTimerId);
        audioSegmentTimerId = null;
        clearInterval(audioRecordingUiTimerId);
        audioRecordingUiTimerId = null;

        if (audioRecorder && audioRecorder.state !== 'inactive') {
          await new Promise(resolve => {
            const current = audioRecorder;
            const originalStop = current.onstop;
            current.onstop = async ev => {
              try { if (originalStop) await originalStop.call(current, ev); }
              finally { resolve(); }
            };
            try { current.stop(); } catch { resolve(); }
          });
        }

        if (audioRecorderStream) {
          try { audioRecorderStream.getTracks().forEach(t => t.stop()); } catch { }
          audioRecorderStream = null;
        }
        setAudioModeUi();
      })();

      try {
        await audioStopPromise;
      } finally {
        audioStopPromise = null;
      }
    }

    document.getElementById('micToggle').onclick = async () => {
      try {
        if (recogniserRunning) await stopVoiceControl({ dispose: true });
        else await startVoiceControl();
      } catch (err) {
        console.error('Voice control toggle failed:', err);
        if (micLamp) micLamp.style.background = '#ffc107';
        alert(`Voice control could not start: ${err.message || err}`);
      }
    };

    audioRecordToggle?.addEventListener('click', async () => {
      try {
        if (audioRecordingRunning) await stopContinuousAudioRecording();
        else await startContinuousAudioRecording();
      } catch (err) {
        console.error('Continuous audio recording toggle failed:', err);
        if (recordingLamp) recordingLamp.style.background = '#ffc107';
        if (audioRecordingStatus) audioRecordingStatus.textContent = 'Audio recording error';
        alert(`Continuous audio recording could not start: ${err.message || err}`);
      }
    });

    setAudioModeUi();

    function handleDeviceMotion(event) {
      // Prefer gravity-free acceleration
      let ax = event.acceleration?.x;
      let ay = event.acceleration?.y;
      let az = event.acceleration?.z;

      // Fallback if acceleration is null
      if (ax == null || ay == null || az == null) {
        ax = event.accelerationIncludingGravity?.x ?? 0;
        ay = event.accelerationIncludingGravity?.y ?? 0;
        az = event.accelerationIncludingGravity?.z ?? 0;

        // Very slow baseline tracker to remove static gravity/bias
        const alphaBase = 0.02;
        accelBaseline.x = (1 - alphaBase) * accelBaseline.x + alphaBase * ax;
        accelBaseline.y = (1 - alphaBase) * accelBaseline.y + alphaBase * ay;
        accelBaseline.z = (1 - alphaBase) * accelBaseline.z + alphaBase * az;

        ax -= accelBaseline.x;
        ay -= accelBaseline.y;
        az -= accelBaseline.z;
      }

      // Smooth slightly to suppress sensor noise
      const alpha = 0.25;
      accelSmoothed.x = (1 - alpha) * accelSmoothed.x + alpha * ax;
      accelSmoothed.y = (1 - alpha) * accelSmoothed.y + alpha * ay;
      accelSmoothed.z = (1 - alpha) * accelSmoothed.z + alpha * az;

      // Portrait, upright, back camera forward:
      // lateral ~ x
      // longitudinal ~ z or -z depending on sign convention
      const lateral = accelSmoothed.x;
      const longitudinal = -accelSmoothed.z; // flip if road test shows opposite sign

      currentAccel = {
        x: accelSmoothed.x,
        y: accelSmoothed.y,
        z: accelSmoothed.z,
        lateral,
        longitudinal,
        ts: Date.now()
      };

      checkAutoAccelerationIssues();
    }

    function checkAutoAccelerationIssues() {
      const now = Date.now();

      if (
        accelAutoState.lateralEnabled &&
        Math.abs(currentAccel.lateral) >= accelAutoState.lateralThreshold &&
        now - accelAutoState.lastLateralLogTs >= accelAutoState.cooldownMs
      ) {
        document.getElementById('textBox').value =
          `Auto lateral acceleration event: ${currentAccel.lateral.toFixed(2)} m/s² (threshold ${accelAutoState.lateralThreshold.toFixed(2)})`;

        logButton('Auto lateral acceleration threshold exceeded', true);
        accelAutoState.lastLateralLogTs = now;
      }

      if (
        accelAutoState.longitudinalEnabled &&
        Math.abs(currentAccel.longitudinal) >= accelAutoState.longitudinalThreshold &&
        now - accelAutoState.lastLongitudinalLogTs >= accelAutoState.cooldownMs
      ) {
        document.getElementById('textBox').value =
          `Auto longitudinal acceleration event: ${currentAccel.longitudinal.toFixed(2)} m/s² (threshold ${accelAutoState.longitudinalThreshold.toFixed(2)})`;

        logButton('Auto longitudinal acceleration threshold exceeded', true);
        accelAutoState.lastLongitudinalLogTs = now;
      }
    }

    function initAccelMonitorUi() {
      const latToggle = document.getElementById('autoLatToggle');
      const lonToggle = document.getElementById('autoLonToggle');
      const latThr = document.getElementById('autoLatThreshold');
      const lonThr = document.getElementById('autoLonThreshold');
      const live = document.getElementById('accelLiveReadout');

      latToggle?.addEventListener('change', async () => {
        accelAutoState.lateralEnabled = latToggle.checked;
        accelAutoState.lateralThreshold = Number(latThr.value) || 0;
        if (latToggle.checked) await ensureMotionAccess();
      });

      lonToggle?.addEventListener('change', async () => {
        accelAutoState.longitudinalEnabled = lonToggle.checked;
        accelAutoState.longitudinalThreshold = Number(lonThr.value) || 0;
        if (lonToggle.checked) await ensureMotionAccess();
      });

      latThr?.addEventListener('input', () => {
        accelAutoState.lateralThreshold = Number(latThr.value) || 0;
      });

      lonThr?.addEventListener('input', () => {
        accelAutoState.longitudinalThreshold = Number(lonThr.value) || 0;
      });

      setInterval(() => {
        if (!live) return;
        live.textContent =
          `Lateral: ${currentAccel.lateral.toFixed(2)} m/s² | ` +
          `Longitudinal: ${currentAccel.longitudinal.toFixed(2)} m/s²`;
      }, 250);
    }

    function loadCorrections() {
      return fetch('config/corrections.csv')
        .then(r => r.ok ? r.text() : Promise.reject('CSV load failed'))
        .then(csv => {
          const { data } = Papa.parse(csv, { header: true, skipEmptyLines: true });
          data.forEach(({ misheard, correct }) => {
            if (misheard && correct) corrections[misheard.trim().toLowerCase()] = correct.trim();
          });
        });
    }

    function applyCorrections(text) {
      return text.replace(/\b\w+\b/g, w => corrections[w.toLowerCase()] || w);
    }

    function handlePhaseForAutoIssue(newPhase) {
      const now = Date.now();

      // First ever phase: just initialize, no issue
      if (lastLoggedPhase === null) {
        lastLoggedPhase = newPhase;
        phaseCandidate = null;
        phaseCandidateSince = 0;
        return;
      }

      // No change vs accepted phase → clear any pending candidate
      if (newPhase === lastLoggedPhase) {
        phaseCandidate = null;
        phaseCandidateSince = 0;
        return;
      }

      // Phase differs: start (or continue) candidate timer
      if (phaseCandidate !== newPhase) {
        phaseCandidate = newPhase;
        phaseCandidateSince = now;
        return; // not stable long enough yet
      }

      // Candidate is still the same; has it been stable long enough?
      if ((now - phaseCandidateSince) >= PHASE_HYST_MS) {
        // Commit the change
        lastLoggedPhase = phaseCandidate;

        // Log it as a normal (non-red) issue
        logButton(`Phase changed to ${lastLoggedPhase}`, false);

        // Reset candidate
        phaseCandidate = null;
        phaseCandidateSince = 0;
      }
    }

    function formatLocalTimestamp(d = new Date()) {
      const pad = (n, w = 2) => String(n).padStart(w, '0');
      return (
        `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
        `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.` +
        `${pad(d.getMilliseconds(), 3)}`
      );
    }

    function formatLocalTimestamp(d = new Date()) {
      // Always handle undefined / non-Date input safely
      const dt = (d instanceof Date) ? d : new Date(d);

      const pad = n => String(n).padStart(2, '0');
      const YYYY = dt.getFullYear();
      const MM = pad(dt.getMonth() + 1);
      const DD = pad(dt.getDate());
      const hh = pad(dt.getHours());
      const mm = pad(dt.getMinutes());
      const ss = pad(dt.getSeconds());

      return `${YYYY}-${MM}-${DD} ${hh}:${mm}:${ss}`;
    }

    function updateCountryTable() {
      const countryDistancesFromSampling = buildDistanceSummaryFromSampling('country');

      let html = `
    <tr>
      <th>Country</th>
      <th>Distance (km)</th>
      <th>Distance (%)</th>
      <th>No of issues</th>
    </tr>`;

      const countriesToShow = Object.keys(countryDistancesFromSampling);

      if (countriesToShow.length === 0) {
        html += `<tr><td colspan="4">&nbsp;</td></tr>`;
        countryTable.innerHTML = html;
        return;
      }

      countriesToShow.forEach(c => {
        const meters = countryDistancesFromSampling[c] || 0;
        const km = (meters / 1000).toFixed(1);
        const pct = totalDist > 0
          ? ((meters / totalDist) * 100).toFixed(1)
          : '0.0';
        const count = countryRedCounts[c] || 0;

        html += `
      <tr>
        <td>${c}</td>
        <td>${km}</td>
        <td>${pct}%</td>
        <td>${count}</td>
      </tr>`;
      });

      countryTable.innerHTML = html;
    }

    function stripHotWord(text) {
      const match = text.match(/^\s*annotator[,:]?\s*/i);   // any leading spaces
      if (!match) return null;                              // ← hot‑word not found
      return text.slice(match[0].length).trim();            // rest of the phrase
    }

    async function initAzureSpeech() {
      console.log('initAzureSpeech started');
      const warn = msg => console.warn('Speech init:', msg);

      if (!window.SpeechSDK) {
        warn('SpeechSDK global missing – script failed to load?');
        micLamp.style.background = '#ffc107';
        return;
      }

      try {
        const speechConfig = SpeechSDK.SpeechConfig.fromSubscription(
          AZURE_KEY, AZURE_REGION
        );
        speechConfig.speechRecognitionLanguage = 'en-US';
        speechConfig.setProperty(
          SpeechSDK.PropertyId.SpeechServiceResponse_PostProcessingOption,
          'TrueText'
        );

        const audioConfig = SpeechSDK.AudioConfig.fromDefaultMicrophoneInput();
        recognizer = new SpeechSDK.SpeechRecognizer(speechConfig, audioConfig);
      } catch (e) {
        warn(e);
        recognizer = null;
        micLamp.style.background = '#ffc107';
        return;
      }

      recognizer.sessionStarted = () => {
        recogniserRunning = true;
        setAudioModeUi();
      };
      recognizer.sessionStopped = () => {
        recogniserRunning = false;
        setAudioModeUi();
      };
      recognizer.canceled = (_, e) => {
        warn('Canceled: ' + e.errorDetails);
        recogniserRunning = false;
        micLamp.style.background = '#ffc107';
      };

      recognizer.recognizing = (_, e) => {
        const draft = stripHotWord(e.result.text);
        if (draft) {
          textBox.value = draft + ' [draft]';
        }
      };

      recognizer.recognized = (_, e) => {
        if (e.result.reason !== SpeechSDK.ResultReason.RecognizedSpeech) return;
        const cleaned = stripHotWord(e.result.text);
        if (cleaned) {
          textBox.value = cleaned;
          logButton('Manual annotation', false);
        }
      };
    }

    /* ─────────────────────────────────────────────
       OSM / speed-limit helpers
       ───────────────────────────────────────────── */

    let osmLookupSeq = 0;
    let lastOsmLookupMs = 0;
    let osmRetryAfter = 0;
    let lastOsmLookupPos = null;

    const OSM_MIN_INTERVAL_MS = 1000; // avoid hammering Nominatim
    const OSM_MIN_DISTANCE_M = 10;   // avoid repeated lookup at same place

    const osmCache = new Map();

    let acceptedLegalSpeed = null;
    let candidateLegalSpeed = null;
    let candidateLegalSpeedSince = 0;
    let candidateLegalSpeedStartDist = 0;

    const SPEED_LIMIT_HYST_MS = 2500; // require stable new limit for 8 s
    const SPEED_LIMIT_HYST_M = 30;   // or after 80 m of travel

    function roundedCoordKey(lat, lon, decimals = 4) {
      // 4 decimals ≈ 11 m latitude, enough to reduce duplicate lookups
      return `${lat.toFixed(decimals)},${lon.toFixed(decimals)}`;
    }

    function shouldLookupOsm(lat, lon) {
      const now = Date.now();

      if (now < osmRetryAfter || now - lastOsmLookupMs < OSM_MIN_INTERVAL_MS) {
        return false;
      }

      if (lastOsmLookupPos) {
        const d = calculateDistance(
          lastOsmLookupPos.lat,
          lastOsmLookupPos.lon,
          lat,
          lon
        );

        if (d < OSM_MIN_DISTANCE_M) {
          return false;
        }
      }

      return true;
    }

    async function updateOsmContext(lat, lon, gpsTs) {
      lastOsmLookupMs = Date.now();
      lastOsmLookupPos = { lat, lon };

      const key = roundedCoordKey(lat, lon);

      let data = osmCache.get(key);
      const seq = ++osmLookupSeq;

      if (!data) {
        const url =
          `https://nominatim.openstreetmap.org/reverse` +
          `?format=jsonv2` +
          `&addressdetails=1` +
          `&extratags=1` +
          `&zoom=18` +
          `&lat=${encodeURIComponent(lat)}` +
          `&lon=${encodeURIComponent(lon)}`;

        try {
          const resp = await fetch(url, { signal: AbortSignal.timeout(15000) });
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          data = await resp.json();
          if (data.error) throw new Error(data.error);
        } catch (error) {
          if (seq !== osmLookupSeq) return;
          // Allow a retry at the same location without querying on every GPS fix.
          lastOsmLookupPos = null;
          osmRetryAfter = Date.now() + 60_000;
          throw error;
        }
        osmCache.set(key, data);
      }

      // Ignore older slow responses that arrive after a newer lookup
      if (seq !== osmLookupSeq) {
        return;
      }

      applyOsmContext(data, lat, lon, gpsTs);
    }

    function getCandidateMaxSpeedTag(tags) {
      if (!tags) {
        return {
          raw: null,
          source: 'missing',
          directional: false
        };
      }

      if (tags.maxspeed) {
        return {
          raw: tags.maxspeed,
          source: 'maxspeed',
          directional: false
        };
      }

      const fwd = tags['maxspeed:forward'];
      const bwd = tags['maxspeed:backward'];

      if (fwd && bwd && fwd === bwd) {
        return {
          raw: fwd,
          source: 'maxspeed:forward/backward equal',
          directional: false
        };
      }

      if (fwd || bwd) {
        return {
          raw: null,
          source: 'directional maxspeed present, but direction unknown',
          directional: true,
          forward: fwd || null,
          backward: bwd || null
        };
      }

      if (tags['maxspeed:conditional']) {
        return {
          raw: null,
          source: 'conditional maxspeed present',
          conditional: tags['maxspeed:conditional']
        };
      }

      return {
        raw: null,
        source: 'missing',
        directional: false
      };
    }

    function implicitSpeedLimitKmh(tag, countryCode = '') {
      const t = String(tag || '').toLowerCase();

      // Conservative initial defaults. Extend only where you are confident.
      const table = {
        'se:urban': 50,
        'se:rural': 70
      };

      return table[t] ?? null;
    }

    function parseMaxSpeedTag(raw, countryCode = '') {
      if (!raw) {
        return {
          valueKmh: null,
          raw: '',
          confidence: 'none',
          reason: 'missing'
        };
      }

      const tag = String(raw).trim().toLowerCase();

      if (tag === 'none') {
        return {
          valueKmh: null,
          raw,
          confidence: 'known',
          reason: 'no fixed limit'
        };
      }

      if (tag === 'signals' || tag === 'variable') {
        return {
          valueKmh: null,
          raw,
          confidence: 'variable',
          reason: 'variable/signals'
        };
      }

      if (tag === 'walk') {
        return {
          valueKmh: 7,
          raw,
          confidence: 'estimated',
          reason: 'walk speed estimate'
        };
      }

      // Example: "50 mph"
      let m = tag.match(/^(\d+(?:\.\d+)?)\s*mph$/);
      if (m) {
        return {
          valueKmh: Math.round(Number(m[1]) * 1.60934),
          raw,
          confidence: 'converted',
          reason: 'mph converted to km/h'
        };
      }

      // Example: "20 knots"
      m = tag.match(/^(\d+(?:\.\d+)?)\s*knots?$/);
      if (m) {
        return {
          valueKmh: Math.round(Number(m[1]) * 1.852),
          raw,
          confidence: 'converted',
          reason: 'knots converted to km/h'
        };
      }

      // Example: "50", "50 km/h", "50kmh"
      m = tag.match(/^(\d+(?:\.\d+)?)(?:\s*km\/?h)?$/);
      if (m) {
        return {
          valueKmh: Math.round(Number(m[1])),
          raw,
          confidence: 'explicit',
          reason: 'numeric'
        };
      }

      // Example: "SE:urban"
      const implicit = implicitSpeedLimitKmh(tag, countryCode);
      if (implicit != null) {
        return {
          valueKmh: implicit,
          raw,
          confidence: 'implicit',
          reason: 'country/context default'
        };
      }

      return {
        valueKmh: null,
        raw,
        confidence: 'unknown',
        reason: 'unparsed'
      };
    }

    function updateLegalSpeedWithHysteresis(parsed) {
      const proposed = parsed.valueKmh;
      const now = Date.now();

      // Do not immediately clear the sign because one lookup missed maxspeed.
      if (proposed == null) {
        if (legalSpeedEl) {
          legalSpeedEl.title =
            `${parsed.raw || 'missing'} | ${parsed.confidence}: ${parsed.reason}`;
        }
        return;
      }

      if (acceptedLegalSpeed === null) {
        acceptedLegalSpeed = proposed;
        currentLegalSpeed = proposed;
        legalSpeedEl.textContent = String(proposed);
        lastLimit = proposed;
        return;
      }

      if (proposed === acceptedLegalSpeed) {
        candidateLegalSpeed = null;
        candidateLegalSpeedSince = 0;
        candidateLegalSpeedStartDist = 0;
        return;
      }

      if (candidateLegalSpeed !== proposed) {
        candidateLegalSpeed = proposed;
        candidateLegalSpeedSince = now;
        candidateLegalSpeedStartDist = totalDist;
        return;
      }

      const stableLongEnough =
        now - candidateLegalSpeedSince >= SPEED_LIMIT_HYST_MS;

      const movedEnough =
        totalDist - candidateLegalSpeedStartDist >= SPEED_LIMIT_HYST_M;

      if (stableLongEnough || movedEnough) {
        acceptedLegalSpeed = proposed;
        currentLegalSpeed = proposed;
        legalSpeedEl.textContent = String(proposed);

        if (lastLimit !== null && proposed !== lastLimit) {
          limitChanges++;
        }

        lastLimit = proposed;

        candidateLegalSpeed = null;
        candidateLegalSpeedSince = 0;
        candidateLegalSpeedStartDist = 0;
      }
    }

    function applyOsmContext(data, lat, lon, gpsTs) {
      const tags = data.extratags || {};

      const rawRt =
        tags.highway ||
        data.type ||
        'unknown';

      const displayRt =
        allowedRoadTypes.has(rawRt)
          ? rawRt
          : 'Other';

      currentRoadType = displayRt;
      currentOsmRoadTypeRaw = rawRt;

      const isBridge = tags.bridge === 'yes';

      const isRoundabout =
        tags.junction === 'roundabout' ||
        tags.highway === 'mini_roundabout';

      const isTrafficLight =
        tags.highway === 'traffic_signals';

      const isTunnel =
        tags.tunnel === 'yes';

      if (isRoundabout && !lastWasRoundabout) {
        roundaboutCount++;
      }

      if (isTrafficLight && !lastWasTrafficLight) {
        trafficLightCount++;
      }

      if (isTunnel && !lastWasTunnel) {
        tunnelCount++;
      }

      lastWasRoundabout = isRoundabout;
      lastWasTrafficLight = isTrafficLight;
      lastWasBridge = isBridge;
      lastWasTunnel = isTunnel;

      if (tags.bridge === 'yes') {
        bridgeStreak++;
        if (bridgeStreak === 8) {
          bridgeCount++;
        }
      } else {
        bridgeStreak = 0;
      }

      const speedCandidate = getCandidateMaxSpeedTag(tags);

      const parsedSpeed = parseMaxSpeedTag(
        speedCandidate.raw,
        data.address?.country_code
      );

      // Classification uses the actual speed found in this OSM lookup,
      // not a stale accepted/displayed value from an earlier road segment.
      latestOsmSpeedForRoadCategory = parsedSpeed.valueKmh != null
        ? Number(parsedSpeed.valueKmh)
        : null;

      updateLegalSpeedWithHysteresis(parsedSpeed);

      if (legalSpeedEl) {
        legalSpeedEl.title =
          `${speedCandidate.source || 'unknown'} | ` +
          `${parsedSpeed.raw || 'missing'} | ` +
          `${parsedSpeed.confidence}: ${parsedSpeed.reason}`;
      }

      updateRoadCategoryDisplay();

      if (allowedRoadTypes.has(rawRt)) {
        roadTypes.add(rawRt);
      }

      const street =
        data.address?.road ||
        data.address?.pedestrian ||
        data.address?.footway ||
        'Unknown street';

      const city =
        data.address?.city ||
        data.address?.town ||
        data.address?.village ||
        'Unknown city';

      const country =
        data.address?.country ||
        'Unknown country';

      if (initialCountry === null && country) {
        initialCountry = country;
      }

      streetCityEl.replaceChildren(
        `Street: ${street}`, document.createElement('br'),
        `City: ${city}`, document.createElement('br'), `Country: ${country}`
      );

      if (lastCountry === null) {
        lastCountry = country;
        pendingCountry = null;
        pendingCountryStartDist = 0;
      } else if (country === lastCountry) {
        pendingCountry = null;
        pendingCountryStartDist = 0;
      } else {
        if (pendingCountry !== country) {
          pendingCountry = country;
          pendingCountryStartDist = totalDist;
        } else {
          const deltaM = totalDist - pendingCountryStartDist;

          if (deltaM >= COUNTRY_HYST_M) {
            logButton(`Entered ${country}`, false);
            lastCountry = country;
            pendingCountry = null;
            pendingCountryStartDist = 0;
          }
        }
      }

      if (city !== lastCity) {
        lastCity = city;
        citySet.add(city);
      }

      maybeUpdateTables();
    }

    function showMapUnavailable(error) {
      const status = document.getElementById('mapStatus');
      if (status.hidden) console.warn('Map unavailable:', error);
      status.textContent = 'Map unavailable. GPS can still log your route.';
      status.hidden = false;
    }

    function initMap() {
      map = L.map('map', {
        zoomControl: false,
        scrollWheelZoom: false,
        doubleClickZoom: false,
        touchZoom: false,
        boxZoom: false,
        keyboard: false,
        dragging: false,   // ⟵ blocks mouse & touch drag
        tap: false    // ⟵ blocks iOS “tap-drag” panning
      }).setView([0, 0], 2);

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap contributors'
      }).addTo(map);

      trackLine = L.polyline([], { weight: 4 }).addTo(map);
    }

    /* ── Street-view radius map ───────────────── */
    function initMap2() {
      map2 = L.map('map2', {
        zoomControl: false,
        scrollWheelZoom: false,
        doubleClickZoom: false,
        touchZoom: false,
        boxZoom: false,
        keyboard: false,
        dragging: false,
        tap: false,
        attributionControl: false
      }).setView([0, 0], 18);

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap contributors'
      }).addTo(map2);

      circle2 = L.circle([0, 0], { radius: 100, color: 'blue', fillOpacity: 0.1 }).addTo(map2);
      currentPosMarker2 = L.circleMarker([0, 0], { radius: 8, color: 'red', fillColor: 'red', fillOpacity: 1 }).addTo(map2);
    }

    function initCharts() {
      distanceChart = new Chart(document.getElementById('distanceChart').getContext('2d'), { type: 'line', data: { labels: timeData, datasets: [{ label: 'Distance (km)', data: distData, fill: false, tension: 0.1 }] }, options: { responsive: true, scales: { x: { type: 'time', time: { unit: 'minute', tooltipFormat: 'HH:mm:ss' } }, y: { beginAtZero: true } } } });
      speedChart = new Chart(document.getElementById('speedChart').getContext('2d'), { type: 'line', data: { labels: distData, datasets: [{ label: 'Speed (km/h)', data: speedData, fill: false, tension: 0.1 }] }, options: { responsive: true, scales: { x: { type: 'linear', title: { display: true, text: 'Distance (km)' } }, y: { beginAtZero: true, title: { display: true, text: 'Speed (km/h)' } } } } });
    }

    let sessionVideo = null;
    let sessionVideoIssue = '';

    function showSessionVideoStatus(message) {
      const status = document.getElementById('videoStatus');
      status.hidden = false;
      status.textContent = message;
    }

    async function startSessionVideo() {
      if (!wantsSessionVideo) return;
      let stream;
      showSessionVideoStatus('Requesting camera access for video recording…');
      try {
        if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder !== 'function') {
          throw new Error('Video recording is unavailable in this browser context.');
        }
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { exact: 5 }
          }
        });
        if (sessionEnded) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }
        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack?.getSettings().frameRate !== 5) throw new Error('Camera did not confirm 5 fps');

        const recorder = new MediaRecorder(stream, { videoBitsPerSecond: 500_000 });
        const chunks = [];
        recorder.addEventListener('dataavailable', event => {
          if (event.data.size) chunks.push(event.data);
        });
        const done = new Promise(resolve => recorder.addEventListener('stop', () => {
          stream.getTracks().forEach(track => track.stop());
          const type = recorder.mimeType || chunks[0]?.type;
          resolve(chunks.length && type ? new Blob(chunks, { type }) : null);
        }, { once: true }));
        const interrupted = () => {
          if (sessionEnded) return;
          sessionVideoIssue = 'Video recording was interrupted.';
          showSessionVideoStatus(sessionVideoIssue);
          if (recorder.state !== 'inactive') recorder.stop();
        };
        recorder.addEventListener('error', interrupted);
        videoTrack.addEventListener('ended', interrupted);
        recorder.start(10_000);
        sessionVideo = { recorder, done };
        markDirty();
        showSessionVideoStatus('Recording video (5 fps)');
      } catch (error) {
        stream?.getTracks().forEach(track => track.stop());
        if (sessionEnded) return;
        sessionVideoIssue = 'Could not start 5 fps video. Check camera permission and support.';
        showSessionVideoStatus(sessionVideoIssue);
        console.warn('Session video unavailable:', error);
      }
    }

    async function finishSessionVideo() {
      if (!sessionVideo) return null;
      const { recorder, done } = sessionVideo;
      if (recorder.state !== 'inactive') recorder.stop();
      return done;
    }

    async function uploadSessionVideo(blob) {
      if (!blob) {
        setEndStep('endStepVideo', wantsSessionVideo
          ? sessionVideoIssue || 'No video was captured' : 'Video recording was off',
          wantsSessionVideo ? 'error' : 'skip');
        return !wantsSessionVideo;
      }
      const extension = blob.type.startsWith('video/mp4') ? 'mp4' : 'webm';
      const name = `${reportBaseName}_video.${extension}`;
      setEndStep('endStepVideo', 'Uploading session video', 'working');
      try {
        await uploadBlobWithProgress(annotatorBlobUrl(name), blob, blob.type, (loaded, total) => {
          updateEndSessionUi('Uploading session video…', '', 54 + 15 * loaded / total);
        });
        setEndStep('endStepVideo', sessionVideoIssue
          ? `${sessionVideoIssue} Captured video uploaded.` : 'Session video uploaded',
          sessionVideoIssue ? 'error' : 'done');
        return !sessionVideoIssue;
      } catch (error) {
        saveBlobLocally(blob, name);
        setEndStep('endStepVideo', 'Video upload failed. Local download requested.', 'error');
        return false;
      }
    }

    function showPosition(pos) {
      const { latitude: lat, longitude: lon, accuracy } = pos.coords;
      const ts = pos.timestamp;

      let segDist = 0;
      let acceptedForDistance = false;
      const prevAcceptedPos = lastAcceptedPos;

      if (!startTime) startTime = ts;

      // Always store newest raw fix
      lastPos = { lat, lon, ts, accuracy };
      if (sessionRole === 'Slave' && !uploadsEnabled) checkUploadEligibility();

      // Only accumulate from previously accepted fix
      if (prevAcceptedPos) {
        const dt = (ts - prevAcceptedPos.ts) / 1000;
        const candidateDist = calculateDistance(
          prevAcceptedPos.lat, prevAcceptedPos.lon,
          lat, lon
        );
        const candidateSpeedKmh = dt > 0 ? (candidateDist / dt) * 3.6 : 0;

        const accuracyBad = (accuracy != null && accuracy > 35);
        const tinyJitter = candidateDist < 1;
        const speedBad = candidateSpeedKmh > 250;

        if (!accuracyBad && !tinyJitter && !speedBad) {
          segDist = candidateDist;
          acceptedForDistance = true;

          totalDist += segDist;
          accumulateToggleDistances(segDist);

          checkUploadEligibility();

          const phaseText =
            document.getElementById('dayPhase').textContent.split(': ')[1] || 'Unknown';
          phaseDistances[phaseText] = (phaseDistances[phaseText] || 0) + segDist;

          const condition = iconEl.alt || 'Unknown';
          weatherDistances[condition] = (weatherDistances[condition] || 0) + segDist;
        }

        if (acceptedForDistance) {
          maybeLogTestStart();
        }
      }

      // initialize first accepted point, or advance accepted point after valid movement
      if (!lastAcceptedPos || acceptedForDistance) {
        lastAcceptedPos = { lat, lon, ts, accuracy };
      }

      posCount++;
      if (map && trackLine) {
        try {
          // Distance marker
          const distKm = (totalDist / 1000).toFixed(2);
          const labelHtml = `<div class="distance-label">${distKm} km</div>`;

          if (!currentDistMarker) {
            currentDistMarker = L.marker([lat, lon], {
              icon: L.divIcon({
                className: '',
                html: labelHtml,
                iconSize: [0, 0],
                iconAnchor: [0, -10]
              })
            }).addTo(map);
          } else {
            currentDistMarker.setLatLng([lat, lon]);
            currentDistMarker.setIcon(L.divIcon({
              className: '',
              html: labelHtml,
              iconSize: [0, 0],
              iconAnchor: [0, -10]
            }));
          }

          // Map trace
          trackLine.addLatLng([lat, lon]);

          if (positions.length === 0) {
            map.setView([lat, lon], 15);
          } else if (posCount % 20 === 0) {
            map.fitBounds(trackLine.getBounds().pad(0.2));
          }
        } catch (error) {
          showMapUnavailable(error);
        }
      }

      positions.push([lat, lon]);

      // Speed display: based on previous accepted point
      if (prevAcceptedPos && acceptedForDistance) {
        const dt = (ts - prevAcceptedPos.ts) / 1000;
        const speedKmh = dt > 0 ? (segDist / dt) * 3.6 : 0;

        lastSpeedKmh = speedKmh;

        if (speedKmh > 0) {
          topSpeeds.push(speedKmh);
          topSpeeds.sort((a, b) => b - a);
          if (topSpeeds.length > 10) topSpeeds.pop();

          maxSpeed = topSpeeds.length === 10
            ? topSpeeds[9]
            : topSpeeds[0];
        }

        speedEl.textContent = `Speed: ${speedKmh.toFixed(1)} km/h`;
      } else {
        speedEl.textContent = 'Speed: 0.0 km/h';
      }

      // Distance display
      distEl.textContent = `Distance: ${(totalDist / 1000).toFixed(1)} km`;
      distEl.classList.add('updated');
      setTimeout(() => distEl.classList.remove('updated'), 500);

      if (Date.now() - lastChartTs > 5000) {
        maybeUpdateTables();
        lastChartTs = Date.now();
      }

      // Raw lat/lon
      locEl.innerHTML = `Lat: ${lat}<br>Lon: ${lon}`;
      nudge(locEl);

      // Both roles need live context, even with the slave idle dialog open.
      const now = Date.now();
      void updateTemperature(lat, lon, now);
      if (now - lastPhaseUpdate > PHASE_THROTTLE) {
        updateDayPhase(lat, lon);
        lastPhaseUpdate = now;
      }

      // OSM context lookup: throttled, cached, and stale-response safe
      if (shouldLookupOsm(lat, lon)) {
        updateOsmContext(lat, lon, ts).catch(err => {
          streetCityEl.textContent = 'OSM error: ' + err.message;
          console.error('OSM lookup error', err);
        });
      }

      if (sessionRole === 'Slave') return;

      // HERE speed-limit lookup
      if (shouldLookupHere(lat, lon)) {
        updateHereSpeedLimit(lat, lon, ts).catch(err => {
          console.warn('HERE speed-limit lookup error:', err);
        });
      }

      if (map2) {
        map2.setView([lat, lon], 20);
        currentPosMarker2.setLatLng([lat, lon]);
      }
    }

    function calculateDistance(lat1, lon1, lat2, lon2) {
      const R = 6_371_000;          // earth’s radius in meters
      const toRad = Math.PI / 180;
      const φ1 = lat1 * toRad;
      const φ2 = lat2 * toRad;
      const dφ = (lat2 - lat1) * toRad;
      const dλ = (lon2 - lon1) * toRad;

      const a = Math.sin(dφ / 2) ** 2
        + Math.cos(φ1) * Math.cos(φ2) * Math.sin(dλ / 2) ** 2;

      // clamp (1 - a) to [0,1] to avoid small floating‑point overshoot
      const oneMinusA = Math.max(0, 1 - a);

      const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(oneMinusA));
      return R * c;  // distance in meters
    }

    function updateStreetTable() {
      const roadDistancesFromSampling = buildDistanceSummaryFromSampling('roadType');

      let html = `
    <tr>
      <th>Road type</th>
      <th>Distance (km)</th>
      <th>Distance (%)</th>
      <th>No of issues</th>
    </tr>`;

      const roadTypesToShow = Object.keys(roadDistancesFromSampling);

      if (roadTypesToShow.length === 0) {
        html += `<tr><td colspan="4">&nbsp;</td></tr>`;
        streetTbl.innerHTML = html;
        return;
      }

      roadTypesToShow.forEach(rt => {
        const meters = roadDistancesFromSampling[rt] || 0;
        const km = (meters / 1000).toFixed(1);
        const pct = totalDist > 0
          ? ((meters / totalDist) * 100).toFixed(1)
          : '0.0';
        const count = roadRedCounts[rt] || 0;

        html += `
      <tr>
        <td>${rt}</td>
        <td>${km}</td>
        <td>${pct}%</td>
        <td>${count}</td>
      </tr>`;
      });

      streetTbl.innerHTML = html;
    }

    function formatAzureOffsetForStats(offsetMs) {
      if (offsetMs == null) return 'Not measured';

      const seconds = (offsetMs / 1000).toFixed(2);
      const sign = offsetMs > 0 ? '+' : '';
      let dir;

      if (offsetMs > 0) dir = 'device ahead of Azure';
      else if (offsetMs < 0) dir = 'device behind Azure';
      else dir = 'in sync with Azure';

      return `${sign}${seconds} s (${dir})`;
    }

    function getPlatformName() {
      const ua = navigator.userAgent || '';
      const platform = navigator.platform || '';

      if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS';
      if (/Android/i.test(ua)) return 'Android';
      if (/Win/i.test(platform)) return 'Windows';
      if (/Mac/i.test(platform)) return 'macOS';
      if (/Linux/i.test(platform)) return 'Linux';

      return 'Unknown';
    }

    function getPersistentDeviceId() {
      const storageKey = 'annotatorDeviceId';

      try {
        // A device supplied in the URL always has highest priority.
        // Example: Annotator.html?device=%231%20Tiger  ->  #1 Tiger
        const params = new URLSearchParams(window.location.search);
        const deviceFromUrl = (params.get('device') || '').trim();

        if (deviceFromUrl) {
          // Keep the friendly name readable, but avoid accidental control characters
          // and unreasonably long values in reports.
          const normalizedDeviceId = deviceFromUrl
            .replace(/[\u0000-\u001F\u007F]/g, '')
            .slice(0, 80)
            .trim();

          if (normalizedDeviceId) {
            localStorage.setItem(storageKey, normalizedDeviceId);
            console.log('Device ID provisioned from URL:', normalizedDeviceId);
            return normalizedDeviceId;
          }
        }

        // Otherwise reuse the ID previously provisioned for this origin.
        const storedDeviceId = (localStorage.getItem(storageKey) || '').trim();
        if (storedDeviceId) {
          return storedDeviceId;
        }

        // Never silently generate a new identity. This makes missing/cleared
        // storage visible instead of making one physical tablet appear as a new device.
        return 'Device not registered';
      } catch (err) {
        console.warn('Could not read/write persistent Device ID:', err);
        return 'Device ID unavailable';
      }
    }

    function escapeHtmlText(value) {
      return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function getBrowserNameVersion() {
      const ua = navigator.userAgent || '';
      let m;

      if ((m = ua.match(/Edg\/(\d+(\.\d+)?)/))) return `Edge ${m[1]}`;
      if ((m = ua.match(/OPR\/(\d+(\.\d+)?)/))) return `Opera ${m[1]}`;
      if ((m = ua.match(/CriOS\/(\d+(\.\d+)?)/))) return `Chrome iOS ${m[1]}`;
      if ((m = ua.match(/FxiOS\/(\d+(\.\d+)?)/))) return `Firefox iOS ${m[1]}`;
      if ((m = ua.match(/Chrome\/(\d+(\.\d+)?)/)) && !/Edg|OPR/.test(ua)) return `Chrome ${m[1]}`;
      if ((m = ua.match(/Firefox\/(\d+(\.\d+)?)/))) return `Firefox ${m[1]}`;
      if ((m = ua.match(/Version\/(\d+(\.\d+)?).*Safari/)) && !/Chrome|CriOS|FxiOS|Edg|OPR/.test(ua)) return `Safari ${m[1]}`;

      return 'Unknown';
    }

    function updateStatsTable() {
      const totalMs = (startTime && lastPos) ? (lastPos.ts - startTime) : 0;
      const timeStr = totalMs > 0
        ? new Date(totalMs).toISOString().substring(11, 19)
        : '00:00:00';

      const km = (totalDist / 1000).toFixed(1);
      const hrs = totalMs / 3_600_000;
      const meanSpd = hrs > 0 ? ((totalDist / 1000) / hrs).toFixed(1) : '—';

      const citiesList = Array.from(citySet).join(' - ') || '—';

      const countryDistancesFromSampling = buildDistanceSummaryFromSampling('country');
      const countriesList = Object.keys(countryDistancesFromSampling).join(' - ') || '—';

      const clockOffsetText = formatAzureOffsetForStats(azureClockOffsetMs);
      const deviceIdText = escapeHtmlText(getPersistentDeviceId());
      const platformText = getPlatformName();
      const browserText = getBrowserNameVersion();

      const showKpiButtonsChecked = document.getElementById('showButtons')?.checked;
      const buttonSetupText = showKpiButtonsChecked
        ? (Array.from(usedButtonSetups).join(' - ') || '—')
        : '';

      document.getElementById('statsTable').innerHTML = `
    <tr><th>Metric</th><th>Value</th></tr>
    <tr><td>Total test time</td><td>${timeStr}</td></tr>
    <tr><td>Device clock offset vs Azure</td><td>${clockOffsetText}</td></tr>
    <tr><td>Device battery at session start</td><td>${batteryStartText}</td></tr>
    <tr><td>Device battery at session end</td><td>${batteryEndText}</td></tr>
    <tr><td>Device ID</td><td>${deviceIdText}</td></tr>
    <tr><td>Device platform</td><td>${platformText}</td></tr>
    <tr><td>Device browser</td><td>${browserText}</td></tr>
    <tr><td>Button setups used</td><td>${buttonSetupText}</td></tr>
    <tr><td>Total test distance</td><td>${km} km</td></tr>
    <tr><td>Max speed</td><td>${maxSpeed.toFixed(1)} km/h</td></tr>
    <tr><td>Mean speed</td><td>${meanSpd} km/h</td></tr>
    <tr><td>Speed limit changes</td><td>${limitChanges}</td></tr>
    <tr><td>Roundabouts</td><td>${roundaboutCount}</td></tr>
    <tr><td>Traffic-light junctions</td><td>${trafficLightCount}</td></tr>
    <tr><td>Bridges</td><td>${bridgeCount}</td></tr>
    <tr><td>Tunnels</td><td>${tunnelCount}</td></tr>
    <tr><td>Cities</td><td>${citiesList}</td></tr>
    <tr><td>Countries</td><td>${countriesList}</td></tr>`;
    }

    function resetDistance() { totalDist = 0; lastPos = null; positions = []; roadTypes.clear(); distEl.textContent = 'Distance: 0.0 km'; speedEl.textContent = 'Speed: N/A'; roadTypeEl.textContent = 'Road type: N/A'; timeData = []; distData = []; speedData = []; trackLine.setLatLngs([]); map.setView([0, 0], 2); updateStreetTable(); updateCountTable(); }
    function saveAndPrint() {
      const btn = event.currentTarget;
      btn.disabled = true;

      const orig = btn.textContent;
      btn.innerHTML = '<span class="spinner"></span> Generating…';

      // Removed: logButton('Save report to PDF', false);

      // Give the spinner a brief moment to show, then print
      setTimeout(() => {
        window.print();
        btn.disabled = false;
        btn.textContent = orig;
      }, 500);
    }
    function setGpsStatus(message) {
      const status = document.getElementById('gpsStatus');
      if (status.textContent !== message) status.textContent = message;
    }

    function updateGpsFixDetails(now) {
      if (!lastPos) return;
      const age = Math.max(0, Math.floor((now - lastPos.ts) / 1000));
      const accuracy = Number.isFinite(lastPos.accuracy) ? ` · Accuracy ±${Math.round(lastPos.accuracy)} m` : '';
      const details = document.getElementById('gpsFixDetails');
      details.textContent = `Last GPS fix: ${age} s ago${accuracy}`;
      details.hidden = false;
    }

    function showError(error) {
      const message = error.code === 1 ? 'GPS permission denied. Allow location access in your browser and reload.'
        : error.code === 2 ? 'GPS position unavailable. Check your device location settings.'
        : error.code === 3 ? 'GPS timed out. Still waiting for a location fix…'
        : error.message;
      setGpsStatus(message);
      speedEl.textContent = 'Speed: N/A';
    }
    let nextWeatherUpdate = 0;
    async function updateTemperature(lat, lon, now) {
      if (now < nextWeatherUpdate) return;
      nextWeatherUpdate = now + 10 * 60_000;
      // Nearest hundredth of a degree is sufficient for a regional forecast.
      const y = lat.toFixed(2), x = lon.toFixed(2);
      const key = window.AnnotatorConfig.weatherApiKey;
      const url = key
        ? `https://api.weatherapi.com/v1/current.json?key=${encodeURIComponent(key)}&q=${y},${x}`
        : `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${y}&lon=${x}`;
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
        if (!response.ok) throw new Error(`Weather HTTP ${response.status}`);
        const data = await response.json();
        const forecast = data.properties?.timeseries?.[0]?.data;
        const celsius = key ? data.current?.temp_c : forecast?.instant?.details?.air_temperature;
        if (!Number.isFinite(celsius)) throw new Error('Missing temperature');
        const condition = data.current?.condition;
        const symbol = forecast?.next_1_hours?.summary?.symbol_code;
        iconEl.alt = condition?.text || symbol?.split('_')[0] || 'Unknown';
        iconEl.hidden = !condition?.icon;
        if (condition?.icon) iconEl.src = new URL(condition.icon, 'https://api.weatherapi.com').href;
        tempEl.textContent = `Temp: ${celsius}°C`;
        document.getElementById('forecastCredit').hidden = Boolean(key);
      } catch (error) {
        nextWeatherUpdate = Date.now() + 60_000;
        tempEl.textContent = 'Temp: N/A';
        iconEl.hidden = true;
        iconEl.alt = 'Unknown';
        console.warn('Weather unavailable', error.message);
      }
    }

    function recordSample(issueText = '', dt = new Date()) {
      if (!lastPos) return;

      const rowNo = samplingTable.length + 1;
      const timestamp = formatLocalTimestamp(dt);
      const latitude = lastPos.lat;
      const longitude = lastPos.lon;
      const distanceKm = (totalDist / 1000).toFixed(3);
      const speed = lastSpeedKmh.toFixed(1);
      const maxSpd = maxSpeed.toFixed(1);
      const legalSpd = currentLegalSpeed != null ? currentLegalSpeed : '';
      const hereLegalSpd = currentHereLegalSpeed != null ? currentHereLegalSpeed : '';
      const hereRoadType = currentHereRoadType || '';

      const toggleSnapshot = {};
      toggleDefs.forEach(def => {
        if (def.kind === 'tri') {
          const fallback = def.states?.[0] || 'Not tested';
          toggleSnapshot[def.signal] = toggleState[def.signal] ?? fallback;
        } else {
          toggleSnapshot[def.signal] = toggleState[def.signal] ?? def.offValue;
        }
      });

      samplingTable.push({
        no: rowNo,
        timestamp,
        gpsTimestampMs: lastPos.ts,
        lat: latitude,
        lon: longitude,
        distance: distanceKm,
        speed: speed,
        maxspeed: maxSpd,
        legalSpeed: legalSpd,
        hereLegalSpeed: hereLegalSpd,
        roadType: currentRoadType || 'Unknown',
        hereRoadType,
        fusedRoadType: currentRoadCategory || 'Unknown',
        country: lastCountry || 'Unknown',
        issue: issueText || '',
        toggles: toggleSnapshot
      });
    }

    function buildDistanceSummaryFromSampling(key) {
      const out = {};

      if (!Array.isArray(samplingTable) || samplingTable.length < 2) {
        return out;
      }

      let prevDistKm = Number(samplingTable[0].distance);
      let prevValue = samplingTable[0][key] || 'Unknown';

      for (let i = 1; i < samplingTable.length; i++) {
        const row = samplingTable[i];
        const currDistKm = Number(row.distance);
        const currValue = row[key] || 'Unknown';

        if (Number.isFinite(prevDistKm) && Number.isFinite(currDistKm)) {
          const deltaKm = Math.max(0, currDistKm - prevDistKm);

          // Attribute the segment to the value active at the START of the segment
          const bucket = prevValue || 'Unknown';
          out[bucket] = (out[bucket] || 0) + deltaKm * 1000; // store meters
        }

        prevDistKm = currDistKm;
        prevValue = currValue;
      }

      return out;
    }

    function logButton(name, isRed) {
      if (sessionRole === 'Slave' || sessionEnded) return;
      // ① Timestamp
      const dt = new Date();
      const date = dt.toLocaleDateString();
      const time = dt.toLocaleTimeString();

      // ② Phase & weather
      const fullPhase = document.getElementById('dayPhase').textContent;
      const phase = fullPhase.split(': ')[1] || fullPhase;
      const condition = iconEl.alt || 'Unknown';

      // ③ Location (lat/lon text from sidebar)
      const [lat, lon] = locEl.innerHTML
        .split('<br>')
        .map(l => l.split(': ')[1]);

      // ④ Distance, speed, road type, country
      const dist = (totalDist / 1000).toFixed(1);
      const spd = speedEl.textContent.split(' ')[1];
      const rt = roadTypeEl.textContent.split(': ')[1];
      const country = lastCountry || 'Unknown';

      // ⑤ Comment (apply corrections just once)
      let comment = document.getElementById('textBox').value;
      comment = applyCorrections(comment);


      // ⑦ Push into the log array as an OBJECT (not raw array anymore)
      const row = {
        issue: name,
        date,
        time,
        phase,
        temp: tempEl.textContent,
        condition,
        lat,
        lon,
        dist,
        speed: spd,
        roadType: rt,
        comment,
        isRed: !!isRed,
        country
      };
      logTable.push(row);
      checkUploadEligibility();

      try { playSuccess(isRed ? 'red' : 'normal'); } catch (e) { }

      // still record a sampling row with the issue text
      recordSample(name);
      //recordSample('');

      // ⑧ Map marker for this issue (numbered)
      const issueNumber = logTable.length;
      let marker = null;
      if (map && Number.isFinite(+lat) && Number.isFinite(+lon)) {
        try {
          marker = L.marker([+lat, +lon], {
            icon: L.divIcon({
              className: 'issue-label',
              html: `<strong>${issueNumber}</strong>`
            })
          }).addTo(map);
        } catch (error) {
          showMapUnavailable(error);
        }
      }
      issueMarkers.push(marker);

      // ⑨ Recompute KPI counts from the whole log (so deletions will also work)
      recomputeAggregatesFromLog();
      updateStreetTable();
      updateCountryTable();
      updateWeatherTable();
      updatePhaseTable();
      updateCountTable();

      // ⑩ Refresh tables
      displayLogTable();        // renders Issue list only

      markDirty();
      triggerImmediateUploadOnNewIssue();

      // ⑪ Clear the textbox
      document.getElementById('textBox').value = '';
    }

    function displayLogTable() {
      let mainHtml = `
    <table id="logTable">
      <tr>
        <th>No.</th>
        <th>Issue</th>
        <th>Date</th>
        <th>Time</th>
        <th>Phase</th>
        <th>Temp</th>
        <th>Weather</th>
        <th>Lat</th>
        <th>Lon</th>
        <th>Distance (km)</th>
        <th>Speed (km/h)</th>
        <th>Road</th>
        <th>Comment</th>
        <th data-export="no">Remove</th>
      </tr>`;

      for (let i = logTable.length - 1; i >= 0; i--) {
        const row = logTable[i];
        const hasComment = !!(row.comment && row.comment.trim());

        mainHtml += `
      <tr data-log-index="${i}">
        <td>${i + 1}</td>
        <td>${row.issue ?? '—'}</td>
        <td>${row.date ?? '—'}</td>
        <td>${row.time ?? '—'}</td>
        <td>${row.phase ?? '—'}</td>
        <td>${row.temp ?? '—'}</td>
        <td>${row.condition ?? '—'}</td>
        <td>${row.lat ?? '—'}</td>
        <td>${row.lon ?? '—'}</td>
        <td>${row.dist ?? '—'}</td>
        <td>${row.speed ?? '—'}</td>
        <td>${row.roadType ?? '—'}</td>

        <td class="commentCell ${hasComment ? '' : 'empty'}" contenteditable="true">
          ${hasComment ? row.comment : ''}
        </td>

        <td data-export="no">
          <button type="button"
                  class="bigButton redButton"
                  style="min-width:0;padding:2px 6px;font-size:11px;"
                  onclick="deleteIssue(${i})">
            ✕
          </button>
        </td>
      </tr>`;
      }

      mainHtml += `</table>`;
      document.getElementById('logTableContainer').innerHTML = mainHtml;

      attachCommentEditHandlers();
    }

    function attachCommentEditHandlers() {
      const container = document.getElementById('logTableContainer');
      if (!container) return;

      const cells = container.querySelectorAll('.commentCell');
      cells.forEach(cell => {
        cell.addEventListener('blur', onCommentCellBlur);
      });
    }

    function onCommentCellBlur(e) {
      const cell = e.target;
      const rowEl = cell.closest('tr');
      if (!rowEl) return;

      const index = Number(rowEl.dataset.logIndex);
      if (!Number.isInteger(index) || !logTable[index]) return;

      // Normalize text
      const newText = cell.textContent.replace(/\s+/g, ' ').trim();

      // Update model
      logTable[index].comment = newText;

      // Toggle placeholder style
      if (newText) {
        cell.classList.remove('empty');
      } else {
        cell.classList.add('empty');
      }

      if (typeof markDirty === 'function') {
        markDirty();
      }
    }

    function recomputeAggregatesFromLog() {
      // Reset all per-issue counters
      redCounts = {};
      roadRedCounts = {};
      countryRedCounts = {};
      weatherRedCounts = {};
      phaseRedCounts = {};

      logTable.forEach(row => {
        if (!row || !row.isRed) return;

        const issue = row.issue;
        const rt = row.roadType || 'Unknown';
        const country = row.country || 'Unknown';
        const cond = row.condition || 'Unknown';
        const phase = row.phase || 'Unknown';

        redCounts[issue] = (redCounts[issue] || 0) + 1;
        roadRedCounts[rt] = (roadRedCounts[rt] || 0) + 1;
        countryRedCounts[country] = (countryRedCounts[country] || 0) + 1;
        weatherRedCounts[cond] = (weatherRedCounts[cond] || 0) + 1;
        phaseRedCounts[phase] = (phaseRedCounts[phase] || 0) + 1;
      });
    }

    function deleteIssue(index) {
      if (index < 0 || index >= logTable.length) return;

      const row = logTable[index];
      const label =
        row && row.issue
          ? `#${index + 1} – "${row.issue}"`
          : `issue #${index + 1}`;

      if (!confirm(`Remove ${label}?`)) return;

      // 1) Remove from log
      logTable.splice(index, 1);

      // 2) Remove matching marker if present
      const [removedMarker] = issueMarkers.splice(index, 1);
      if (removedMarker) {
        try {
          map.removeLayer(removedMarker);
        } catch (e) {
          console.warn('Failed to remove marker', e);
        }
      }

      // 3) Re-number marker labels so they match the new indices
      issueMarkers.forEach((marker, i) => {
        marker?.setIcon(L.divIcon({
          className: 'issue-label',
          html: `<strong>${i + 1}</strong>`
        }));
      });

      // 4) Recompute counts and refresh KPI tables
      recomputeAggregatesFromLog();
      updateCountTable();
      updateStreetTable();
      updateCountryTable();
      updateWeatherTable();
      updatePhaseTable();

      // 5) Refresh UI tables
      displayLogTable();

      checkUploadEligibility();
      markDirty();
    }

    function updateCountTable() { let html = '<tr><th>Issue</th><th>Total No of events</th><th>Events per 1000 km</th></tr>'; const km = totalDist / 1000; for (let issue in redCounts) { const c = redCounts[issue]; const per = km > 0 ? ((c / km) * 1000).toFixed(1) : '—'; html += `<tr><td>${issue}</td><td>${c}</td><td>${per}</td></tr>`; } countTbl.innerHTML = html; }

    function resortTriToggles() {
      const groups = document.querySelectorAll('#buttonGroups .button-group');

      groups.forEach(group => {
        // only tri-state toggles (we’ll tag them in buildButtons)
        const triButtons = Array.from(
          group.querySelectorAll('button[data-toggle-kind="tri"]')
        );
        if (triButtons.length === 0) return;

        triButtons.sort((a, b) => {
          const sigA = a.dataset.signal;
          const sigB = b.dataset.signal;

          const stateA = toggleState[sigA]; // "Not tested" / "No" / "Yes"
          const stateB = toggleState[sigB];

          const rankA = stateA === 'Not tested' ? 0 : 1;
          const rankB = stateB === 'Not tested' ? 0 : 1;

          if (rankA !== rankB) return rankA - rankB;

          // same rank → keep original CSV order
          const orderA = Number(a.dataset.order || 0);
          const orderB = Number(b.dataset.order || 0);
          return orderA - orderB;
        });

        // remove and append back in sorted order
        triButtons.forEach(btn => group.removeChild(btn));
        triButtons.forEach(btn => group.appendChild(btn));
      });
    }

    function updateKpiUsageLabels() {
      const groups = document.querySelectorAll('#buttonGroups .button-group');

      groups.forEach(group => {
        const groupKey = group.dataset.groupKey;
        const groupCount = groupUsageCounts[groupKey] || 0;

        const headerBtn = group.querySelector('.group-header');
        if (headerBtn) {
          const baseLabel = headerBtn.dataset.baseLabel || groupKey;
          headerBtn.textContent = `${baseLabel} (${groupCount})`;
        }

        const sortableButtons = group.querySelectorAll('button[data-usage-sortable="1"]');
        sortableButtons.forEach(btn => {
          const baseLabel = btn.dataset.baseLabel || '';
          const logName = btn.dataset.logName || baseLabel;
          const key = getButtonCountKey(groupKey, logName);
          const count = buttonUsageCounts[key] || 0;
          btn.textContent = `${baseLabel} (${count})`;
        });
      });
    }

    function sortKpiButtonsWithinGroup(groupEl) {
      const sortableButtons = Array.from(
        groupEl.querySelectorAll('button[data-usage-sortable="1"]')
      );

      sortableButtons.sort((a, b) => {
        const groupKey = groupEl.dataset.groupKey;

        const keyA = getButtonCountKey(groupKey, a.dataset.logName || a.dataset.baseLabel);
        const keyB = getButtonCountKey(groupKey, b.dataset.logName || b.dataset.baseLabel);

        const countA = buttonUsageCounts[keyA] || 0;
        const countB = buttonUsageCounts[keyB] || 0;

        if (countB !== countA) return countB - countA;

        return Number(a.dataset.originalOrder) - Number(b.dataset.originalOrder);
      });

      sortableButtons.forEach(btn => groupEl.appendChild(btn));
    }

    function sortKpiGroups() {
      const buttonGroupsEl = document.getElementById('buttonGroups');
      if (!buttonGroupsEl) return;

      const groups = Array.from(buttonGroupsEl.querySelectorAll('.button-group'));

      groups.sort((a, b) => {
        const groupA = a.dataset.groupKey;
        const groupB = b.dataset.groupKey;

        const countA = groupUsageCounts[groupA] || 0;
        const countB = groupUsageCounts[groupB] || 0;

        if (countB !== countA) return countB - countA;

        return Number(a.dataset.originalOrder) - Number(b.dataset.originalOrder);
      });

      groups.forEach(group => buttonGroupsEl.appendChild(group));
    }

    function registerKpiUsage(groupKey, logName) {
      const key = getButtonCountKey(groupKey, logName);

      buttonUsageCounts[key] = (buttonUsageCounts[key] || 0) + 1;
      groupUsageCounts[groupKey] = (groupUsageCounts[groupKey] || 0) + 1;

      const groupEl = document.querySelector(
        `#buttonGroups .button-group[data-group-key="${CSS.escape(groupKey)}"]`
      );

      if (groupEl) {
        updateKpiUsageLabels();
        sortKpiButtonsWithinGroup(groupEl);
        sortKpiGroups();
      }
    }

    // Build buttons from CSV using fetch + PapaParse
    function buildButtons(csvFile = 'KPI_buttons.csv') {
      // Track every button setup used during this session
      usedButtonSetups.add(csvFile);

      const buttonGroups = document.getElementById('buttonGroups');
      buttonGroups.innerHTML = '';
      toggleDefs = []; // reset on rebuild
      toggleNotes = {}; // reset all notes when loading a new button config
      Object.keys(triToggleTouched).forEach(k => delete triToggleTouched[k]);

      groupOriginalOrder = 0;
      buttonOriginalOrder = 0;

      fetch('config/' + csvFile)
        .then(r => {
          if (!r.ok) throw new Error(`Failed to load ${csvFile}: ${r.status} ${r.statusText}`);
          return r.text();
        })
        .then(csvText => {
          const { data, errors } = Papa.parse(csvText, { header: true, skipEmptyLines: true });
          if (errors?.length) console.error('CSV parse errors:', errors);

          const groups = {};  // { groupKey: <div.button-group> }

          data.forEach(row => {
            // --- normalize all CSV fields (trim + sane defaults) ---
            // For NOA buttons, apply a special horizontal layout class
            if (csvFile === 'NOA_buttons.csv') {
              document.querySelector('.button-group')?.classList.add('horizontal-wrap');
            }
            const groupKey = String(row.group ?? '').trim();
            const label = String(row.label ?? '').trim();
            const cssClass = String(row.cssClass ?? '').trim();
            const logName = String((row.logName ?? label)).trim();
            const type = String(row.type ?? '').trim().toLowerCase();
            const signal = String(row.signal ?? '').trim();
            const onValue = String(row.onValue ?? '1').trim();
            const offValue = String(row.offValue ?? '0').trim();
            const def = String(row.default ?? '').trim();

            if (!groupKey || !label) return;

            // one column per group
            if (!groups[groupKey]) {
              const wrap = document.createElement('div');
              wrap.className = 'button-group';
              wrap.dataset.groupKey = groupKey;
              wrap.dataset.originalOrder = String(groupOriginalOrder++);
              groups[groupKey] = wrap;
              buttonGroups.appendChild(wrap);

              if (!(groupKey in groupUsageCounts)) {
                groupUsageCounts[groupKey] = 0;
              }
            }

            // ─────────────────────────────────────────────
            // 2-STATE TOGGLE
            // ─────────────────────────────────────────────
            if (type === 'toggle' && signal) {
              const isOn =
                def === '1' || def.toLowerCase() === 'true' || def.toLowerCase() === 'on';

              toggleState[signal] = isOn ? onValue : offValue;
              toggleDefs.push({ signal, onValue, offValue, label, kind: 'binary' });

              const btn = document.createElement('button');
              btn.type = 'button';
              btn.className = `toggleButton bigButton ${cssClass}`.trim();
              btn.setAttribute('role', 'switch');
              btn.setAttribute('aria-checked', String(isOn));

              const text = document.createElement('span');
              const track = document.createElement('span');
              const thumb = document.createElement('span');
              track.className = 'track';
              thumb.className = 'thumb';
              track.appendChild(thumb);
              btn.append(text, track);

              const render = () => {
                const on = btn.getAttribute('aria-checked') === 'true';
                const current = on ? onValue : offValue;
                text.textContent = `${label}: ${current}`;
              };

              const flip = () => {
                const on = btn.getAttribute('aria-checked') === 'true';
                btn.setAttribute('aria-checked', String(!on));
                toggleState[signal] = !on ? onValue : offValue;
                if (toggleState[signal] === onValue) setToggleDistanceEnabled();
                render();
              };

              render();
              btn.addEventListener('click', flip);
              btn.addEventListener('keydown', e => {
                if (e.key === ' ' || e.key === 'Enter') {
                  e.preventDefault();
                  flip();
                }
              });

              groups[groupKey].appendChild(btn);
              return;
            }

            // ─────────────────────────────────────────────
            // 3-STATE TOGGLE
            // ─────────────────────────────────────────────
            if ((type === 'toggle3' || type === 'tri-toggle' || type === 'tristate') && signal) {
              const states = ['Not tested', 'No', 'Yes'];

              let defaultIndex = 0;
              const d = def.toLowerCase();
              if (d === 'no' || d === '0') defaultIndex = 1;
              if (d === 'yes' || d === '1' || d === 'true') defaultIndex = 2;

              let stateIndex = defaultIndex;
              toggleState[signal] = states[stateIndex];

              toggleDefs.push({
                signal,
                label,
                kind: 'tri',
                states
              });

              const btn = document.createElement('button');
              btn.type = 'button';
              btn.className = `toggleButton bigButton ${cssClass}`.trim();
              btn.setAttribute('role', 'button');

              btn.dataset.toggleKind = 'tri';
              btn.dataset.signal = signal;
              btn.dataset.order = String(triToggleSerial++);

              const text = document.createElement('span');
              btn.appendChild(text);

              const render = () => {
                const state = states[stateIndex];
                const note = toggleNotes[signal];
                text.textContent = note
                  ? `${label}: ${state} 📝`
                  : `${label}: ${state}`;

                if (state === 'Yes') {
                  btn.style.backgroundColor = '#2e7d32';
                } else if (state === 'No') {
                  btn.style.backgroundColor = '#8b0000';
                } else {
                  btn.style.backgroundColor = '#2a2a2a';
                }
              };

              function openNotePrompt() {
                const prev = toggleNotes[signal] || '';
                const next = prompt(`Custom annotation for "${label}":`, prev);
                if (next === null) return;
                const trimmed = next.trim();
                if (trimmed) {
                  toggleNotes[signal] = trimmed;
                } else {
                  delete toggleNotes[signal];
                }
                render();
              }

              let longPressTimer = null;
              let longPressTriggered = false;

              if (!isTouchDevice) {
                btn.addEventListener('contextmenu', e => {
                  e.preventDefault();
                  e.stopPropagation();
                  openNotePrompt();
                });
              }

              function startLongPress(e) {
                if (e.type === 'touchstart') {
                  longPressTriggered = false;
                  longPressTimer = setTimeout(() => {
                    longPressTriggered = true;
                    openNotePrompt();
                  }, 600);
                }
              }

              function cancelLongPress() {
                if (longPressTimer) {
                  clearTimeout(longPressTimer);
                  longPressTimer = null;
                }
              }

              btn.addEventListener('touchstart', startLongPress, { passive: true });
              btn.addEventListener('touchend', cancelLongPress);
              btn.addEventListener('touchmove', cancelLongPress);
              btn.addEventListener('touchcancel', cancelLongPress);

              const cycle = () => {
                const prevIndex = stateIndex;

                stateIndex = (stateIndex + 1) % states.length;
                toggleState[signal] = states[stateIndex];

                if (toggleState[signal] === 'Yes') setToggleDistanceEnabled();

                if (stateIndex !== defaultIndex || prevIndex !== defaultIndex) {
                  triToggleTouched[signal] = true;
                }

                render();
              };

              render();

              btn.addEventListener('click', () => {
                if (longPressTriggered) {
                  longPressTriggered = false;
                  return;
                }
                cycle();
              });

              btn.addEventListener('keydown', e => {
                if (e.key === ' ' || e.key === 'Enter') {
                  e.preventDefault();
                  cycle();
                }
              });

              groups[groupKey].appendChild(btn);
              return;
            }

            // ─────────────────────────────────────────────
            // Normal press-to-log buttons (including grey headers)
            // ─────────────────────────────────────────────
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `bigButton ${cssClass}`.trim();
            btn.dataset.baseLabel = label;

            const isHeaderLike =
              cssClass.includes('greyButton') &&
              !type &&
              !signal &&
              label === groupKey;

            if (isHeaderLike) {
              btn.classList.add('group-header');
              btn.dataset.baseLabel = label;
              btn.textContent = `${label} (${groupUsageCounts[groupKey] || 0})`;
              btn.disabled = true;
              groups[groupKey].appendChild(btn);
              return;
            }

            const isRed = btn.classList.contains('redButton');
            const usageTracked = isSortableKpiButton(btn);

            btn.dataset.groupKey = groupKey;
            btn.dataset.logName = logName;

            if (usageTracked) {
              btn.dataset.usageSortable = '1';
              btn.dataset.originalOrder = String(buttonOriginalOrder++);

              const key = getButtonCountKey(groupKey, logName);
              if (!(key in buttonUsageCounts)) {
                buttonUsageCounts[key] = 0;
              }

              btn.textContent = `${label} (${buttonUsageCounts[key] || 0})`;
            } else {
              btn.textContent = label;
            }

            btn.addEventListener('click', () => {
              logButton(logName, isRed);

              if (usageTracked) {
                registerKpiUsage(groupKey, logName);
              }
            });

            groups[groupKey].appendChild(btn);
          });

          updateKpiUsageLabels();
          sortKpiGroups();
          updateStatsTable(); // refresh stats so "Button setups used" updates immediately
        })
        .catch(err => console.error('Error building buttons:', err));
    }

    function updateDayPhase(lat, lon) {
      fetch(`https://api.sunrise-sunset.org/json?lat=${lat}&lng=${lon}&formatted=0`, { signal: AbortSignal.timeout(15000) })
        .then(r => {
          if (!r.ok) throw new Error(`Sun API HTTP ${r.status}`);
          return r.json();
        })
        .then(data => {
          const now = new Date();
          const dawn = new Date(data.results.civil_twilight_begin);
          const sunrise = new Date(data.results.sunrise);
          const sunset = new Date(data.results.sunset);
          const dusk = new Date(data.results.civil_twilight_end);

          let phase;
          if (now < dawn) {
            phase = 'Night';
          } else if (now < sunrise) {
            phase = 'Dawn';
          } else if (now < sunset) {
            phase = 'Daylight';
          } else if (now < dusk) {
            phase = 'Dusk';
          } else {
            phase = 'Night';
          }

          document.getElementById('dayPhase').textContent = `Phase: ${phase}`;
          handlePhaseForAutoIssue(phase);
        })
        .catch(err => {
          lastPhaseUpdate = Date.now() - PHASE_THROTTLE + 60_000;
          console.error('Sun API error', err);
        });
    }

    function updateWeatherTable() {
      let html = `
    <tr>
      <th>Condition</th>
      <th>Distance (km)</th>
      <th>Distance (%)</th>
      <th>No of issues</th>
    </tr>`;

      for (const cond in weatherDistances) {
        const meters = weatherDistances[cond] || 0;
        const km = (meters / 1000).toFixed(1);
        const pct = totalDist > 0
          ? ((meters / totalDist) * 100).toFixed(1)
          : '0.0';
        const count = weatherRedCounts[cond] || 0;

        html += `
      <tr>
        <td>${cond}</td>
        <td>${km}</td>
        <td>${pct}%</td>
        <td>${count}</td>
      </tr>`;
      }

      document.getElementById('weatherTable').innerHTML = html;
    }

    const tablesToUpload = [
      'logTable',
      'statsTable',
      'countTable',
      'streetTable',
      'metaTable',
      'countryTable',
      'weatherTable',
      'phaseTable'
    ];

    async function maybeUpdateTables() {
      const now = Date.now();

      if (now - lastTableUpdate > TABLE_THROTTLE) {
        displayLogTable();
        updateStatsTable();
        updateCountTable();
        updateToggleDistanceTable();
        updateStreetTable();
        updateCountryTable();
        updateWeatherTable();
        updatePhaseTable();
        lastTableUpdate = now;
      }

      if (uploadsEnabled && (now - lastUploadTime > UPLOAD_THROTTLE)) {
        runCloudUploads('throttled');
      }
    }

    function updatePhaseTable() {
      let html = `
    <tr>
      <th>Phase</th>
      <th>Distance (km)</th>
      <th>Distance (%)</th>
      <th>No of issues</th>
    </tr>`;

      for (const ph in phaseDistances) {
        const meters = phaseDistances[ph] || 0;
        const km = (meters / 1000).toFixed(1);
        const pct = totalDist > 0
          ? ((meters / totalDist) * 100).toFixed(1)
          : '0.0';
        const count = phaseRedCounts[ph] || 0;

        html += `
      <tr>
        <td>${ph}</td>
        <td>${km}</td>
        <td>${pct}%</td>
        <td>${count}</td>
      </tr>`;
      }

      document.getElementById('phaseTable').innerHTML = html;
    }

    function updateDateTime() {
      const now = new Date();
      document.getElementById('dateTime').textContent = now.toLocaleString();

      const todayStr = now.toISOString().slice(0, 10); // "YYYY-MM-DD"

      // If a new calendar day has started while the page is still open,
      // automatically end the old session so a new test will start next time.
      if (
        !sessionEnded &&                       // not already ended
        todayStr !== appStartDateStr &&        // date changed
        (totalDist > 0 || logTable.length > 0) // there *was* a test running
      ) {
        console.log('New day detected → auto-ending previous session');
        stopTesting(); // uses your existing shutdown + upload logic
      }
    }

    function tableToCSV(tableEl) {
      const rows = Array.from(tableEl.querySelectorAll('tr'));
      return rows
        .map(row => {
          const cells = Array.from(row.querySelectorAll('th,td'))
            .filter(cell => cell.dataset.export !== 'no');   // ⬅ skip Delete column
          return cells
            .map(cell => {
              // escape quotes, wrap in quotes
              const txt = cell.textContent.replace(/"/g, '""');
              return `"${txt}"`;
            })
            .join(',');
        })
        .join('\n');
    }

    async function ensureMotionAccess() {
      try {
        if (
          typeof DeviceMotionEvent !== 'undefined' &&
          typeof DeviceMotionEvent.requestPermission === 'function'
        ) {
          const result = await DeviceMotionEvent.requestPermission();
          motionPermissionGranted = (result === 'granted');
          if (!motionPermissionGranted) {
            console.warn('Device motion permission denied');
            return false;
          }
        } else {
          motionPermissionGranted = true;
        }

        if (!motionListening) {
          window.addEventListener('devicemotion', handleDeviceMotion, { passive: true });
          motionListening = true;
        }

        return true;
      } catch (err) {
        console.error('Failed to enable device motion:', err);
        return false;
      }
    }

    function stopMotionAccess() {
      if (motionListening) {
        window.removeEventListener('devicemotion', handleDeviceMotion);
        motionListening = false;
      }
    }



    function annotatorBlobUrl(name) {
      const { blobBaseUrl, writerSasToken } = window.AnnotatorConfig;
      if (!blobBaseUrl || !writerSasToken) throw new Error('Azure upload requires an authorized session container SAS.');
      return `${blobBaseUrl}/${encodeURIComponent(name)}?${writerSasToken}`;
    }

    async function measureAzureClockOffset() {
      try {
        const { blobBaseUrl, viewerSasToken, writerSasToken } = window.AnnotatorConfig;
        const token = viewerSasToken || writerSasToken;
        if (!blobBaseUrl || !token) return;
        const url = `${blobBaseUrl}?restype=container&comp=list&maxresults=1&${token}`;

        const t0 = Date.now();
        const resp = await fetch(url, {
          method: 'GET',
          cache: 'no-store'
        });

        const t1 = Date.now();

        if (!resp.ok) {
          throw new Error(`HTTP ${resp.status} ${resp.statusText}`);
        }

        const dateHeader =
          resp.headers.get('Date') ||
          resp.headers.get('date');

        if (!dateHeader) {
          throw new Error('No Date header from Azure');
        }

        const serverMs = Date.parse(dateHeader);
        const clientAtMidpoint = (t0 + t1) / 2;
        azureClockOffsetMs = clientAtMidpoint - serverMs;

        console.log(
          '[ClockOffset] Azure Date =', dateHeader,
          'offsetMs =', azureClockOffsetMs
        );

        updateStatsTable(); // so "Clock offset vs Azure" row updates
      } catch (err) {
        console.error('measureAzureClockOffset failed:', err);
        // leave azureClockOffsetMs as-is (null or previous value)
      }
    }

    function saveBlobLocally(blob, filename) {
      try {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.style.display = 'none';

        document.body.appendChild(a);
        a.click();

        setTimeout(() => {
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
        }, 0);
      } catch (e) {
        console.error('Failed to trigger local download:', e);
      }
    }

    async function uploadCSVtoAzure(tableId) {
      // 1. Grab the table and convert to CSV
      const table = document.getElementById(tableId);
      const csv = tableToCSV(table);

      // 2. Build a timestamped blob name
      const ts = formatAppStartTimestamp();          // e.g. "2025-05-19_084215"
      const blobName = `${tableId}-${ts}.csv`;             // e.g. "statsTable-2025-05-19_084215.csv"


      // 5. Perform the upload
      const resp = await fetch(annotatorBlobUrl(blobName), {
        method: 'PUT',
        headers: {
          'x-ms-blob-type': 'BlockBlob',
          'Content-Type': 'text/csv'
        },
        body: csv
      });

      if (!resp.ok) {
        throw new Error(`Upload failed: ${resp.status} ${resp.statusText}`);
      }

      console.log(`✔ Uploaded ${blobName}`);
    }

    async function uploadDriveTrace() {
      const points = [];
      for (const { gpsTimestampMs, lat, lon, distance } of samplingTable) {
        if (!Number.isFinite(gpsTimestampMs) || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        if (points.length && gpsTimestampMs <= points.at(-1)[0]) continue;
        points.push([gpsTimestampMs, lat, lon, Number(distance) * 1000]);
      }
      if (!points.length) return false;
      const name = `${reportBaseName}_drive.json`;
      const body = JSON.stringify({ version: 1, role: sessionRole, deviceId: getPersistentDeviceId(), points });
      const response = await fetch(annotatorBlobUrl(name), {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'x-ms-blob-type': 'BlockBlob',
          'x-ms-meta-role': sessionRole,
          'x-ms-meta-startms': String(points[0][0]),
          'x-ms-meta-endms': String(points.at(-1)[0])
        },
        body
      });
      if (!response.ok) throw new Error(`Drive trace upload failed: ${response.status}`);
      return true;
    }

    function buildMinimalReportJson() {
      const testDetails = Object.entries(window.metaAnswers || {}).map(
        ([question, answer]) => ({
          question,
          answer
        })
      );

      const issues = logTable.map((row, i) => ({
        no: i + 1,
        issue: row.issue ?? '',
        date: row.date ?? '',
        time: row.time ?? '',
        phase: row.phase ?? '',
        temp: row.temp ?? '',
        weather: row.condition ?? '',
        lat: row.lat ?? '',
        lon: row.lon ?? '',
        distanceKm: row.dist ?? '',
        speedKmh: row.speed ?? '',
        road: row.roadType ?? '',
        comment: row.comment ?? '',
        isRed: !!row.isRed,
        country: row.country ?? ''
      }));

      return {
        schemaVersion: 1,
        reportBaseName,
        createdAt: new Date().toISOString(),
        source: 'Annotator',
        sheets: {
          'Test details': testDetails,
          'Issues': issues
        }
      };
    }

    async function uploadMinimalJsonToAzure() {
      const payload = buildMinimalReportJson();

      const jsonText = JSON.stringify(payload);
      const blob = new Blob([jsonText], {
        type: 'application/json'
      });

      const blobName = `${reportBaseName}_SMtrig.json`;


      try {
        if (!navigator.onLine) {
          throw new Error('Offline - skipping JSON cloud upload');
        }

        const resp = await fetch(annotatorBlobUrl(blobName), {
          method: 'PUT',
          headers: {
            'x-ms-blob-type': 'BlockBlob',
            'Content-Type': 'application/json'
          },
          body: blob
        });

        if (!resp.ok) {
          throw new Error(`JSON upload failed: ${resp.status} ${resp.statusText}`);
        }

        console.log(`✔ Uploaded minimal JSON: ${blobName}`);
      } catch (err) {
        console.error('Cloud JSON upload failed, saving locally instead:', err);
        saveBlobLocally(blob, blobName);
        throw err;
      }
    }

    async function uploadWorkbookToAzure() {
      const wb = XLSX.utils.book_new();

      workbookTables.forEach(({ id, name }) => {
        if (id === 'toggleDistanceTable' && !toggleDistanceEnabled) return;

        const tblEl = document.getElementById(id);
        if (!tblEl) {
          console.warn(`Table #${id} not found—skipping sheet "${name}"`);
          return;
        }

        let ws;

        if (id === 'logTable') {
          const rows = [[
            'No.',
            'Issue',
            'Date',
            'Time',
            'Phase',
            'Temp',
            'Weather',
            'Lat',
            'Lon',
            'Distance (km)',
            'Speed (km/h)',
            'Road',
            'Comment'
          ]];

          logTable.forEach((row, i) => {
            rows.push([
              i + 1,
              row.issue ?? '—',
              row.date ?? '—',
              row.time ?? '—',
              row.phase ?? '—',
              row.temp ?? '—',
              row.condition ?? '—',
              row.lat ?? '—',
              row.lon ?? '—',
              row.dist ?? '—',
              row.speed ?? '—',
              row.roadType ?? '—',
              row.comment ?? ''
            ]);
          });

          ws = XLSX.utils.aoa_to_sheet(rows);
        } else {
          ws = XLSX.utils.table_to_sheet(tblEl);
        }

        if (['Road types', 'Country', 'Weather', 'Phase'].includes(name)) {
          applyExcelPercentFormat(ws, 2);
        }

        XLSX.utils.book_append_sheet(wb, ws, name);
      });

      const samplingHeader = [
        "No", "Timestamp", "Latitude", "Longitude",
        "Distance (km)", "Speed (km/h)",
        "OSM Speed Limit (km/h)",
        "HERE Speed Limit (km/h)",
        "OSM Road type",
        "HERE Road type",
        "Fused Road type",
        "Country", "Issue"
      ];
      toggleDefs.forEach(def => samplingHeader.push(def.signal));

      const samplingAoA = [samplingHeader];

      samplingTable.forEach(entry => {
        const row = [
          entry.no,
          entry.timestamp,
          entry.lat,
          entry.lon,
          entry.distance,
          entry.speed,
          entry.legalSpeed,
          entry.hereLegalSpeed,
          entry.roadType || '',
          entry.hereRoadType || '',
          entry.fusedRoadType || '',
          entry.country || '',
          entry.issue || ''
        ];

        toggleDefs.forEach(def => {
          const valFromEntry = entry.toggles?.[def.signal];
          if (def.kind === 'tri') {
            const fallback = def.states?.[0] || 'Not tested';
            row.push(valFromEntry ?? fallback);
          } else {
            row.push(valFromEntry ?? def.offValue);
          }
        });

        samplingAoA.push(row);
      });

      const wsSampling = XLSX.utils.aoa_to_sheet(samplingAoA);
      XLSX.utils.book_append_sheet(wb, wsSampling, "Sampling");

      const triDefs = toggleDefs.filter(def => def.kind === 'tri');
      const changedTriDefs = triDefs.filter(def => triToggleTouched[def.signal]);

      if (changedTriDefs.length > 0) {
        const benchmarkAoA = [
          ["Label", "Signal", "Type", "Current value", "Comment"]
        ];

        changedTriDefs.forEach(def => {
          const value = toggleState[def.signal];
          const note = (toggleNotes[def.signal] || '').trim();

          benchmarkAoA.push([
            def.label || def.signal,
            def.signal,
            "3-state",
            value,
            note
          ]);
        });

        const wsBenchmark = XLSX.utils.aoa_to_sheet(benchmarkAoA);
        XLSX.utils.book_append_sheet(wb, wsBenchmark, "Benchmark");
      } else {
        console.log('No tri-state buttons pressed – skipping Benchmark sheet.');
      }

      const wbout = XLSX.write(wb, {
        bookType: 'xlsx',
        type: 'array'
      });

      const blob = new Blob([wbout], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      });

      const blobName = `${reportBaseName}.xlsx`;


      try {
        if (!navigator.onLine) {
          throw new Error('Offline – skipping cloud upload');
        }

        const resp = await fetch(annotatorBlobUrl(blobName), {
          method: 'PUT',
          headers: {
            'x-ms-blob-type': 'BlockBlob',
            'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          },
          body: blob
        });

        if (!resp.ok) {
          throw new Error(`Workbook upload failed: ${resp.status} ${resp.statusText}`);
        }

        console.log(`✔ Uploaded workbook: ${blobName}`);
        lastXlsxUploadMs = Date.now();
        updateUploadAgo();
      } catch (err) {
        console.error('Cloud workbook upload failed, saving locally instead:', err);
        saveBlobLocally(blob, blobName);
        throw err;
      }
    }

    async function exportMainContentToAzure() {
      const mainEl = document.getElementById('mainContent');
      const htmlDoc = `
    <!DOCTYPE html><html lang="en"><head>
      <meta charset="UTF-8"/>
      <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
      <title>Annotation Report</title>
      <style>
        /* your critical styles */
        body { font-family: Arial,sans-serif; margin:0; padding:0; }
        #mainContent { padding:20px; }
      </style>
    </head><body>
      ${mainEl.outerHTML}
    </body></html>`.trim();

      const blob = new Blob([htmlDoc], { type: 'text/html' });
      const blobName = `${reportBaseName}.html`;  // same base, different extension


      const resp = await fetch(annotatorBlobUrl(blobName), {
        method: 'PUT',
        headers: {
          'x-ms-blob-type': 'BlockBlob',
          'Content-Type': 'text/html'
        },
        body: blob
      });

      if (!resp.ok) {
        throw new Error(`HTML export failed: ${resp.status} ${resp.statusText}`);
      }
      console.log(`✔ Uploaded HTML report: ${blobName}`);
    }

    async function exportPDFToAzure() {
      // 0) Locate the live map and its parent wrapper
      const map2El = document.getElementById('map2');
      if (!map2El) {
        console.warn('exportPDFToAzure: #map2 not found, skipping PDF export.');
        return;
      }
      const wrapper = map2El.parentElement;
      const reportName = `${reportBaseName}.pdf`;

      // 1) Ensure there’s a hidden snapshot container alongside #map2
      let snapEl = wrapper.querySelector('#map2-snapshot');
      if (!snapEl) {
        snapEl = document.createElement('div');
        snapEl.id = 'map2-snapshot';
        snapEl.style.display = 'none';
        snapEl.style.width = map2El.style.width || '100%';
        snapEl.style.height = map2El.style.height || 'auto';
        wrapper.appendChild(snapEl);
      }

      // 2) Render the live map into the hidden container
      await new Promise(resolve => {
        leafletImage(map2, (err, canvas) => {
          if (!err && canvas) {
            const imgUrl = canvas.toDataURL('image/png');
            snapEl.innerHTML = `
          <img
            src="${imgUrl}"
            alt="Street View Snapshot"
            style="width:100%; height:auto; object-fit:cover;"
          >
        `;
          }
          resolve();
        });
      });

      // 3) Swap visibility: hide live map, show snapshot
      map2El.style.display = 'none';
      snapEl.style.display = 'block';

      // 4) Expand mainContent for HTML→PDF
      const mainEl = document.getElementById('mainContent');
      const origHeight = mainEl.style.height;
      const origOverflow = mainEl.style.overflow;
      mainEl.style.height = 'auto';
      mainEl.style.overflow = 'visible';

      try {
        // 5) Generate the PDF blob with html2pdf
        const opt = {
          margin: 0.2,
          filename: reportName,
          image: { type: 'jpeg', quality: 0.98 },
          html2canvas: { scale: 1.5, useCORS: true },
          jsPDF: {
            unit: 'in',
            format: 'a4',
            orientation: 'landscape'
          }
        };
        const pdfBlob = await html2pdf().set(opt).from(mainEl).outputPdf('blob');

        // 6) Upload to Azure
        const blobName = reportName;

        const resp = await fetch(annotatorBlobUrl(blobName), {
          method: 'PUT',
          headers: {
            'x-ms-blob-type': 'BlockBlob',
            'Content-Type': 'application/pdf'
          },
          body: pdfBlob
        });

        if (!resp.ok) {
          throw new Error(`PDF upload failed: ${resp.status} ${resp.statusText}`);
        }
        console.log(`✔ Uploaded PDF report: ${blobName}`);
      } finally {
        // 7) Restore everything: mainContent style, swap map back
        mainEl.style.height = origHeight;
        mainEl.style.overflow = origOverflow;
        snapEl.style.display = 'none';
        map2El.style.display = 'block';
      }
    }

    // 1) List the IDs you want to include, in order
    const SECTIONS_TO_EXPORT = [
      'metaContainer',         // Test details
      'statsContainer',        // Statistics
      'logTableContainer',     // Issue list
      'countContainer',        // KPI Calculation
      'mapContainer',          // Route view
      'streetsContainer',      // Road Types
      'countryContainer',      // Countries
      'weatherContainer',      // Weather
      'phaseContainer'        // Phase
    ];

    let sectionTexts = {};
    async function loadSectionTexts() {
      try {
        const resp = await fetch('config/sectionTexts.json');
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        sectionTexts = await resp.json();
      } catch (err) {
        console.warn('Could not load section-text mapping:', err);
        sectionTexts = {};
      }
    }

    async function exportCustomSectionsToAzure() {
      // 0) Load your external section-texts JSON
      await loadSectionTexts();

      // 1) Prep blob name & upload URL
      const blobName = `${reportBaseName}.pdf`;



      // 2) Create off-DOM wrapper sized to A4 width
      const tmp = document.createElement('div');
      tmp.id = 'pdf-custom-clone';
      Object.assign(tmp.style, {
        position: 'relative',
        width: '180mm',      /* tightened from 190mm */
        margin: '0 auto',
        background: '#fff',
        boxSizing: 'border-box',
      });
      document.body.appendChild(tmp);

      // 3) Inject CSS for headings, paragraphs, tables, snapshot-table column widths
      const style = document.createElement('style');
      style.textContent = `
    #pdf-custom-clone h2 {
      font-size: 18px;
      margin: 0.5em 0 0.2em;
    }
    #pdf-custom-clone p {
      font-size: 11px;
      margin: 0 0 8px;
    }
    #pdf-custom-clone table {
      width: 100% !important;
      table-layout: fixed;
      word-wrap: break-word;
      font-size: 9px;
      border-collapse: collapse;
    }
    #pdf-custom-clone th,
    #pdf-custom-clone td {
      padding: 4px;
      border: 1px solid #444;
      vertical-align: top;
    }
    .page-break { page-break-after: always; }
  `;
      tmp.appendChild(style);

      // 4) Clone each section in order, injecting header/text first
      SECTIONS_TO_EXPORT.forEach((id, idx) => {
        // 4a) Insert custom header + text if present
        const info = sectionTexts[id];
        if (info) {
          const h2 = document.createElement('h2');
          h2.textContent = info.header;
          tmp.appendChild(h2);
          const p = document.createElement('p');
          p.textContent = info.text;
          tmp.appendChild(p);
        }

        // 4b) Render charts as images, or clone the DOM section
        if (id === 'chartsContainer') {
          const wrapper = document.createElement('div');
          wrapper.id = 'chartsContainer';

          // Distance vs Time chart
          const distImg = new Image();
          distImg.src = distanceChart.toBase64Image();
          distImg.style.width = '100%';
          wrapper.appendChild(distImg);

          // Page-break between charts
          wrapper.appendChild(Object.assign(document.createElement('div'), { className: 'page-break' }));

          // Speed vs Distance chart
          const speedImg = new Image();
          speedImg.src = speedChart.toBase64Image();
          speedImg.style.width = '100%';
          wrapper.appendChild(speedImg);

          tmp.appendChild(wrapper);
        } else {
          const src = document.getElementById(id);
          if (src) {
            const clone = src.cloneNode(true);
            // Strip out interactive elements
            clone.querySelectorAll('button,input').forEach(n => n.remove());
            tmp.appendChild(clone);
          }
        }

        // 4c) Insert a page-break after each section (except last)
        if (idx < SECTIONS_TO_EXPORT.length - 1) {
          const pbr = document.createElement('div');
          pbr.className = 'page-break';
          tmp.appendChild(pbr);
        }
      });

      // 5) Prepare for html2canvas/pdf
      const htmlEl = document.documentElement;
      const bodyEl = document.body;
      const origHtmlOv = htmlEl.style.overflow;
      const origBodyOv = bodyEl.style.overflow;
      htmlEl.style.overflow = 'visible';
      bodyEl.style.overflow = 'visible';

      // 6) Generate PDF blob
      let pdfBlob;
      try {
        const opt = {
          margin: 5,
          filename: blobName,
          image: { type: 'jpeg', quality: 0.98 },
          html2canvas: { scale: 1, useCORS: true, scrollX: 0, scrollY: 0 },
          jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
        };
        pdfBlob = await html2pdf().set(opt).from(tmp).outputPdf('blob');
      } catch (err) {
        console.error('PDF generation failed:', err);
      } finally {
        htmlEl.style.overflow = origHtmlOv;
        bodyEl.style.overflow = origBodyOv;
        document.body.removeChild(tmp);
      }
      if (!pdfBlob) return;

      // 7) Upload PDF to Azure Blob Storage
      try {
        const resp = await fetch(annotatorBlobUrl(blobName), {
          method: 'PUT',
          headers: {
            'x-ms-blob-type': 'BlockBlob',
            'Content-Type': 'application/pdf'
          },
          body: pdfBlob
        });
        if (!resp.ok) throw new Error(`${resp.status} ${resp.statusText}`);
        console.log(`✔ Uploaded custom PDF as ${blobName}`);
      } catch (err) {
        console.error('Custom PDF upload failed:', err);
      }
    }

    function showEndSessionConfirmation() {
      return new Promise(resolve => {
        // Remove any stale end-session overlay before showing the confirmation card.
        const oldOverlay = document.getElementById('endSessionOverlay');
        if (oldOverlay) oldOverlay.remove();

        const overlay = document.createElement('div');
        overlay.id = 'endSessionOverlay';
        overlay.innerHTML = `
          <div id="endSessionCard">
            <h2>End test session?</h2>
            <div id="endSessionStatus">This will stop logging and upload all remaining session data.</div>
            <div id="endSessionDetail">The session will remain active if you cancel.</div>
            <div id="endSessionConfirmActions">
              <button id="cancelEndSessionBtn" type="button" class="bigButton blueButton">Cancel</button>
              <button id="confirmEndSessionBtn" type="button" class="bigButton redButton">End test</button>
            </div>
          </div>`;

        document.body.appendChild(overlay);

        const cancelBtn = document.getElementById('cancelEndSessionBtn');
        const confirmBtn = document.getElementById('confirmEndSessionBtn');
        let resolved = false;

        const finish = result => {
          if (resolved) return;
          resolved = true;
          document.removeEventListener('keydown', onKeyDown);
          overlay.remove();
          resolve(result);
        };

        const onKeyDown = e => {
          if (e.key === 'Escape') finish(false);
          if (e.key === 'Enter') finish(true);
        };

        cancelBtn?.addEventListener('click', () => finish(false));
        confirmBtn?.addEventListener('click', () => finish(true));
        document.addEventListener('keydown', onKeyDown);

        // Put focus on the safe choice by default.
        setTimeout(() => cancelBtn?.focus(), 0);
      });
    }

    function showEndSessionOverlay() {
      let overlay = document.getElementById('endSessionOverlay');
      if (overlay) return overlay;

      overlay = document.createElement('div');
      overlay.id = 'endSessionOverlay';
      overlay.innerHTML = `
        <div id="endSessionCard">
          <h2>Ending session...</h2>
          <div id="endSessionStatus">Preparing final data</div>
          <div id="endSessionProgressOuter"><div id="endSessionProgressInner"></div></div>
          <div id="endSessionDetail"></div>
          <ol id="endSessionSteps">
            <li id="endStepAudioStop">Waiting: finalize audio recording</li>
            <li id="endStepAudioZip">Waiting: create audio ZIP</li>
            <li id="endStepJson">Waiting: upload JSON</li>
            <li id="endStepXlsx">Waiting: upload XLSX</li>
            <li id="endStepDriveTrace">Waiting: upload GPS trace</li>
            <li id="endStepVideo">Waiting: upload session video</li>
            <li id="endStepAudioUpload">Waiting: upload audio ZIP</li>
          </ol>
          <button id="retryAudioUploadBtn" class="bigButton blueButton" style="display:none;margin-top:16px;">Retry audio upload</button>
        </div>`;
      document.body.appendChild(overlay);
      return overlay;
    }

    function updateEndSessionUi(status, detail = '', pct = null) {
      const statusEl = document.getElementById('endSessionStatus');
      const detailEl = document.getElementById('endSessionDetail');
      const bar = document.getElementById('endSessionProgressInner');
      if (statusEl) statusEl.textContent = status;
      if (detailEl) detailEl.textContent = detail;
      if (bar && pct != null) bar.style.width = `${Math.max(0, Math.min(100, pct))}%`;
    }

    function setEndStep(id, text, state = 'working') {
      const el = document.getElementById(id);
      if (!el) return;
      const prefix = state === 'done' ? '✓' : state === 'error' ? '⚠' : state === 'skip' ? '–' : '⏳';
      el.textContent = `${prefix} ${text}`;
    }

    async function createAudioZipBlob() {
      const segments = await getAudioSegmentsForSession();
      if (!segments.length) return { blob: null, count: 0, totalBytes: 0 };

      const zip = new JSZip();
      let totalBytes = 0;
      segments.forEach(seg => {
        totalBytes += Number(seg.size) || seg.blob?.size || 0;
        zip.file(seg.filename, seg.blob, { binary: true, compression: 'STORE' });
      });

      zip.file('audio_manifest.json', JSON.stringify({
        schemaVersion: 1,
        reportBaseName,
        createdAt: new Date().toISOString(),
        segmentDurationTargetSeconds: AUDIO_SEGMENT_MS / 1000,
        bitrateTarget: AUDIO_BITRATE,
        segments: segments.map(seg => ({
          segmentNo: seg.segmentNo,
          filename: seg.filename,
          startTime: new Date(seg.startMs).toISOString(),
          endTime: new Date(seg.endMs).toISOString(),
          mimeType: seg.mimeType,
          size: seg.size
        }))
      }, null, 2));

      const blob = await zip.generateAsync(
        { type: 'blob', compression: 'STORE' },
        meta => updateEndSessionUi('Creating audio ZIP...', `${Math.round(meta.percent)}%`, 10 + meta.percent * 0.20)
      );
      return { blob, count: segments.length, totalBytes };
    }

    function uploadBlobWithProgress(uploadUrl, blob, contentType, onProgress) {
      return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('PUT', uploadUrl, true);
        xhr.setRequestHeader('x-ms-blob-type', 'BlockBlob');
        xhr.setRequestHeader('Content-Type', contentType);
        xhr.upload.onprogress = e => {
          if (e.lengthComputable && onProgress) onProgress(e.loaded, e.total);
        };
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) resolve();
          else reject(new Error(`Upload failed: ${xhr.status} ${xhr.statusText}`));
        };
        xhr.onerror = () => reject(new Error('Network error during upload'));
        xhr.onabort = () => reject(new Error('Upload aborted'));
        xhr.send(blob);
      });
    }

    async function uploadFinalAudioZip() {
      if (!finalAudioZipBlob) return false;
      finalAudioZipName = `${reportBaseName}_audio.zip`;
      const uploadUrl = annotatorBlobUrl(finalAudioZipName);

      if (!navigator.onLine) throw new Error('Offline - audio ZIP remains stored locally');

      await uploadBlobWithProgress(uploadUrl, finalAudioZipBlob, 'application/zip', (loaded, total) => {
        const pct = total > 0 ? loaded / total : 0;
        const mbLoaded = (loaded / 1024 / 1024).toFixed(1);
        const mbTotal = (total / 1024 / 1024).toFixed(1);
        updateEndSessionUi('Uploading audio ZIP...', `${mbLoaded} MB / ${mbTotal} MB`, 70 + pct * 29);
      });

      await clearAudioSegmentsForSession();
      console.log(`✔ Uploaded audio ZIP as ${finalAudioZipName}`);
      return true;
    }

    // 1) Grab the existing Upload button
    const uploadNowBtn = document.getElementById('uploadNowButton');

    // 2) Helper to show a brief spinner state (you already have this)
    function withSpinner(btn, fn) {
      const orig = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner"></span> Uploading…';
      return fn()
        .catch(err => console.error('Manual upload failed:', err))
        .finally(() => {
          btn.disabled = false;
          btn.innerHTML = orig;
        });
    }

    // 3) Wire it all together
    uploadNowBtn.addEventListener('click', () => {
      withSpinner(uploadNowBtn, async () => {
        await runCloudUploads('manual');
        console.log('✔ All uploads complete');
      });
    });

    // Stop testing button
    const stopBtn = document.getElementById('stopTestingBtn');
    if (stopBtn) {
      stopBtn.addEventListener('click', (e) => withSpinner(stopBtn, () => stopTesting(e)));
    }

