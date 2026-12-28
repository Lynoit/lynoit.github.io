function scoringLegendHtml(){
  return `
  <div class="score-legend" aria-label="Scoring legend (1 worst, 10 best)">
    <div class="score-box s1"><strong>1</strong><small>Worst</small><span class="score-th">≥ 100</span></div>
    <div class="score-box s2"><strong>2</strong><small>Too bad</small><span class="score-th">≥ 50</span></div>
    <div class="score-box s3"><strong>3</strong><small>Bad</small><span class="score-th">≥ 20</span></div>
    <div class="score-box s4"><strong>4</strong><small>Not good</small><span class="score-th">≥ 10</span></div>
    <div class="score-box s5"><strong>5</strong><small>Unacceptable</small><span class="score-th">≥ 5</span></div>
    <div class="score-box s6"><strong>6</strong><small>Marginal</small><span class="score-th">≥ 2</span></div>
    <div class="score-box s7"><strong>7</strong><small>Acceptable</small><span class="score-th">≥ 1.5</span></div>
    <div class="score-box s8"><strong>8</strong><small>Good</small><span class="score-th">≥ 1</span></div>
    <div class="score-box s9"><strong>9</strong><small>Impressive</small><span class="score-th">≥ 0.50</span></div>
    <div class="score-box s10"><strong>10</strong><small>Exceptional</small><span class="score-th">&lt; < 0.50 (</span></div>
  </div>`;
}

    function extractAvgEventsPer1kFromSheet(sheet){
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false });
  if (!rows.length) return null;

  // Match headers like "Events per 1000 km", "Events/1000 km", spacing variants
  const isTargetHeader = (h) => /events?\s*(?:per|\/)\s*1000\s*km/i.test(String(h || ''));

  const hdr = rows[0];
  const colIdx = hdr.findIndex(isTargetHeader);
  if (colIdx < 0) return null;

  const toNum = (v) => {
    if (v == null) return null;
    const s = String(v).trim().replace(/[^\d,.\-]/g,'').replace(',', '.');
    const n = parseFloat(s);
    return Number.isFinite(n) ? n : null;
  };

  const vals = [];
  for (let r = 1; r < rows.length; r++){
    const n = toNum(rows[r][colIdx]);
    if (n != null) vals.push(n);
  }
  if (!vals.length) return null;

  //const sum = vals.reduce((a,b)=>a+b,0);
  //return sum / vals.length; // exact mean (no rounding here)
  const sum = vals.reduce((a,b)=>a+b,0);
  return sum;                   // SUM
      
}

    // Map rate (events per 1000 km) -> score 1..10
function scoreFromRate(rate){
  if (rate == null || !isFinite(rate)) return null;
  if (rate >= 100) return 1;
  if (rate >= 50)  return 2;
  if (rate >= 20)  return 3;
  if (rate >= 10)  return 4;
  if (rate >= 5)   return 5;
  if (rate >= 2)   return 6;
  if (rate >= 1.5) return 7;
  if (rate >= 0.5) return 8;
  if (rate >= 0)   return 9;
  return 10;
}

const SCORE_LABEL = {
  1:'Worst',2:'Too bad',3:'Bad',4:'Not good',5:'Unacceptable',
  6:'Marginal',7:'Acceptable',8:'Good',9:'Impressive',10:'Exceptional'
};

