function buildSparklineSvg(values, opts = {}){
  const width  = opts.width  || 140;
  const height = opts.height || 32;
  const padX = 4;
  const padY = 4;

  const clean = Array.isArray(values) ? values.filter(v => Number.isFinite(v)) : [];
  if (!clean.length) return '<span style="color:#999;">–</span>';

  const min = Math.min(...clean);
  const max = Math.max(...clean);
  const range = (max - min) || 1;

  const xAt = (i, n) => {
    if (n <= 1) return width / 2;
    return padX + (i * (width - 2 * padX)) / (n - 1);
  };

  const yAt = (v) => {
    return height - padY - ((v - min) / range) * (height - 2 * padY);
  };

  const pts = clean.map((v, i) => [xAt(i, clean.length), yAt(v)]);
  const lineD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p[0]} ${p[1]}`).join(' ');
  const areaD = `${lineD} L ${pts[pts.length - 1][0]} ${height - padY} L ${pts[0][0]} ${height - padY} Z`;

  const circles = pts.map(p =>
    `<circle class="point" cx="${p[0]}" cy="${p[1]}" r="1.8"></circle>`
  ).join('');

  const firstVal = clean[0];
  const lastVal  = clean[clean.length - 1];
  const delta    = lastVal - firstVal;
  const deltaTxt = `${delta >= 0 ? '+' : ''}${delta.toFixed(2)}`;

  return `
    <svg class="kpi-sparkline" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-label="KPI trend">
      <line class="axis" x1="${padX}" y1="${height - padY}" x2="${width - padX}" y2="${height - padY}"></line>
      <path class="area" d="${areaD}"></path>
      <path class="line" d="${lineD}"></path>
      ${circles}
    </svg>
    <div class="kpi-trend-label">${firstVal.toFixed(2)} → ${lastVal.toFixed(2)} (${deltaTxt})</div>
  `;
}
    
function buildTestGroupsSection(files){
  if (!files || !files.length) return Promise.resolve();

  // Make sure we have summaries (uses cache after first run)
const promises = files.map(f =>
  ensureSummary(f).then(summary => ({ filename: f, summary }))
);

  return Promise.all(promises).then(all => {
    // Group by additionalComment
    const byComment = new Map();

all.forEach(({ filename, summary }) => {
  const raw = summary && (summary.testGroupKey || summary.additionalComment);

  if (!raw) return;
  const key = raw.trim();
  if (!key) return;

  // 🔹 remember which group this file belongs to
  fileToTestGroup.set(filename, key);

  if (!byComment.has(key)) byComment.set(key, []);
  byComment.get(key).push({ filename, summary });
});

    // Only keep groups with ≥ 2 sessions
    const groups = Array.from(byComment.entries())
      .map(([comment, sessions]) => ({ comment, sessions }))
      .filter(g => g.sessions.length > 1);

    // Create wrapper if needed (inserted right after .routes-wrap)
    let wrap = document.getElementById('test-groups-wrap');
    if (!wrap) {
      const routesWrap = document.querySelector('.routes-wrap');
      if (!routesWrap) return;

      wrap = document.createElement('div');
      wrap.id = 'test-groups-wrap';
      wrap.style.margin = '24px 0';
      wrap.innerHTML = `
