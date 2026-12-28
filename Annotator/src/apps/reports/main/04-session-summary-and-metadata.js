    function computeMileageAndPathFromSampling(sheet) {
      const rows = XLSX.utils.sheet_to_json(sheet, { header: 1 });
      if (rows.length < 3) return { km: null, path: [] };

      const headers = rows[0].map(h => String(h ?? '').toLowerCase());
      const latIdx = headers.findIndex(h => h.includes('lat'));
      const lonIdx = headers.findIndex(h => h.includes('lon') || h.includes('lng') || h.includes('long'));
      if (latIdx < 0 || lonIdx < 0) return { km: null, path: [] };

      let km = 0, prev = null;
      const path = [];
      for (let i = 1; i < rows.length; i++) {
        const lat = parseFloat(rows[i][latIdx]);
        const lon = parseFloat(rows[i][lonIdx]);
        if (isNaN(lat) || isNaN(lon)) continue;
        path.push([lat, lon]);
        if (prev) km += haversine(prev[0], prev[1], lat, lon) / 1000;
        prev = [lat, lon];
      }
      return { km: Math.round(km), path };
    }

    // --- Mean Temp + Mode Weather from the "Issue/Issues" sheet ---
    function computeTempWeatherFromIssuesSheet(sheet){
      const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false });
      if (rows.length < 2) return { meanTempC: null, weatherAgg: null };

      const headers = rows[0].map(h => String(h ?? '').trim().toLowerCase());
      const tempIdx = headers.findIndex(h => /\btemp\b/.test(h) || /temperature/.test(h));
      const wxIdx   = headers.findIndex(h => /weather/.test(h) || /condition/.test(h));

      const temps = [];
      const wxCounts = new Map();

      const normWx = (s)=>{
        if (s == null) return null;
        const v = String(s).trim().toLowerCase();
        if (!v) return null;
        if (/thunder|storm/.test(v)) return 'Storm';
        if (/snow|blizzard|sleet/.test(v)) return 'Snow';
        if (/rain|drizzle|shower/.test(v)) return 'Rain';
        if (/fog|mist|haze/.test(v)) return 'Fog';
        if (/cloud|overcast/.test(v)) return 'Cloudy';
        if (/clear|sun/.test(v)) return 'Clear';
        if (/wind/.test(v)) return 'Wind';
        return v.charAt(0).toUpperCase() + v.slice(1);
      };

      const parseTempFromValue = (val) => {
        if (val == null) return null;
        const s = String(val).trim();
        if (!s) return null;
        let m = s.match(/(-?\d+(?:[.,]\d+)?)\s*°?\s*c\b/i);
        if (!m) m = s.match(/temp(?:erature)?[^0-9\-]*(-?\d+(?:[.,]\d+)?)/i);
        if (!m) return null;
        const num = parseFloat(m[1].replace(',', '.'));
        return Number.isFinite(num) ? num : null;
      };

      for (let r = 1; r < rows.length; r++){
        const row = rows[r];
        if (tempIdx >= 0){
          const t = parseTempFromValue(row[tempIdx]);
          if (t != null) temps.push(t);
        } else {
          for (let c = 0; c < row.length; c++){
            const t = parseTempFromValue(row[c]);
            if (t != null){ temps.push(t); break; }
          }
        }

        if (wxIdx >= 0){
          const w = normWx(row[wxIdx]);
          if (w) wxCounts.set(w, (wxCounts.get(w)||0) + 1);
        } else {
          for (let c = 0; c < row.length; c++){
            const cell = row[c];
            if (cell == null) continue;
            const m = String(cell).match(/weather\s*:\s*([a-z][a-z\s\-]+)/i);
            if (m){
              const w = normWx(m[1]);
              if (w) wxCounts.set(w, (wxCounts.get(w)||0) + 1);
              break;
            }
          }
        }
      }

      const meanTempC = temps.length
        ? Math.round((temps.reduce((a,b)=>a+b,0) / temps.length) * 10) / 10
        : null;

      let weatherAgg = null;
      if (wxCounts.size){
        weatherAgg = Array.from(wxCounts.entries()).sort((a,b)=> b[1] - a[1])[0][0];
      }

      return { meanTempC, weatherAgg };
    }

    function computeTempWeatherFromIssues(wb){
      const issueSheets = wb.SheetNames.filter(n => /issue/i.test(n));
      for (const name of issueSheets){
        const res = computeTempWeatherFromIssuesSheet(wb.Sheets[name]);
        if (res.meanTempC != null || res.weatherAgg != null) return res;
      }
      for (const name of wb.SheetNames){
        if (name.toLowerCase() === 'sampling') continue;
        const res = computeTempWeatherFromIssuesSheet(wb.Sheets[name]);
        if (res.meanTempC != null || res.weatherAgg != null) return res;
      }
      return { meanTempC: null, weatherAgg: null };
    }

    function countIssuesFromWorkbook(wb) {
      const norm = s => String(s||'').toLowerCase().replace(/\s+/g,'');
      for (const name of wb.SheetNames) {
        if (name.toLowerCase() === 'sampling') continue;
        const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1 });
        if (rows.length < 2) continue;
        const hdrs = rows[0].map(norm);
        const latIdx = hdrs.findIndex(h => h.includes('lat'));
        const lonIdx = hdrs.findIndex(h => h.includes('lon') || h.includes('lng') || h.includes('long'));
        if (latIdx < 0 || lonIdx < 0) continue;
        let count = 0;
        for (let i = 1; i < rows.length; i++) {
          const lat = parseFloat(rows[i][latIdx]);
          const lon = parseFloat(rows[i][lonIdx]);
          if (!isNaN(lat) && !isNaN(lon)) count++;
        }
        if (count > 0) return count;
      }
      return 0;
    }
    
    // Reads "Statistics" sheet → row/col labeled "Total test distance" (e.g. "518.6 km")