function renderScoringLegend(selectedScore){
  const rows = [
    {n:1,  cls:'s1',  lbl:'Worst',        thr:'≥ 100'},
    {n:2,  cls:'s2',  lbl:'Too bad',      thr:'≥ 50'},
    {n:3,  cls:'s3',  lbl:'Bad',          thr:'≥ 20'},
    {n:4,  cls:'s4',  lbl:'Not good',     thr:'≥ 10'},
    {n:5,  cls:'s5',  lbl:'Unacceptable', thr:'≥ 5'},
    {n:6,  cls:'s6',  lbl:'Marginal',     thr:'≥ 2'},
    {n:7,  cls:'s7',  lbl:'Acceptable',   thr:'≥ 1.5'},
    {n:8,  cls:'s8',  lbl:'Good',         thr:'≥ 1'},
    {n:9,  cls:'s9',  lbl:'Impressive',   thr:'≥ 0.5'},
    {n:10, cls:'s10', lbl:'Exceptional',  thr:'< 0.5'},
  ];
  const boxes = rows.map(r =>
    `<div class="score-box ${r.cls}${selectedScore===r.n?' sel':''}">
       <strong>${r.n}</strong><small>${r.lbl}</small><span class="score-th">${r.thr}</span>
     </div>`).join('');
  return `<div class="score-legend">${boxes}</div>`;
}