<h2>Test groups</h2>
<p class="hint">To assign a session to a test group, add an additional comment (e.g. "Expedition: EU 25w50") to that session.</p>
<div id="test-groups-body"></div>
      `;
      routesWrap.insertAdjacentElement('afterend', wrap);
    }

    const body = document.getElementById('test-groups-body');
    if (!body) return;

    if (!groups.length) {
      body.innerHTML = `
        <div style="color:#666;">
          No test groups yet. Add the same “Additional comment” to more than one session to create a group.
        </div>`;
      return;
    }

    // Sort groups by newest session in the group (using blobMeta for strict time)
    groups.sort((g1, g2) => {
      const latest1 = Math.max(...g1.sessions.map(s => blobMeta.get(s.filename) || 0));
      const latest2 = Math.max(...g2.sessions.map(s => blobMeta.get(s.filename) || 0));
      return latest2 - latest1;
    });

    const rowsHtml = groups.map(g => {
      const nSessions = g.sessions.length;
      const totalKm   = g.sessions.reduce((acc, s) => acc + (s.summary.mileageKm || 0), 0);
      const totalIssues = g.sessions.reduce((acc, s) => acc + (s.summary.issueCount || 0), 0);
      const eventsPer1k = totalKm > 0 ? (totalIssues / totalKm) * 1000 : null;

      return `
        <tr>
          <td>
            <a href="#" class="route-link test-group-link">
              <span class="u">${escapeHtml(g.comment)}</span>
            </a>
          </td>
          <td>${nSessions}</td>
          <td>${totalKm ? totalKm.toFixed(0) : '–'}</td>
          <td>${totalIssues}</td>
          <td>${eventsPer1k != null ? eventsPer1k.toFixed(1) : '–'}</td>
        </tr>`;
    }).join('');

    body.innerHTML = `
      <table class="report-table">
        <thead>
          <tr>
            <th>Test group</th>
            <th>Sessions</th>
            <th>Mileage (km)</th>
            <th>Issues</th>
            <th>Events / 1000 km</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    `;

    // Attach click handlers to open group view
    const links = body.querySelectorAll('.test-group-link');
    links.forEach(link => {
      link.addEventListener('click', (e) => {
        e.preventDefault();
        const label = link.textContent.trim();
        const group = groups.find(g => g.comment === label);
        if (group) openTestGroupView(group);
      });
    });
  });
}

// Open a test group when we only know its label (Additional comment text)
function openTestGroupViewByLabel(label) {
  setActiveSessionInSidebar(null);
  const commentKey = (label || '').trim();
  if (!commentKey) return;

  // Use allFiles if we have it; otherwise fall back to whatever is in the cache
  const files = (allFiles && allFiles.length)
    ? allFiles
    : Array.from(summaryCache.keys());
  
const promises = files.map(f =>
  ensureSummary(f)
    .then(summary => ({ filename: f, summary }))
    .catch(() => null)
);

  Promise.all(promises).then(rows => {
    const sessions = rows.filter(r =>
      r &&
      r.summary &&
      r.summary.additionalComment &&
      r.summary.additionalComment.trim() === commentKey
    );

    if (!sessions.length) {
      alert('No sessions found for this test group (it may have been renamed or removed).');
      return;
    }

    const group = { comment: commentKey, sessions };
    openTestGroupView(group);  // use the existing renderer
  });
}

function getSessionDisplayName(filename){
  const m = filename.match(/(\d{4}-\d{2}-\d{2})/);
  const dayStr = m ? m[1] : '';
  return dayStr
    ? filename.replace(`${dayStr}_`, '').replace('.xlsx','')
    : filename.replace('.xlsx','');
}

function getColorForIndex(i){
  const palette = [
    '#e41a1c', '#377eb8', '#4daf4a', '#984ea3', '#ff7f00',
    '#a65628', '#f781bf', '#999999', '#1b9e77', '#d95f02',
    '#7570b3', '#66a61e'
  ];
  return palette[i % palette.length];
}

function extractKpiRowsFromWorkbook(wb){
  const kpiSheetName = wb.SheetNames.find(n => /kpi/i.test(n));
  if (!kpiSheetName) return [];

  const rows = XLSX.utils.sheet_to_json(wb.Sheets[kpiSheetName], { header: 1, blankrows: false });
  if (!rows.length) return [];

  const headers = rows[0].map(v => String(v ?? '').trim());
  const lower   = headers.map(h => h.toLowerCase());

  let issueIdx = lower.findIndex(h => h === 'issue');
  if (issueIdx < 0) issueIdx = lower.findIndex(h => /\bissue\b/.test(h) || /kpi.*id/.test(h) || /\bid\b/.test(h));

  const eventsIdx = lower.findIndex(h => /events?\s*(?:per|\/)\s*1000\s*km/.test(h));
  if (issueIdx < 0 || eventsIdx < 0) return [];

  const toNum = (v) => {
    if (v == null) return null;
    const s = String(v).trim().replace(/[^\d,.\-]/g, '').replace(',', '.');
    const n = parseFloat(s);
    return Number.isFinite(n) ? n : null;
  };

  const out = [];
  for (let r = 1; r < rows.length; r++){
    const issue = String(rows[r][issueIdx] ?? '').trim();
    const rate  = toNum(rows[r][eventsIdx]);
    if (!issue || rate == null) continue;
    out.push({ issue, rate });
  }
  return out;
}

async function buildCombinedGroupKpiTableHtml(group, progressCb){
  const sessionsChronological = [...group.sessions].sort((a, b) => {
    const mA = a.filename.match(/(\d{4}-\d{2}-\d{2})/);
    const mB = b.filename.match(/(\d{4}-\d{2}-\d{2})/);
    const dA = mA ? mA[1] : '';
    const dB = mB ? mB[1] : '';
    const cmpDate = dA.localeCompare(dB); // oldest first
    if (cmpDate) return cmpDate;
    const lmA = blobMeta.get(a.filename) || 0;
    const lmB = blobMeta.get(b.filename) || 0;
    return lmA - lmB;
  });

  const totalMileageKm = sessionsChronological.reduce((acc, s) => acc + (s.summary.mileageKm || 0), 0);
  if (!(totalMileageKm > 0)) {
    return `
      <h2>Combined KPI table</h2>
      <div style="color:#666;margin-bottom:24px;">No mileage available, so combined KPI weighting cannot be calculated.</div>
    `;
  }

  // final combined weighted KPI values
  const combined = new Map(); // issue -> final weighted value

  // cumulative weighted KPI values over time
  const cumulativeTrend = new Map(); // issue -> [v1, v2, v3, ...]

  let done = 0;
  const total = sessionsChronological.length;

  // running totals as sessions are added over time
  const running = new Map();

  for (const s of sessionsChronological){
    const mileageKm = s.summary.mileageKm || 0;

    if (mileageKm > 0){
      try{
        const { wb } = await loadWorkbook(s.filename);
        const rows = extractKpiRowsFromWorkbook(wb);

        const sessionContribution = new Map();

        rows.forEach(({ issue, rate }) => {
          const weightedContribution = rate * (mileageKm / totalMileageKm);
          sessionContribution.set(issue, (sessionContribution.get(issue) || 0) + weightedContribution);
        });

        // add this session's contribution into running totals
        sessionContribution.forEach((value, issue) => {
          running.set(issue, (running.get(issue) || 0) + value);
        });
      }catch(e){
        console.warn('Failed KPI aggregation for', s.filename, e);
      }
    }

    // after each session, snapshot all currently known KPI totals
    const allKnownIssues = new Set([
      ...running.keys(),
      ...cumulativeTrend.keys()
    ]);

    allKnownIssues.forEach(issue => {
      if (!cumulativeTrend.has(issue)) cumulativeTrend.set(issue, []);
      cumulativeTrend.get(issue).push(running.get(issue) || 0);
    });

    done++;
    if (typeof progressCb === 'function') {
      progressCb(done, total, s.filename);
    }
  }

  // final values = last running values
  running.forEach((value, issue) => combined.set(issue, value));

  if (!combined.size) {
    return `
      <h2>Combined KPI table</h2>
      <div style="color:#666;margin-bottom:24px;">No KPI rows found in this test group.</div>
    `;
  }

  const sortedRows = Array.from(combined.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

  const overallSum = sortedRows.reduce((acc, [, v]) => acc + v, 0);
  const totalKpis = await getTotalKpis().catch(() => null);
  const overallAvg = (typeof totalKpis === 'number' && totalKpis > 0)
    ? (overallSum / totalKpis)
    : null;
  const overallScore = overallAvg != null ? scoreFromRate(overallAvg) : null;

  const rowsHtml = sortedRows.map(([issue, weightedRate]) => {
    const score = scoreFromRate(weightedRate);
    const scoreHtml = (score != null)
      ? `<span class="kpi-badge s${score}">${score}</span>`
      : '–';

    const trendValues = cumulativeTrend.get(issue) || [weightedRate];
    const trendHtml = buildSparklineSvg(trendValues);

    return `
      <tr>
        <td>${escapeHtml(issue)}</td>
        <td>${weightedRate.toFixed(2)}</td>
        <td class="kpi-trend-cell">${trendHtml}</td>
        <td>${scoreHtml}</td>
      </tr>
    `;
  }).join('');

  return `