function extractTotalDistanceKmFromStatistics(wb){
  const sheetName = wb.SheetNames.find(n => /statistics/i.test(n));
  if (!sheetName) return null;

  const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, blankrows: false });
  if (!rows || !rows.length) return null;

  const norm = v => String(v ?? '').trim();
  const isLabel = v => /total\s*test\s*distance/i.test(String(v ?? ''));

  const parseKm = v => {
    if (v == null) return null;
    const s = norm(v);
    if (!s) return null;
    // match "518.6 km" or "518,6 km" or plain number
    let m = s.match(/(-?\d+(?:[.,]\d+)?)\s*km\b/i);
    if (!m) m = s.match(/-?\d+(?:[.,]\d+)?/);
    if (!m) return null;
    const val = parseFloat(m[0].replace(',', '.'));
    return Number.isFinite(val) ? Math.round(val) : null; // keep km as integer like before
  };

  // Try common key→value patterns
  for (let r = 0; r < rows.length; r++){
    const row = rows[r];
    for (let c = 0; c < row.length; c++){
      if (isLabel(row[c])){
        // prefer right cell, else cell below
        const right = (c + 1 < row.length) ? row[c+1] : null;
        const down  = (rows[r+1]?.[c]);
        const fromRight = parseKm(right);
        if (fromRight != null) return fromRight;
        const fromDown  = parseKm(down);
        if (fromDown  != null) return fromDown;
      }
    }
  }

  // Fallback: scan entire sheet for a lone "518.6 km"
  for (let r = 0; r < rows.length; r++){
    for (let c = 0; c < rows[r].length; c++){
      const km = parseKm(rows[r][c]);
      if (km != null) return km;
    }
  }
  return null;
}

// Extract [lat, lon] points from the first non-Sampling sheet that has lat/lon
function extractIssueCoordsFast(wb){
  const out = [];
  const isOK = (lat, lon) =>
    Number.isFinite(lat) && Number.isFinite(lon) &&
    lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;

  for (const name of wb.SheetNames){
    if (name.toLowerCase() === 'sampling') continue;

    const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, blankrows: false });
    if (rows.length < 2) continue;

    const hdrs = rows[0].map(h => String(h ?? '').toLowerCase());
    const latIdx = hdrs.findIndex(h => h.includes('lat'));
    const lonIdx = hdrs.findIndex(h => h.includes('lon') || h.includes('lng') || h.includes('long'));
    if (latIdx < 0 || lonIdx < 0) continue;

    for (let r = 1; r < rows.length; r++){
      const lat = parseFloat(rows[r][latIdx]);
      const lon = parseFloat(rows[r][lonIdx]);
      if (isOK(lat, lon)) out.push([lat, lon]);
    }
    break; // first sheet with coords is enough
  }
  return out;
}
    
