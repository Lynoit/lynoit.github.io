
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

