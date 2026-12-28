    // ---------- CONFIG ----------
    const SAS_TOKEN = window.AnnotatorConfig.viewerSasToken;    
    const BASE_URL = window.AnnotatorConfig.blobBaseUrl;
    const MIN_KM_FOR_OVERVIEW = 1;
    const ACTIVE_WINDOW_MS = 10 * 60 * 1000; // 10 minutes

    // ---------- TEMP PERF FLAGS ----------
    const DISABLE_OVERVIEW_HEATMAPS = true; // activity + country + temp + weather
    const DISABLE_EU_MILEAGE_MAP    = true; // EU mileage + issue dots

    // ---------- CACHES / HELPERS ----------
    const summaryCache = new Map(); // filename -> { mileageKm, issueCount, meanTempC, weatherAgg, loaded:true }
    const blobMeta = new Map();     // filename -> lastModifiedMs (strict sort)
    const driveIndex = new Map(); // workbook filename -> role and GPS time range
    const countryCache = new Map(); // filename -> array of countries
    const fileToTestGroup = new Map();

    // Parse each workbook at most once per session

  // ===== PASSWORD GATE (client-side; not truly secure) =====

  const APP_PASSWORD = window.AnnotatorConfig.viewerPassword; // change to your own
  const SESSION_KEY = "annotator_viewer_ok";

// ---------- SESSION AGE FILTER ----------
const SESSION_FILTER_OPTIONS = [
  { value: '1m', label: '1 month' },
  { value: '3m', label: '3 months' },
  { value: '1y', label: '1 year' },
  { value: 'all', label: 'All' }
];

const SESSION_FILTER_STORAGE_KEY = 'annotator_session_age_filter';
let currentSessionAgeFilter =
  sessionStorage.getItem(SESSION_FILTER_STORAGE_KEY) || '3m'; // default = 3 months

function getCutoffDateForFilter(filterValue){
  if (filterValue === 'all') return null;

  const now = new Date();
  const cutoff = new Date(now);

  if (filterValue === '1m') {
    cutoff.setMonth(cutoff.getMonth() - 1);
  } else if (filterValue === '3m') {
    cutoff.setMonth(cutoff.getMonth() - 3);
  } else if (filterValue === '1y') {
    cutoff.setFullYear(cutoff.getFullYear() - 1);
  } else {
    cutoff.setMonth(cutoff.getMonth() - 3);
  }

  return cutoff;
}

// Prefer session date from filename; fall back to blob Last-Modified
function getSessionTimestampMs(blob){
  const m = String(blob.name || '').match(/(\d{4}-\d{2}-\d{2})/);
  if (m) {
    const parsed = Date.parse(`${m[1]}T00:00:00`);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return blob.lastModifiedMs || 0;
}

function filterBlobsByAge(blobs, filterValue){
  const cutoff = getCutoffDateForFilter(filterValue);
  if (!cutoff) return blobs.slice();

  const cutoffMs = cutoff.getTime();
  return blobs.filter(b => getSessionTimestampMs(b) >= cutoffMs);
}

function setSessionAgeFilter(value){
  currentSessionAgeFilter = value;
  sessionStorage.setItem(SESSION_FILTER_STORAGE_KEY, value);
}    

  (function requirePasswordIfNeeded() {
    // already authenticated this tab
    if (sessionStorage.getItem(SESSION_KEY) === "1") return;

    if (APP_PASSWORD === null) {
      document.body.innerHTML = '<h2 style="padding:20px">Reports Viewer requires configuration</h2><p style="padding:20px">Set viewerPassword in config/local.js, then reload. <a href="index.html">Project home</a></p>';
      throw new Error('Reports Viewer password not configured');
    }
    let ok = false;
    for (let tries = 0; tries < 3; tries++) {
      const input = prompt("Enter password to open Reports Viewer:");
      if (input === null) {
        document.body.innerHTML =
          '<h2 style="padding:20px;color:#900;">Access cancelled.</h2>';
        throw new Error("User cancelled password prompt");
      }
      if (input === APP_PASSWORD) {
        ok = true;
        break;
      }
      alert("Wrong password, try again.");
    }

    if (!ok) {
      document.body.innerHTML =
        '<h2 style="padding:20px;color:#900;">Access denied.</h2>';
      throw new Error("Access denied (wrong password)");
    }

    sessionStorage.setItem(SESSION_KEY, "1");
  })();

let currentSessionTextFilter = '';

