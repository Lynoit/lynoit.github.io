function loadFile(filename) {
  setSessionInUrlHash(filename);
  setActiveSessionInSidebar(filename); 
  currentReportFileName = filename;
  const content = document.getElementById('content');
  content.innerHTML = '';
  const sharedDriveStatus = document.createElement('p');
  sharedDriveStatus.setAttribute('role', 'status');
  sharedDriveStatus.hidden = true;
  content.appendChild(sharedDriveStatus);
  void showSharedDrive(filename, sharedDriveStatus);

  // 🔹 If this file is in a group, show the button
  const groupKey = fileToTestGroup.get(filename);
  if (groupKey) {
    const backToGroupBtn = document.createElement('button');
    backToGroupBtn.type = 'button';
    backToGroupBtn.className = 'download-button nav-button';
    backToGroupBtn.innerHTML = '← View test group';
    backToGroupBtn.style.marginRight = '12px';
    backToGroupBtn.addEventListener('click', () => openTestGroupViewByLabel(groupKey));
    content.appendChild(backToGroupBtn);
  }
  
  issueCoords = [];
  samplingCoords = [];
  mapRef = null;

  // Fallbacks if globals aren't defined
  const _scoreFromRate = (typeof scoreFromRate === 'function') ? scoreFromRate : function(rate){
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
  };
  const _SCORE_LABEL = (typeof SCORE_LABEL === 'object' && SCORE_LABEL) ? SCORE_LABEL : {
    1:'Worst',2:'Too bad',3:'Bad',4:'Not good',5:'Unacceptable',
    6:'Marginal',7:'Acceptable',8:'Good',9:'Impressive',10:'Exceptional'
  };
  const _renderScoringLegend = (typeof renderScoringLegend === 'function')
    ? renderScoringLegend
    : function(selectedScore){
        const rows = [
          {n:1,  cls:'s1',  lbl:'Worst',        thr:'≥ 100'},
          {n:2,  cls:'s2',  lbl:'Too bad',      thr:'≥ 60'},
          {n:3,  cls:'s3',  lbl:'Bad',          thr:'≥ 40'},
          {n:4,  cls:'s4',  lbl:'Not good',     thr:'≥ 30'},
          {n:5,  cls:'s5',  lbl:'Unacceptable', thr:'≥ 20'},
          {n:6,  cls:'s6',  lbl:'Marginal',     thr:'≥ 15'},
          {n:7,  cls:'s7',  lbl:'Acceptable',   thr:'≥ 10'},
          {n:8,  cls:'s8',  lbl:'Good',         thr:'≥ 5'},
          {n:9,  cls:'s9',  lbl:'Impressive',   thr:'≥ 1'},
          {n:10, cls:'s10', lbl:'Exceptional',  thr:'< 1 (incl. 0)'},
        ];
        return '<div class="score-legend">' + rows.map(function(r){
          return '<div class="score-box ' + r.cls + (selectedScore===r.n?' sel':'') + '">' +
                   '<strong>' + r.n + '</strong><small>' + r.lbl + '</small><span class="score-th">' + r.thr + '</span>' +
                 '</div>';
        }).join('') + '</div>';
      };

  // Local helper: SUM of "Events per 1000 km" column from a KPI sheet
  function extractSumEventsPer1kFromSheet(sheet){
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false });
    if (!rows.length) return null;
    const isTargetHeader = h => /events?\s*(?:per|\/)\s*1000\s*km/i.test(String(h || ''));
    const hdr = rows[0];
    const colIdx = hdr.findIndex(isTargetHeader);
    if (colIdx < 0) return null;

    const toNum = v => {
      if (v == null) return null;
      const s = String(v).trim().replace(/[^\d,.\-]/g,'').replace(',', '.');
      const n = parseFloat(s);
      return Number.isFinite(n) ? n : null;
    };

    let sum = 0, have = false;
    for (let r = 1; r < rows.length; r++){
      const n = toNum(rows[r][colIdx]);
      if (n != null){ sum += n; have = true; }
    }
    return have ? sum : null;
  }

  const issueTableInfo = {
    sheetName: null,
    headerNames: { col1: '', col2: '', col3: '' },
    issueInfo: {}
  };

