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

