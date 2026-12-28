function buildTruePositiveDistancesTableHTML(wb){
  const samplingName = wb.SheetNames.find(n => n.toLowerCase() === 'sampling');
  if (!samplingName) return '';

  const sheet = wb.Sheets[samplingName];
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false });
  if (!rows || rows.length < 2) return '';

  const hdr = rows[0].map(v => String(v ?? '').trim());

  // ---- helpers ----
  const toNum = v => {
    if (v == null) return null;
    const s = String(v).trim().replace(/[^\d,.\-]/g,'').replace(',', '.');
    const n = parseFloat(s);
    return Number.isFinite(n) ? n : null;
  };

  const isTrueCell = (v) => (
    v === true ||
    v === 1 || v === '1' ||
    (typeof v === 'string' && v.trim().toLowerCase() === 'true') ||
    v === 'TRUE'
  );

  // Pretty-name transform: drop trailing "correct" or "_correct", replace underscores with space
  const pretty = (raw) => String(raw || '')
    .replace(/_?correct\s*$/i, '')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // ---- Distance column (E) detection ----
  let distIdx = 4; // E by default
  if (!hdr[distIdx]) {
    const guess = hdr.findIndex(h => /(^|[^a-z])dist(ance)?([^a-z]|$)|\bkm\b/i.test(h));
    if (guess >= 0) distIdx = guess;
  }

  // Raw values from distance column (could be cumulative OR per-row increments)
  const val = rows.map(r => toNum(r?.[distIdx])); // includes header row as val[0]
  const dataVal = val.slice(1); // data rows only

  // Heuristic: treat as cumulative if ≥70% of deltas are ≥0
  let nonneg = 0, totalD = 0;
  for (let i = 1; i < dataVal.length; i++){
    if (Number.isFinite(dataVal[i]) && Number.isFinite(dataVal[i-1])) {
      totalD++;
      if (dataVal[i] - dataVal[i-1] >= 0) nonneg++;
    }
  }
  const isCumulative = (totalD > 0) ? (nonneg / totalD >= 0.7) : true;

  const cum = [];
  const inc = [];

  if (isCumulative){
    let prev = null;
    for (let r = 1; r < rows.length; r++){
      const cur = dataVal[r-1];
      cum[r] = Number.isFinite(cur) ? cur : (Number.isFinite(cum[r-1]) ? cum[r-1] : null);
      if (Number.isFinite(cur) && Number.isFinite(prev)) inc[r] = Math.max(0, cur - prev);
      else if (Number.isFinite(cur) && !Number.isFinite(prev)) inc[r] = Math.max(0, cur);
      else inc[r] = 0;
      prev = Number.isFinite(cur) ? cur : prev;
    }
  } else {
    // per-row increments → build cumulative by summing
    let acc = 0;
    for (let r = 1; r < rows.length; r++){
      const v = dataVal[r-1];
      const add = Number.isFinite(v) ? Math.max(0, v) : 0;
      acc += add;
      cum[r] = acc;
      inc[r] = add;
    }
  }

  // last cumulative distance (session end)
  let lastCum = null;
  for (let r = rows.length - 1; r >= 1; r--){
    if (Number.isFinite(cum[r])) { lastCum = cum[r]; break; }
  }
  if (lastCum == null) return '';

  // ---- Road type indices (K,L,M) ----
  // Default to fixed columns K/L/M. If headers exist and match, prefer them.
  let kHigh = 10, kCountry = 11, kCity = 12; // 0-based indices for K/L/M

  // Optional header-based detection (nice if someone inserted columns)
  const hLower = hdr.map(h => String(h ?? '').toLowerCase());
  const hiGuess = hLower.findIndex(h => /road[_\s-]*type.*highway/.test(h) || /highway.*road[_\s-]*type/.test(h));
  const coGuess = hLower.findIndex(h => /road[_\s-]*type.*country/.test(h) || /country.*road[_\s-]*type/.test(h));
  const ciGuess = hLower.findIndex(h => /road[_\s-]*type.*city/.test(h) || /city.*road[_\s-]*type/.test(h));

  if (hiGuess >= 0) kHigh = hiGuess;
  if (coGuess >= 0) kCountry = coGuess;
  if (ciGuess >= 0) kCity = ciGuess;

  // Determine row road type: only if EXACTLY one of K/L/M is true
  function rowRoadType(r){
    const row = rows[r] || [];
    const a = isTrueCell(row[kHigh]);
    const b = isTrueCell(row[kCountry]);
    const c = isTrueCell(row[kCity]);
    const n = (a?1:0) + (b?1:0) + (c?1:0);
    if (n !== 1) return null; // ignore (none or multiple)
    if (a) return 'Highway';
    if (b) return 'Country';
    return 'City';
  }

  // ---- Find _correct columns (from I and right) ----
  const candidates = [];
  for (let c = 8; c < hdr.length; c++){
    const name = hdr[c];
    if (/_correct\s*$/i.test(String(name || ''))) candidates.push({ idx: c, name: String(name).trim() });
  }
  if (!candidates.length) return '';

  const results = [];

  for (const { idx, name } of candidates){
    // ===== overall (existing logic) =====
    let tpDist = 0;
    let firstTrueRow = null;

    for (let r = 1; r < rows.length; r++){
      const v = rows[r]?.[idx];
      const isTrue = isTrueCell(v);
      if (!isTrue) continue;
      if (firstTrueRow == null) firstTrueRow = r;
      tpDist += (inc[r] || 0);
    }

    if (firstTrueRow == null) continue;

    const distAtFirstTrue = cum[firstTrueRow];
    if (!Number.isFinite(distAtFirstTrue)) continue;

    const totalDist = Math.max(0, lastCum - distAtFirstTrue);
    if (totalDist <= 0) continue;

    const baseName = pretty(name);
    results.push({ name: `${baseName} — Total`, pct: (tpDist / totalDist) * 100 });

    // ===== per-road-type (NEW) =====
    const roadTypes = ['Highway', 'Country', 'City'];

    for (const rt of roadTypes){
      let firstTrueRowRT = null;

      // Find first row where KPI is true AND road type matches (and K/L/M is exclusive)
      for (let r = 1; r < rows.length; r++){
        if (rowRoadType(r) !== rt) continue;
        const v = rows[r]?.[idx];
        if (isTrueCell(v)) { firstTrueRowRT = r; break; }
      }
      if (firstTrueRowRT == null) continue;

      // Denominator: distance in that road type from firstTrueRowRT to end (exclusive K/L/M rows only)
      let denom = 0;
      let numer = 0;

      for (let r = firstTrueRowRT; r < rows.length; r++){
        if (rowRoadType(r) !== rt) continue; // ignore non-exclusive or other types
        const dInc = (inc[r] || 0);
        denom += dInc;

        const v = rows[r]?.[idx];
        if (isTrueCell(v)) numer += dInc;
      }

      if (denom > 0){
        results.push({
          name: `${baseName} — ${rt}`,
          pct: (numer / denom) * 100
        });
      }
    }
  }

  if (!results.length) return '';

  const rowsHtml = results
    .map(r => `<tr><td>${escapeHtml(r.name)}</td><td>${r.pct.toFixed(1)}%</td></tr>`)
    .join('');

  return `
    <h2>True positive distances</h2>
    <table class="report-table">
      <thead><tr><th>True positive KPI</th><th>Percentage</th></tr></thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  `;
}

// ---------- SESSION VIEWER ----------

// Make a SheetJS-generated table look like our "TP distances" table:
// - add .report-table
// - ensure we have <thead> and header cells are <th> (not <td>)