// Uses loadWorkbook(filename) → Promise<{ wb, buf }>
async function fetchSessionSummary(filename) {
  if (summaryCache.has(filename)) return summaryCache.get(filename);

  const { wb } = await loadWorkbook(filename);

  // 1) Mileage (Statistics preferred, Sampling fallback)
  let mileageKm = extractTotalDistanceKmFromStatistics(wb);
  if (mileageKm == null) {
    const samplingName = wb.SheetNames.find(n => n.toLowerCase() === 'sampling');
    if (samplingName) {
      const { km } = computeMileageAndPathFromSampling(wb.Sheets[samplingName]);
      mileageKm = km;
    }
  }

  // 2) Temp/Weather + issue count
  const { meanTempC, weatherAgg } = computeTempWeatherFromIssues(wb);
  const issueCount = countIssuesFromWorkbook(wb);

  // 3) Test details
  let testObject = null, testPurpose = null;
  let adcuSoftware = null, participants = null;
  try {
    const details = extractTestDetails(wb);

    // Keys are all lowercased by extractTestDetails
    testObject  = details['test object'] || details['object'] || details['vehicle'] || null;
    testPurpose = details['purpose'] || details['test purpose'] || null;

    // ADCU software variants
    adcuSoftware =
      details['adcu software'] ||
      details['adcu sw'] ||
      details['adcu sw version'] ||
      details['ecu software'] ||
      null;

    // Participants / Participant
    participants =
      details['participants'] ||
      details['participant'] ||
      null;
  } catch {}
  
// 4) Comments + stable test group key
let additionalComment = null; // keep for UI (latest)
let testGroupKey = null;      // use for grouping (stable)
try {
  additionalComment = extractLatestAdditionalComment(wb) || null;
  testGroupKey      = extractTestGroupKey(wb) || null;
} catch (e) {
  // ignore
}

  // 4) KPI score (sum column / total KPIs → 1 decimal → scoreFromRate)
  let kpiScore = null, kpiAvgPer1k = null;

  try {
    const totalKpis = await getTotalKpis();
    if (typeof totalKpis === 'number' && totalKpis > 0) {
      const kpiSheetName = wb.SheetNames.find(n => /kpi/i.test(n));
      if (kpiSheetName && typeof extractAvgEventsPer1kFromSheet === 'function') {
        // NOTE: your extractAvgEventsPer1kFromSheet returns the SUM (by design)
        const sum = extractAvgEventsPer1kFromSheet(wb.Sheets[kpiSheetName]);
        if (sum != null) {
          const avg = sum / totalKpis;
          kpiAvgPer1k = Math.round(avg * 10) / 10;   // 1 decimal
          kpiScore    = scoreFromRate(kpiAvgPer1k);  // 1..10
        }
      }
    }
  } catch {}

const summary = {
  mileageKm, issueCount, meanTempC, weatherAgg,
  testObject, testPurpose,
  adcuSoftware, participants,
  kpiScore, kpiAvgPer1k,
  additionalComment,   // latest (display)
  testGroupKey,        // stable (grouping)
  loaded: true
};

  summaryCache.set(filename, summary);
  return summary;
}

    // Read "Test details" sheet (col1=label, col2=value) → map
function extractTestDetails(wb){
  const details = {};
  const sheetName = wb.SheetNames.find(n => /test\s*details/i.test(n));
  if (!sheetName) return details;

  const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, blankrows: false });
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    if (!row || row.length < 2) continue;
    const keyRaw = row[0];
    const valRaw = row[1];
    if (keyRaw == null || valRaw == null) continue;
    const key = String(keyRaw).trim().toLowerCase();
    const val = String(valRaw).trim();
    if (!key || !val) continue;
    details[key] = val;
  }
  return details;
}

// Returns ALL additional comments in order (top→bottom in the sheet).
function extractAdditionalComments(wb){
  const sheetName = wb.SheetNames.find(n => /test\s*details/i.test(n));
  if (!sheetName) return [];

  const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], {
    header: 1,
    blankrows: false
  });

  const out = [];
  for (let r = 0; r < rows.length; r++){
    const row = rows[r];
    if (!row || row.length < 2) continue;

    const label = String(row[0] ?? '').trim().toLowerCase();
    const val   = String(row[1] ?? '').trim();
    if (!label || !val) continue;

    if (label === 'additional comment' || label.startsWith('additional comment')) {
      out.push(val);
    }
  }
  return out;
}