// Base name without extension, e.g. "Annotator_report_2025-12-17_091939"
const baseNoExt = filename.replace(/\.xlsx$/i, '');

// Files that belong to this session
const filesToDelete = [
  filename,                 // the .xlsx
  `${baseNoExt}.json`,      // parsed summary JSON
  `${baseNoExt}.zip`,       // issue images
  `${baseNoExt}_2.zip`,     // speed/accel plots
  `${baseNoExt}.txt`,       // AI summary text file
  `${baseNoExt}_drive.json`,
  `${baseNoExt}_video.webm`,
  `${baseNoExt}_video.mp4`,
  `${baseNoExt}_route_infographic.png`
];

  // 🔴 Delete session button (before download links)
  const deleteBtn = document.createElement('button');
  deleteBtn.type = 'button';
  deleteBtn.textContent = 'Delete session';
  deleteBtn.className = 'download-button danger-button';
  deleteBtn.addEventListener('click', () => {
    showDeleteAuthDialog(filename, filesToDelete);
  });
  content.appendChild(deleteBtn);
  
  // Download XLSX
  const xlsxLink = document.createElement('a');
  xlsxLink.href = `${BASE_URL}/${filename}?${SAS_TOKEN}`;
  xlsxLink.textContent = 'Download XLSX';
  xlsxLink.className = 'download-button';
  xlsxLink.setAttribute('download', filename);
  content.appendChild(xlsxLink);

  const videoName = [`${baseNoExt}_video.webm`, `${baseNoExt}_video.mp4`].find(name => blobMeta.has(name));
  if (videoName) {
    const videoLink = document.createElement('a');
    videoLink.href = `${BASE_URL}/${encodeURIComponent(videoName)}?${SAS_TOKEN}`;
    videoLink.textContent = 'Open session video';
    videoLink.className = 'download-button';
    videoLink.target = '_blank';
    videoLink.rel = 'noopener noreferrer';
    content.appendChild(videoLink);
  }