// Build "Score per function" section based on KPI sheet + KPI_buttons.csv
async function buildScorePerFunctionSection(wb){
  const meta = await getKpiButtonsMeta().catch(() => null);
  if (!meta || !meta.groups || !(meta.groups instanceof Map) || meta.groups.size === 0) {
    console.warn('[KPI] No KPI_buttons.csv meta (groups) found');
    return '';
  }

  const kpiSheetName = wb.SheetNames.find(n => /kpi/i.test(n));
  if (!kpiSheetName) {
    console.warn('[KPI] No KPI sheet found in workbook');
    return '';
  }

  const sheet = wb.Sheets[kpiSheetName];
  const rows  = XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false });
  if (!rows.length) return '';

  const header = rows[0].map(v => String(v ?? '').trim());
  const lower  = header.map(h => h.toLowerCase());

  // "Events per 1000 km" column
  const kpiColIdx = lower.findIndex(h =>
    /events?\s*(?:per|\/)\s*1000\s*km/.test(h)
  );
  if (kpiColIdx < 0) {
    console.warn('[KPI] No "Events per 1000 km" column in KPI sheet');
    return '';
  }

  // Optional explicit group/function/feature/system column
  let groupIdx = lower.findIndex(h => h === 'group');
  if (groupIdx < 0) groupIdx = lower.findIndex(h => /\bgroup\b/.test(h));
  if (groupIdx < 0) groupIdx = lower.findIndex(h => /\bfunction\b/.test(h) || /\bfeature\b/.test(h) || /\bsystem\b/.test(h));

  // Issue column – used both for inference and to detect "No function" KPI
  let issueIdx = lower.findIndex(h => h === 'issue');
  if (issueIdx < 0) issueIdx = lower.findIndex(h => /\bissue\b/.test(h) || /kpi.*id/.test(h) || /\bid\b/.test(h));

  const functionNames = Array.from(meta.groups.keys());
  const issueToGroup  = meta.issueToGroup || new Map();

  // Sort by length desc so "LCC+" matches before "LCC"
  const fnSortedByLen = [...functionNames].sort((a, b) => b.length - a.length);

  const toNum = (v) => {
    if (v == null) return null;
    const s = String(v).trim().replace(/[^\d,.\-]/g,'').replace(',', '.');
    const n = parseFloat(s);
    return Number.isFinite(n) ? n : null;
  };

  // Normalise any string (group cell or issue text) to one of our function names
  function normalizeFunctionName(raw){
    if (raw == null) return null;
    const txt = String(raw).trim();
    if (!txt) return null;

    const low = txt.toLowerCase();

    // 1) exact case-insensitive match
    for (const fn of functionNames){
      if (low === fn.toLowerCase()) return fn;
    }

    // 2) substring match (e.g. "ACC – Cut in" → "ACC")
    for (const fn of fnSortedByLen){
      if (low.includes(fn.toLowerCase())) return fn;
    }

    return null;
  }

  // Accumulate data per function
  const data = new Map();
  functionNames.forEach(fn => {
    data.set(fn, {
      hasRow: false,
      hasNumeric: false,
      sum: 0,
      hasNoFunctionKpi: false   // <-- NEW flag
    });
  });

  for (let r = 1; r < rows.length; r++){
    const row = rows[r];
    let fnName = null;

    // 1) Explicit group column (if present)
    if (groupIdx >= 0){
      fnName = normalizeFunctionName(row[groupIdx]);
    }

    // 2) Join via Issue→Group from KPI_buttons.csv
    if (!fnName && issueIdx >= 0 && issueToGroup.size){
      const issueVal = row[issueIdx];
      const key = issueVal == null ? '' : String(issueVal).trim();
      if (issueToGroup.has(key)){
        fnName = issueToGroup.get(key);
      }
    }

    // 3) Infer directly from Issue text
    if (!fnName && issueIdx >= 0){
      fnName = normalizeFunctionName(row[issueIdx]);
    }

    if (!fnName || !data.has(fnName)) continue;

    const entry = data.get(fnName);
    entry.hasRow = true;

    // --- Detect "No function" KPI for this function ---
    const issueText = (issueIdx >= 0 && row[issueIdx] != null)
      ? String(row[issueIdx]).trim().toLowerCase()
      : '';
    const groupText = (groupIdx >= 0 && row[groupIdx] != null)
      ? String(row[groupIdx]).trim().toLowerCase()
      : '';

    if (issueText.startsWith('no function') || groupText.startsWith('no function')){
      entry.hasNoFunctionKpi = true;
    }

    // Sum numeric KPI values
    const rate = toNum(row[kpiColIdx]);
    if (rate != null){
      entry.hasNumeric = true;
      entry.sum += rate;
    }
  }

  // Build table rows with new scoring rules:
  // - If hasNoFunctionKpi → score 0 (No function)
  // - Else if no rows at all → 10 (Exceptional)
  // - Else if rows but no numeric KPI → 10 (Exceptional)
  // - Else → normal scoreFromRate(avg)
  const bodyRows = functionNames
    .sort((a,b) => a.localeCompare(b))
    .map(fn => {
      const entry = data.get(fn) || {
        hasRow:false, hasNumeric:false, sum:0, hasNoFunctionKpi:false
      };
      const expectedKpis = meta.groups.get(fn) || 0;

      let score = null;
      let label = '';
      let rateStr = '–';

      if (entry.hasNoFunctionKpi){
        // Explicit KPI "No function" for this function
        score = 0;
        label = 'No function';
      } else if (!entry.hasRow){
        // Function exists in global KPI list but not used in this session
        score = 10;
        label = 'Exceptional';
      } else if (!entry.hasNumeric){
        // Used but no numeric events → treat as perfect
        score = 10;
        label = 'Exceptional';
      } else {
        const denom = expectedKpis > 0 ? expectedKpis : 1;
        const avg   = entry.sum / denom;
        rateStr     = avg.toFixed(1);
        score       = scoreFromRate(avg);
        label       = SCORE_LABEL[score] || '';
      }

      let scoreHtml;
      if (score === 0){
        scoreHtml = `<span class="kpi-badge s0">0 — No function</span>`;
      } else if (typeof score === 'number'){
        scoreHtml = `<span class="kpi-badge s${score}">${score} — ${escapeHtml(label)}${rateStr !== '–' ? ` (${rateStr} /1000 km)` : ''}</span>`;
      } else {
        scoreHtml = `<span class="kpi-badge s0">N/A</span>`;
      }

      return `
        <tr>
          <td>${escapeHtml(fn)}</td>
          <td>${scoreHtml}</td>
        </tr>`;
    }).join('');

  return `
    <h2>Score per function</h2>
    <table class="report-table">
      <thead>
        <tr><th>Function</th><th>Score</th></tr>
      </thead>
      <tbody>${bodyRows}</tbody>
    </table>`;
}

// Parse KPI_buttons.csv once → total KPIs + per-function counts + Issue→Group map