<h2>Combined KPI table</h2>
<p>Weighted events = Σ(Session KPI × Session mileage / Total group mileage)</p>
<p>Trend:</p>
<ul>
  <li>Flat early, jump late → KPI worsened in later sessions</li>
  <li>Steep early, then flat → KPI problems were mostly in earlier sessions</li>
  <li>Steady rise → consistent contribution across the group</li>
</ul>
    ${
      overallAvg != null
        ? `<div class="kpi-avg">
             Group average <em>events per 1000 km</em>: <span class="v">${overallAvg.toFixed(1)}</span>
           </div>
           ${renderScoringLegend(overallScore)}
           <div class="score-legend-caption">
             Group score: <strong>${overallScore}</strong> — ${escapeHtml(SCORE_LABEL[overallScore] || '')}
           </div>`
        : `<div style="color:#666;margin:4px 0 12px;">Total KPI count unavailable, so only per-KPI weighted values are shown.</div>`
    }
    <table class="report-table">
      <thead>
        <tr>
          <th>KPI</th>
          <th>Weighted events / 1000 km</th>
          <th>Trend</th>
          <th>Score</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>
  `;
}

async function renderTestGroupMap(group, mapId, progressCb){
  const mapEl = document.getElementById(mapId);
  if (!mapEl) return;

  mapEl.innerHTML = '';

  const valid = [];
  let done = 0;
  const total = group.sessions.length;

  for (let idx = 0; idx < group.sessions.length; idx++){
    const s = group.sessions[idx];

    try{
      const { wb } = await loadWorkbook(s.filename);
      const samplingName = wb.SheetNames.find(n => n.toLowerCase() === 'sampling');

      if (samplingName) {
        const { path } = computeMileageAndPathFromSampling(wb.Sheets[samplingName]);
        if (path && path.length) {
          valid.push({
            filename: s.filename,
            label: getSessionDisplayName(s.filename),
            color: getColorForIndex(idx),
            path
          });
        }
      }
    }catch(e){
      console.warn('Failed to load sampling path for', s.filename, e);
    }

    done++;
    if (typeof progressCb === 'function') {
      progressCb(done, total, s.filename);
    }
  }

  if (!valid.length){
    mapEl.outerHTML = `<div class="test-group-map" style="display:flex;align-items:center;justify-content:center;color:#666;">No sampling positions available for this test group.</div>`;
    return;
  }

  const map = L.map(mapId, { attributionControl:true, zoomControl:true });
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; OpenStreetMap contributors'
  }).addTo(map);

  const bounds = [];

  valid.forEach((session) => {
    const line = L.polyline(session.path, {
      color: session.color,
      weight: 4,
      opacity: 0.85
    }).addTo(map);

    bounds.push(...session.path);

    const start = session.path[0];
    const end   = session.path[session.path.length - 1];

    L.circleMarker(start, {
      radius: 6,
      color: session.color,
      weight: 2,
      fillColor: session.color,
      fillOpacity: 1
    })
    .addTo(map)
    .bindTooltip(session.label, {
      permanent: true,
      direction: 'top',
      offset: [0, -6]
    });

    L.circleMarker(end, {
      radius: 4,
      color: session.color,
      weight: 1,
      fillColor: session.color,
      fillOpacity: 0.8
    }).addTo(map);

    line.bindPopup(`
      <div>
        <strong>${escapeHtml(session.label)}</strong><br>
        ${escapeHtml(session.filename)}
      </div>
    `);
  });

  if (bounds.length) {
    map.fitBounds(bounds, { padding:[20,20] });
  } else {
    map.setView([54, 15], 4);
  }

  requestAnimationFrame(() => map.invalidateSize());
  setTimeout(() => map.invalidateSize(), 150);
}

// Show a dedicated view for one test group
async function openTestGroupView(group){
  const content = document.getElementById('content');
  if (!content) return;

  const nSessions   = group.sessions.length;
  const totalKm     = group.sessions.reduce((acc, s) => acc + (s.summary.mileageKm || 0), 0);
  const totalIssues = group.sessions.reduce((acc, s) => acc + (s.summary.issueCount || 0), 0);
  const eventsPer1k = totalKm > 0 ? (totalIssues / totalKm) * 1000 : null;

  const sessionsSorted = [...group.sessions].sort((a, b) => {
    const mA = a.filename.match(/(\d{4}-\d{2}-\d{2})/);
    const mB = b.filename.match(/(\d{4}-\d{2}-\d{2})/);
    const dA = mA ? mA[1] : '';
    const dB = mB ? mB[1] : '';
    const cmpDate = dB.localeCompare(dA);
    if (cmpDate) return cmpDate;
    const lmA = blobMeta.get(a.filename) || 0;
    const lmB = blobMeta.get(b.filename) || 0;
    return lmB - lmA;
  });

  const rowsHtml = sessionsSorted.map((s, idx) => {
    const filename = s.filename;
    const summary  = s.summary;
    const m = filename.match(/(\d{4}-\d{2}-\d{2})/);
    const dayStr = m ? m[1] : '';
    const niceName = dayStr
      ? filename.replace(`${dayStr}_`, '').replace('.xlsx','')
      : filename.replace('.xlsx','');

    const km         = summary.mileageKm != null ? summary.mileageKm : '–';
    const issues     = summary.issueCount != null ? summary.issueCount : 0;
    const kpi        = summary.kpiScore != null ? summary.kpiScore : '–';
    const testObj    = summary.testObject || '–';
    const adcuSw     = summary.adcuSoftware || '–';
    const parts      = summary.participants || '–';

    const safeId = cssSafeId(filename);
    const color = getColorForIndex(idx);

    return `
      <tr>
        <td>${escapeHtml(dayStr)}</td>
        <td>
          <span class="session-chip" style="border-color:${color};">${escapeHtml(niceName)}</span>
        </td>
        <td>${escapeHtml(testObj)}</td>
        <td>${escapeHtml(adcuSw)}</td>
        <td>${escapeHtml(parts)}</td>
        <td>
          <button type="button"
                  class="download-button"
                  data-session="${escapeHtml(filename)}"
                  id="gen_${safeId}">
            Open report
          </button>
        </td>
        <td>${km}</td>
        <td>${issues}</td>
        <td>${kpi}</td>
        <td>
          <button type="button"
                  class="download-button"
                  data-session="${escapeHtml(filename)}"
                  id="open_${safeId}">
            Open
          </button>
        </td>
      </tr>`;
  }).join('');

  const mapId = `test-group-map-${cssSafeId(group.comment)}`;

  content.innerHTML = `
    <button type="button" class="download-button" id="back-to-overview-btn">
      ← Back to overview
    </button>

    <h1 style="margin-top:16px;">Test group: ${escapeHtml(group.comment)}</h1>

    <div style="margin:12px 0 16px;font-size:14px;">
      <strong>Sessions:</strong> ${nSessions}&nbsp;&nbsp;
      <strong>Mileage:</strong> ${totalKm ? totalKm.toFixed(0) : '–'} km&nbsp;&nbsp;
      <strong>Issues:</strong> ${totalIssues}&nbsp;&nbsp;
      <strong>Events / 1000 km:</strong> ${eventsPer1k != null ? eventsPer1k.toFixed(1) : '–'}
    </div>

    <div id="test-group-loading" class="test-group-loading">
      <div id="test-group-loading-text" class="loading-text">Preparing test group view…</div>
      <div class="loading-bar-wrap">
        <div id="test-group-loading-bar"
             class="loading-bar"
             role="progressbar"
             aria-valuemin="0"
             aria-valuemax="100"
             aria-valuenow="0"></div>
      </div>
    </div>