// Download all non-XLSX files for this session as one ZIP
const allFilesZipBtn = document.createElement('button');
allFilesZipBtn.type = 'button';
allFilesZipBtn.textContent = 'Download all session files';
allFilesZipBtn.className = 'download-button';
allFilesZipBtn.addEventListener('click', () => {
  downloadSessionZip(filename, allFilesZipBtn);
});
content.appendChild(allFilesZipBtn);

  const copyLinkBtn = document.createElement('button');
  copyLinkBtn.type = 'button';
  copyLinkBtn.textContent = 'Copy link to this session';
  copyLinkBtn.className = 'download-button';
  copyLinkBtn.addEventListener('click', copyCurrentLinkToClipboard);
  content.appendChild(copyLinkBtn);

  // === Use cached workbook ===
  loadWorkbook(filename)
    .then(async ({ wb /*, buf*/ }) => {
      const samplingName = wb.SheetNames.find(n => n.toLowerCase() === 'sampling');
      if (samplingName) parseSamplingSheet(wb.Sheets[samplingName]);

      let nonSamplingCount = 0;
      let mapInserted = false;

      // Pre-fetch total KPIs once
      const totalKpisPromise = getTotalKpis();

      // Build once; we'll insert these right before the Statistics sheet
      const tpSectionHtml = buildTruePositiveDistancesTableHTML(wb);
      const scorePerFunctionHtml = await buildScorePerFunctionSection(wb);
      let extraSectionsInserted = false;

      wb.SheetNames.forEach(sheet => {
        if (sheet.toLowerCase() === 'sampling') return;

        // Insert [True positive distances] + [Score per function] BEFORE "Statistics" sheet
        if (!extraSectionsInserted && /statistics/i.test(sheet)) {
          let blockHtml = '';
          if (tpSectionHtml) blockHtml += tpSectionHtml;
          if (scorePerFunctionHtml) blockHtml += scorePerFunctionHtml;
          if (blockHtml){
            content.insertAdjacentHTML('beforeend', blockHtml);
            extraSectionsInserted = true;
          }
        }

        const html = XLSX.utils.sheet_to_html(wb.Sheets[sheet], { id: sheet });
        content.insertAdjacentHTML('beforeend', `<h2>${sheet}</h2>${html}`);

        // Style all tables EXCEPT "Test details"
        if (!/^\s*test\s*details\s*$/i.test(sheet)) {
          const tbl = document.getElementById(sheet);
          if (tbl) unifyReportTableStyle(tbl);
        }
        
        // For "Test details" sheet: add AI summary row + Additional comments editor
        if (/^\s*test\s*details\s*$/i.test(sheet)) {
          const tbl = document.getElementById(sheet);
          if (tbl) {
            addAiSummaryRow(tbl);  // <--- AI summary row
          }
          injectPostHocCommentUI(filename, wb, sheet, content);
        }

        // For "Road types" sheet: build aggregated Road categories table below it
        if (/^\s*road\s*types?\s*$/i.test(sheet)) {
          const tbl = document.getElementById(sheet);
          if (tbl) {
            buildRoadCategoryTableFromRoadTypesTable(tbl);
          }
        }
        
        // First sheet with lat/lon → collect issues + headers
        if (!issueTableInfo.sheetName) {
          const tbl = document.getElementById(sheet);
          const rows = Array.from(tbl.querySelectorAll('tr'));
          if (rows.length > 1) {
            const hdrs = Array.from(rows[0].querySelectorAll('th,td')).map(c => c.textContent.trim().toLowerCase());
            const latIdx = hdrs.findIndex(h => h.includes('lat'));
            const lonIdx = hdrs.findIndex(h => h.includes('lon'));
            if (latIdx >= 0 && lonIdx >= 0) {
              issueTableInfo.sheetName = sheet;
              const rawHdrs = Array.from(rows[0].querySelectorAll('th,td'));
              issueTableInfo.headerNames.col1 = (rawHdrs[0]?.textContent || '').trim();
              issueTableInfo.headerNames.col2 = (rawHdrs[1]?.textContent || '').trim();
              issueTableInfo.headerNames.col3 = (rawHdrs[12]?.textContent || '').trim();

              rows.slice(1).forEach(row => {
                const cells = Array.from(row.querySelectorAll('td'));
                const issueNo = (cells[0]?.textContent || '').trim();
                const col1 = issueNo;
                const col2 = (cells[1]?.textContent || '').trim();
                const col3 = (cells[12]?.textContent || '').trim();
                const lat = parseFloat((cells[latIdx]?.textContent || '').trim());
                const lon = parseFloat((cells[lonIdx]?.textContent || '').trim());
                if (!isNaN(lat) && !isNaN(lon)) {
                  issueCoords.push({ issueNo, lat, lon });
                }
                if (issueNo) {
                  issueTableInfo.issueInfo[issueNo] = { issueNo, col1, col2, col3, lat, lon };
                }
              });
            }
          }
        }

        // KPI sheet → compute average from SUM / total KPIs (1 decimal) + legend
        if (/kpi/i.test(sheet)) {
          const kpiTable = document.getElementById(sheet);
          if (kpiTable) {
            kpiTable.style.marginBottom = '6px'; // tighter gap

            totalKpisPromise.then(totalKpis => {
              const inserts = [];
              const sum = extractSumEventsPer1kFromSheet(wb.Sheets[sheet]);
              if (sum != null && typeof totalKpis === 'number' && totalKpis > 0) {
                const avg = sum / totalKpis;
                const avg1 = Math.round(avg * 10) / 10; // numeric 1-dec
                inserts.push(
                  `<div class="kpi-avg">Average <em>events per 1000 km</em>: <span class="v">${avg1.toFixed(1)}</span></div>`
                );
                const score = _scoreFromRate(avg1);
                inserts.push(_renderScoringLegend(score));
const avgExact = sum / totalKpis;

inserts.push(`
  <div class="score-legend-caption">
    Score: <strong>${score}</strong> — ${_SCORE_LABEL[score]}
    (sum ÷ total KPIs = ${(+sum).toLocaleString(undefined,{maximumFractionDigits:1})} ÷ ${totalKpis})
  </div>

  <details class="kpi-score-hint">
    <summary>How on earth is this score calculated, and how should it be interpreted?</summary>

    <div class="kpi-score-hint-body">
      <h4>Purpose of this score</h4>

      <p>
        This KPI score is intended as a <strong>relative software comparison metric</strong>.
        It is used to compare different software versions against the same KPI framework.
        It is not intended to be a complete safety judgement, legal approval metric, or final
        release decision by itself.
      </p>

      <p>
        The score answers this question:
      </p>

      <blockquote>
        On average, how many KPI events per 1000 km does this software produce per configured KPI?
      </blockquote>

      <p>
        A lower average event rate means better software performance. A higher average event rate
        means worse software performance.
      </p>

      <h4>Assumptions behind the calculation</h4>

      <p>
        The calculation is based on three important assumptions:
      </p>

      <ul>
        <li>
          <strong>All KPIs are relevant</strong> for the software comparison.
        </li>
        <li>
          <strong>All KPIs have equal weight</strong>, meaning each KPI contributes equally to the final score.
        </li>
        <li>
          <strong>The KPI catalogue is the reference frame</strong>, meaning the score is normalized by the total
          number of configured KPIs.
        </li>
      </ul>

      <p>
        Under these assumptions, the method is appropriate because it measures the average KPI burden
        across the complete KPI catalogue.
      </p>

      <h4>How the score is calculated</h4>

      <p>
        The KPI sheet contains a column named <strong>Events per 1000 km</strong> or
        <strong>Events/1000 km</strong>. Each numeric value in this column represents the rate of one KPI event type,
        normalized to 1000 km of driving.
      </p>

      <ol>
        <li>
          The viewer finds the KPI sheet in the workbook.
        </li>
        <li>
          It finds the <strong>Events per 1000 km</strong> column.
        </li>
        <li>
          It sums all numeric KPI event-rate values in that column.
        </li>
        <li>
          It reads the total number of configured KPIs from <strong>KPI_buttons.csv</strong>.
        </li>
        <li>
          It divides the summed event rate by the total number of configured KPIs.
        </li>
        <li>
          The result is rounded to one decimal.
        </li>
        <li>
          The rounded value is converted to a 1–10 score using the threshold legend.
        </li>
      </ol>

      <p>
        For this session, the KPI sum is
        <strong>${(+sum).toLocaleString(undefined,{maximumFractionDigits:1})}</strong>.
        The total number of configured KPIs is
        <strong>${totalKpis}</strong>.
      </p>

      <p class="kpi-score-formula">
        Average events per 1000 km per KPI =
        <strong>${(+sum).toLocaleString(undefined,{maximumFractionDigits:1})}</strong>
        ÷
        <strong>${totalKpis}</strong>
        =
        <strong>${avgExact.toFixed(2)}</strong>
      </p>

      <p>
        This value is rounded to
        <strong>${avg1.toFixed(1)}</strong>
        events per 1000 km per KPI. The rounded value is then converted into the visible score:
        <strong>${score} — ${_SCORE_LABEL[score]}</strong>.
      </p>

      <h4>Why dividing by total KPIs is correct here</h4>

      <p>
        Since all KPIs are considered relevant and equally weighted, dividing by the total number of
        configured KPIs is a valid normalization method.
      </p>

      <p>
        This prevents the score from being based only on the absolute number of KPI events. Instead,
        it describes the average event burden per KPI in the full KPI catalogue.
      </p>

      <p>
        This is especially useful when comparing software versions because it gives one compact,
        normalized value that can be tracked over time.
      </p>

      <h4>Why normalization is important when the KPI catalogue grows</h4>

      <p>
        The number of KPIs is continuously increasing. If the viewer only used the raw sum of KPI
        events, newer software versions could look worse simply because more KPI types are being
        monitored.
      </p>

      <p>
        By dividing by the total KPI count, the score is normalized against the size of the KPI
        catalogue used for that session.
      </p>

      <p>
        Example:
      </p>

      <table class="kpi-hint-mini-table">
        <thead>
          <tr>
            <th>Software</th>
            <th>KPI sum</th>
            <th>Total KPIs</th>
            <th>Average</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Older software</td>
            <td>300</td>
            <td>50</td>
            <td>6.0</td>
          </tr>
          <tr>
            <td>Newer software</td>
            <td>456</td>
            <td>76</td>
            <td>6.0</td>
          </tr>
        </tbody>
      </table>

      <p>
        In this example, the raw sum increased from 300 to 456, but the normalized average stayed
        the same. That means the apparent increase is explained by the larger KPI catalogue, not
        necessarily by worse software behaviour.
      </p>

      <h4>Important comparison rule</h4>

      <p>
        The most reliable comparisons are made when the compared software versions use the
        <strong>same KPI catalogue version</strong>.
      </p>

      <p>
        If the KPI catalogue has changed between two software versions, the score is still useful,
        but the interpretation needs more care. A score may improve or worsen partly because the KPI
        catalogue changed, not only because the software changed.
      </p>

      <p>
        Example:
      </p>

      <table class="kpi-hint-mini-table">
        <thead>
          <tr>
            <th>Case</th>
            <th>KPI sum</th>
            <th>Total KPIs</th>
            <th>Average</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Before adding KPIs</td>
            <td>300</td>
            <td>50</td>
            <td>6.0</td>
          </tr>
          <tr>
            <td>After adding 26 zero-event KPIs</td>
            <td>300</td>
            <td>76</td>
            <td>3.9</td>
          </tr>
        </tbody>
      </table>

      <p>
        In this example, the software behaviour did not change, but the normalized value improved
        because the denominator increased. This is why the KPI catalogue version should be shown
        or stored when comparing software versions over time.
      </p>

      <h4>Why this method is useful</h4>

      <p>
        This method is useful because it gives a simple, repeatable, and transparent score for
        software comparison.
      </p>

      <ul>
        <li>
          It normalizes KPI events by distance using <strong>events per 1000 km</strong>.
        </li>
        <li>
          It normalizes by the size of the KPI catalogue.
        </li>
        <li>
          It treats all KPIs consistently and equally.
        </li>
        <li>
          It gives one compact value that can be used in dashboards, sidebars, reports, and trends.
        </li>
        <li>
          It makes it easier to compare software versions without manually reviewing every KPI row.
        </li>
      </ul>

      <h4>What the score does not show</h4>

      <p>
        Even though the method is appropriate for software comparison, the score is still a summary.
        It does not show the full distribution of KPI issues.
      </p>

      <p>
        Two software versions can receive the same score for different reasons:
      </p>

      <ul>
        <li>
          One version may have many small issues spread across many KPIs.
        </li>
        <li>
          Another version may have a few KPIs with very high event rates.
        </li>
        <li>
          One version may improve in ACC while worsening in LCC, resulting in a similar overall score.
        </li>
      </ul>

      <p>
        Therefore, the overall score should be used as a quick comparison indicator, while the KPI
        table, function-level score, and detailed issue rows should be used for root-cause analysis.
      </p>

      <h4>Recommended interpretation</h4>

      <p>
        Use this score to compare software versions at a high level:
      </p>

      <ul>
        <li>
          Lower score input means fewer KPI events per 1000 km per KPI.
        </li>
        <li>
          Higher 1–10 score means better overall KPI performance.
        </li>
        <li>
          Changes between software versions should be checked together with the KPI catalogue size.
        </li>
        <li>
          If the KPI catalogue changed, compare with caution or compare only within the same catalogue version.
        </li>
      </ul>

      <p>
        The most useful comparison is:
      </p>

      <p class="kpi-score-formula">
        Same test purpose + similar route/environment + same KPI catalogue version + different software version
      </p>

      <h4>Best practice</h4>

      <p>
        For robust software comparison, each report should ideally store:
      </p>

      <ul>
        <li>
          software version,
        </li>
        <li>
          KPI catalogue version,
        </li>
        <li>
          total KPI count used for scoring,
        </li>
        <li>
          KPI sum,
        </li>
        <li>
          normalized average,
        </li>
        <li>
          driven distance,
        </li>
        <li>
          test purpose and test object.
        </li>
      </ul>

      <p>
        This makes it easier to understand whether a score changed because the software improved,
        because the KPI catalogue changed, or because the test conditions were different.
      </p>

      <h4>Summary</h4>

      <p>
        For this viewer, the method is appropriate because all KPIs are considered relevant and
        equally weighted. The score is best understood as:
      </p>

      <p class="kpi-score-formula">
        Average KPI event burden per 1000 km across the configured KPI catalogue
      </p>

      <p>
        The main caution is not the formula itself, but comparison across different KPI catalogue
        versions. When the KPI catalogue changes, the score should be interpreted together with the
        total KPI count and, preferably, the KPI catalogue version.
      </p>
    </div>
  </details>
`);
              } else {
                inserts.push(_renderScoringLegend(null));
                inserts.push('<div class="score-legend-caption">Total KPIs unavailable — cannot compute average.</div>');
              }
              if (inserts.length) kpiTable.insertAdjacentHTML('afterend', inserts.join(''));
            });
          }
        }

        nonSamplingCount++;
        if (nonSamplingCount === 2 && !mapInserted) {
          const mapDiv = document.createElement('div');
          mapDiv.id = 'issue-map';
          mapDiv.style.width = '100%';
          mapDiv.style.height = '400px';
          mapDiv.style.margin = '20px 0';
          mapDiv.style.border = '1px solid #aaa';
          content.appendChild(mapDiv);
          mapInserted = true;
        }
      });
    })
    .then(() => {
      if (!document.getElementById('issue-map')) {
        const mapDiv = document.createElement('div');
        mapDiv.id = 'issue-map';
        mapDiv.style.width = '100%';
        mapDiv.style.height = '400px';
        mapDiv.style.margin = '20px 0';
        mapDiv.style.border = '1px solid #aaa';
        document.getElementById('content').appendChild(mapDiv);
      }
      if (issueCoords.length || samplingCoords.length) {
        initMap();
      } else {
        const ph = document.getElementById('issue-map');
        const err = document.createElement('div');
        err.className = 'error';
        err.innerHTML = `Need at least 1 issue or sampling point to plot a map (found ${issueCoords.length} issues, ${samplingCoords.length} sampling points).`;
        ph.replaceWith(err);
      }
    })
    .then(() => {
      // Issue snapshots LAST (below everything)
      const zipFilename = filename.replace(/\.xlsx$/i, '.zip');
      if (!blobMeta.has(zipFilename)) return;
      return fetch(`${BASE_URL}/${zipFilename}?${SAS_TOKEN}`, { cache:'default' })
        .then(resp => {
          if (!resp.ok) throw new Error('ZIP not found');
          return resp.arrayBuffer();
        })
        .then(buf => JSZip.loadAsync(buf))
        .then(zip => {
          const title = document.createElement('h2');
          title.textContent = 'Issue snapshots';

          const table = document.createElement('table');
          table.id = 'issue-snapshots';
          table.classList.add('report-table');        // unified look
          table.style.width = 'auto';
          table.style.marginBottom = '2em';
          table.style.borderCollapse = 'collapse';

const hdrRow = document.createElement('tr');
['col1','col2','col3','Location','Snapshot','Street/Map View'].forEach(txt => {
  const th = document.createElement('th');
  th.textContent = (txt.startsWith('col') ? ( {col1:'',col2:'',col3:''}[txt] = 1, issueTableInfo.headerNames[txt] ) : txt) || txt;
  th.style.backgroundColor = '#f5f5f5';
  th.style.padding = '8px';
  th.style.border = '1px solid #ccc';
  hdrRow.appendChild(th);
});
table.appendChild(hdrRow);

          zip.forEach((path, entry) => {
            if (entry.dir || !/\.(jpe?g|png|gif)$/i.test(path)) return;
            const issueNo = path.replace(/\.[^/.]+$/, '');
            const info = issueTableInfo.issueInfo[issueNo];
            if (!info) return;

            const row = document.createElement('tr');
[info.col1, info.col2, info.col3].forEach(val => {
  const td = document.createElement('td');
  td.textContent = val;
  td.style.padding = '8px';
  td.style.border = '1px solid #ccc';
  row.appendChild(td);
});

const tdMap = document.createElement('td');
tdMap.style.padding = '8px';
tdMap.style.border = '1px solid #ccc';
const miniDiv = document.createElement('div');
miniDiv.id = `snapshot-map-${cssSafeId(issueNo)}`;
miniDiv.style.width = '150px';
miniDiv.style.height = '150px';
tdMap.appendChild(miniDiv);
row.appendChild(tdMap);

const tdImg = document.createElement('td');
tdImg.style.padding = '8px';
tdImg.style.border = '1px solid ' + '#ccc';

// image + mini map creation stays the same
entry.async('blob').then(rawBlob => {
  let mime = 'application/octet-stream';
  if (/\.(jpe?g)$/i.test(path)) mime = 'image/jpeg';
  else if (/\.png$/i.test(path)) mime = 'image/png';
  else if (/\.gif$/i.test(path)) mime = 'image/gif';
  const blob = new Blob([rawBlob], { type: mime });
  const url  = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer';

  const img = document.createElement('img');
  img.src = url; img.style.maxWidth = '200px'; img.style.maxHeight = '200px'; img.style.cursor = 'pointer';
  link.appendChild(img);
  tdImg.appendChild(link);

  const miniMap = L.map(miniDiv, { attributionControl:false, zoomControl:false }).setView([info.lat, info.lon], 17);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png').addTo(miniMap);
  const badgeIcon = L.divIcon({ className: 'issue-label', html: `<div class="issue-badge">${issueNo}</div>`, iconSize: [24,24], iconAnchor: [12,12] });
  L.marker([info.lat, info.lon], { icon: badgeIcon }).addTo(miniMap);
  const circle = L.circle([info.lat, info.lon], { radius: 100 }).addTo(miniMap);
  miniMap.fitBounds(circle.getBounds(), { padding:[4,4] });
  miniMap.invalidateSize();
});

row.appendChild(tdImg);

// 🔹 NEW: Street View column
const tdSv = document.createElement('td');
tdSv.style.padding = '8px';
tdSv.style.border = '1px solid #ccc';

if (Number.isFinite(info.lat) && Number.isFinite(info.lon)) {
  const wrap = document.createElement('div');

  const svLink = document.createElement('a');
  svLink.href = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${info.lat},${info.lon}`;
  svLink.target = '_blank';
  svLink.rel = 'noopener noreferrer';
  svLink.textContent = 'Street View';
  wrap.appendChild(svLink);

  const sep = document.createTextNode(' · ');
  wrap.appendChild(sep);

  const mapLink = document.createElement('a');
  mapLink.href = `https://www.google.com/maps/search/?api=1&query=${info.lat},${info.lon}`;
  mapLink.target = '_blank';
  mapLink.rel = 'noopener noreferrer';
  mapLink.textContent = 'Map';
  wrap.appendChild(mapLink);

  tdSv.appendChild(wrap);
} else {
  tdSv.textContent = 'N/A';
}

row.appendChild(tdSv);
table.appendChild(row);
          });

          content.appendChild(title);
          content.appendChild(table);
        })
        .catch(() => { /* optional ZIP; ignore */ });
    })
    .catch(err => {
      console.error(err);
      document.getElementById('content').innerHTML += `<div class="error">Failed to load ${filename}: ${err}</div>`;
    });
}