// Stable group key derived from comments.
// Priority:
// 1) If any comment contains "TG:" / "Test group:" / "[TG]" style → use that value
// 2) Else use the FIRST additional comment (stable across appends)
// 3) Else null
function extractTestGroupKey(wb){
  const comments = extractAdditionalComments(wb);
  if (!comments.length) return null;

  // Look for an explicit group tag in ANY comment
  // Examples it matches:
  // "TG: Winter tyres"
  // "Test group: Radar tuning"
  // "[TG] Night run"
  const tagRe = /(?:^|\b)(?:tg|test\s*group)\s*[:=\]]\s*(.+)$/i;
  const bracketRe = /^\s*\[tg\]\s*(.+)\s*$/i;

  for (const c of comments){
    let m = c.match(bracketRe);
    if (m && m[1]) return m[1].trim();

    m = c.match(tagRe);
    if (m && m[1]) return m[1].trim();
  }

  // Fallback: first comment is stable
  return comments[0].trim() || null;
}

// For display in sidebar etc: keep the latest comment (what you currently do)
function extractLatestAdditionalComment(wb){
  const all = extractAdditionalComments(wb);
  return all.length ? all[all.length - 1] : null;
}
    
function rerenderTestDetailsTable(wb) {
  // Find the Test details sheet
  const sheetName = wb.SheetNames.find(n => /test\s*details/i.test(n));
  if (!sheetName) return;

  const ws = wb.Sheets[sheetName];

  // Generate fresh HTML for that sheet
  const html = XLSX.utils.sheet_to_html(ws, { id: sheetName });

  // Parse HTML into a temporary container so we can grab the <table>
  const tmp = document.createElement('div');
  tmp.innerHTML = html;
  const newTable = tmp.querySelector('table');
  if (!newTable) return;

  // Find the existing table in the DOM and replace it
  const oldTable = document.getElementById(sheetName);
  if (oldTable) {
    oldTable.replaceWith(newTable);
  }
}
    
// --- Countries parser (from "Country" sheet or fallback Test details) ---
// Uses loadWorkbook(filename) → Promise<{ wb, buf }>
function fetchCountriesForFile(filename){
  if (countryCache.has(filename)) {
    const cached = countryCache.get(filename);
    return Promise.resolve(Array.isArray(cached) ? cached : (cached ? [cached] : []));
  }

  return loadWorkbook(filename)
    .then(({ wb }) => {
      const out = new Set();

      // Prefer a sheet that looks like "Country"
      const countrySheetName = wb.SheetNames.find(n => /country/i.test(n));
      if (countrySheetName) {
        const rows = XLSX.utils.sheet_to_json(wb.Sheets[countrySheetName], { header: 1, blankrows: false });
        if (rows.length) {
          const headers = rows[0].map(v => String(v ?? '').trim().toLowerCase());
          const colIdx = headers.findIndex(h => h.includes('country'));
          if (colIdx >= 0) {
            for (let r = 1; r < rows.length; r++) {
              const v = rows[r][colIdx];
              if (v != null && String(v).trim()) out.add(String(v).trim());
            }
          } else {
            // Fallback: try simple key/value style or single-column lists
            for (let r = 0; r < rows.length; r++) {
              const a = rows[r][0], b = rows[r][1];
              const aStr = String(a ?? '').trim().toLowerCase();
              if (aStr.includes('country') && b != null && String(b).trim()) out.add(String(b).trim());
              if (!aStr && rows[r].length === 1) {
                const val = rows[r][0];
                if (val != null && String(val).trim()) out.add(String(val).trim());
              }
            }
          }
        }
      }

      // If still empty, fall back to "Test details"
      if (out.size === 0) {
        const details = extractTestDetails(wb);
        const maybe = details['country'] || details['test country'] || details['location country'] || null;
        if (maybe && String(maybe).trim()) out.add(String(maybe).trim());
      }

      // Normalize to English when possible (e.g., "Sverige" -> "Sweden"),
      // but keep original label if we don't have a mapping.
      const normalized = Array.from(out)
        .map(s => String(s).trim())
        .filter(Boolean)
        .map(s => (typeof canonicalEU === 'function' ? (canonicalEU(s) || s) : s));

      countryCache.set(filename, normalized);
      return normalized;
    })
    .catch(() => {
      countryCache.set(filename, []);
      return [];
    });
}

// ---------- Europe country canonical names & centroids (EXPANDED) ----------