<div style="margin:0 0 16px;">
  <button type="button" class="download-button" id="open-group-report-btn">
    Open group report
  </button>
</div>

<h2>Session map</h2>
<div id="${mapId}" class="test-group-map"></div>

    <div id="combined-kpi-host">
      <h2>Combined KPI table</h2>
      <div style="color:#666;">Loading…</div>
    </div>

    <h2>Sessions in this group</h2>
    <table class="report-table">
      <thead>
        <tr>
          <th>Date</th>
          <th>Session</th>
          <th>Test object</th>
          <th>ADCU Software</th>
          <th>Participants</th>
          <th>Generated report</th>
          <th>Mileage (km)</th>
          <th>Issues</th>
          <th>KPI score</th>
          <th>Session</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>
  `;

  document.getElementById('back-to-overview-btn')
    ?.addEventListener('click', () => renderOverview());

  document.getElementById('open-group-report-btn')
  ?.addEventListener('click', () => openGroupSummaryPopup(group.comment));

  content.querySelectorAll('button.download-button[id^="open_"][data-session]')
    .forEach(btn => {
      btn.addEventListener('click', () => {
        const f = btn.getAttribute('data-session');
        if (f) loadFile(f);
      });
    });

  content.querySelectorAll('button.download-button[id^="gen_"][data-session]')
    .forEach(btn => {
      btn.addEventListener('click', () => {
        const f = btn.getAttribute('data-session');
        if (f) openAiSummaryPopup(f);
      });
    });

  const totalSteps = sessionsSorted.length * 2; // KPI pass + map pass
  let completedSteps = 0;

  const bumpProgress = (phaseText, filename) => {
    completedSteps++;
    const pct = totalSteps > 0 ? (completedSteps / totalSteps) * 100 : 100;
    const label = filename ? getSessionDisplayName(filename) : '';
    setTestGroupLoading(
      `${phaseText} ${completedSteps} of ${totalSteps}${label ? ` — ${label}` : ''}…`,
      pct
    );
  };

  setTestGroupLoading(`Preparing test group view 0 of ${totalSteps}…`, 0);

  const combinedKpiHtml = await buildCombinedGroupKpiTableHtml(
    { ...group, sessions: sessionsSorted },
    (_done, _total, filename) => bumpProgress('Reading KPIs', filename)
  );
  document.getElementById('combined-kpi-host').innerHTML = combinedKpiHtml;

  await renderTestGroupMap(
    { ...group, sessions: sessionsSorted },
    mapId,
    (_done, _total, filename) => bumpProgress('Reading map positions', filename)
  );

  setTestGroupLoading('Finished loading test group.', 100);
  setTimeout(hideTestGroupLoading, 500);
}
    
