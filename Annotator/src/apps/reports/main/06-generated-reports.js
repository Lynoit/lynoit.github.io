function renderAiSummaryHtml(rawText) {
  const lines = String(rawText || '').replace(/\r\n/g, '\n').split('\n');

  // Optional first line: "AI summary generated at 2026-01-07 11:36:27"
  let timestampHtml = '';
  if (lines.length && /^ai summary generated at/i.test(lines[0].trim())) {
    const tsLine = lines.shift().trim();
    timestampHtml = `<div class="ai-summary-timestamp">${escapeHtml(tsLine)}</div>`;
    while (lines.length && !lines[0].trim()) lines.shift(); // drop blank line after timestamp
  }

  const parts = [];
  let inList = false;
  const closeList = () => {
    if (inList) {
      parts.push('</ul>');
      inList = false;
    }
  };

  // 🔹 NEW: turn **text** into <strong>text</strong>
  const applyBold = (s) => s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      closeList();
      continue;
    }

    // 1) Section headings: "- **Session overview (Sheet ...)**"
    let m = trimmed.match(/^[-*]\s+\*\*(.+?)\*\*\s*$/);
    if (m) {
      closeList();
      // escape first, then apply bold (in case any ** are inside)
      const headingText = applyBold(escapeHtml(m[1]));
      parts.push(`<h4>${headingText}</h4>`);
      continue;
    }

    // 2) Normal bullets: "- something"
    if (/^[-*]\s+/.test(trimmed)) {
      if (!inList) {
        parts.push('<ul>');
        inList = true;
      }
      let text = trimmed.replace(/^[-*]\s+/, '');
      text = escapeHtml(text);
      text = applyBold(text);              // 🔹 bold in bullets
      parts.push(`<li>${text}</li>`);
      continue;
    }

    // 3) Plain paragraph line
    closeList();
    let text = escapeHtml(trimmed);
    text = applyBold(text);                // 🔹 bold in paragraphs
    parts.push(`<p>${text}</p>`);
  }

  closeList();
  return {
    timestampHtml,
    bodyHtml: parts.join('')
  };
}
    
// Open the AI summary .txt in a modal popup
function openAiSummaryPopup(forFilename) {
  const file = forFilename || currentReportFileName;
  if (!file) {
    alert('No report selected for AI summary.');
    return;
  }

  // Replace .xlsx/.xls with .txt
  const txtName = file.replace(/\.(xlsx|xls)$/i, '.txt');
  const url = `${BASE_URL}/${encodeURIComponent(txtName)}?${SAS_TOKEN}`;

  fetch(url, { cache: 'no-store' })
    .then(res => {
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      return res.text();
    })
    .then(text => {
      const { timestampHtml, bodyHtml } = renderAiSummaryHtml(text);

      const overlay = createModal(`
        <h3>Generated report</h3>
        ${timestampHtml}
        <div class="ai-summary-body">${bodyHtml}</div>
        <div class="modal-buttons">
          <button type="button" class="secondary-button close-btn">Close</button>
        </div>
      `);

      const closeBtn = overlay.querySelector('.close-btn');
      if (closeBtn) {
        closeBtn.addEventListener('click', () => {
          document.body.removeChild(overlay);
        });
      }
    })
    .catch(err => {
      alert(
        'Could not load AI summary file (.txt).\n' +
        'It may not exist yet for this session.\n\n' +
        err.message
      );
    });
}

function sanitizeGroupReportName(name){
  return String(name || '')
    .trim()
    .replace(/[^a-zA-Z0-9\- ]+/g, '')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function openGroupSummaryPopup(groupLabel) {
  const safeGroup = sanitizeGroupReportName(groupLabel);
  const txtName = `GROUP__${safeGroup}.txt`;
  const url = `${BASE_URL}/${encodeURIComponent(txtName)}?${SAS_TOKEN}`;

  fetch(url, { cache: 'no-store' })
    .then(res => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.text();
    })
    .then(text => {
      const { timestampHtml, bodyHtml } = renderAiSummaryHtml(text);

      const overlay = createModal(`
        <h3>Generated group report</h3>
        <div style="font-size:12px;color:#666;margin-bottom:6px;">${escapeHtml(txtName)}</div>
        ${timestampHtml}
        <div class="ai-summary-body">${bodyHtml}</div>
        <div class="modal-buttons">
          <button type="button" class="secondary-button close-btn">Close</button>
        </div>
      `);

      overlay.querySelector('.close-btn')?.addEventListener('click', () => {
        document.body.removeChild(overlay);
      });
    })
    .catch(err => {
      alert(
        'Could not load AI summary file for this test group (.txt).\n' +
        'It may not exist yet for this group.\n\n' +
        err.message
      );
    });
  console.log('Group report filename:', `GROUP__${sanitizeGroupReportName(groupLabel)}.txt`);
}    

// --------------------------------------------------
// Check if a blob exists in Azure
// --------------------------------------------------
async function blobExists(filename) {
  const url = `${BASE_URL}/${encodeURIComponent(filename)}?${SAS_TOKEN}`;

  try {
    const res = await fetch(url, {
      method: 'HEAD',
      cache: 'no-store'
    });

    return res.ok;
  } catch (err) {
    console.warn('Could not check report file:', filename, err);
    return false;
  }
}


// --------------------------------------------------
// Open fused PDF report
// --------------------------------------------------
function openFusedReport() {
  if (!currentReportFileName) {
    alert('No report selected.');
    return;
  }

  const pdfName = currentReportFileName.replace(
    /\.(xlsx|xls)$/i,
    '_report.pdf'
  );

  const url = `${BASE_URL}/${encodeURIComponent(pdfName)}?${SAS_TOKEN}`;

  window.open(url, '_blank', 'noopener,noreferrer');
}


// --------------------------------------------------
// Add Basic + Fused report rows
// --------------------------------------------------
function addAiSummaryRow(testDetailsTableEl) {
  if (!testDetailsTableEl) return;
  if (!currentReportFileName) return;

  const tbl   = testDetailsTableEl;
  const tbody = tbl.tBodies[0] || tbl;

  const rows = Array.from(tbody.rows);
  if (!rows.length) return;

  const colCount = rows[0].cells.length || 2;


  // --------------------------------------------------
  // Remove any old report rows
  // --------------------------------------------------
  Array.from(tbody.rows).forEach(row => {
    const c0 = row.cells[0];
    if (!c0) return;

    const lbl = c0.textContent.trim().toLowerCase();

    if (
      lbl === 'ai summary' ||
      lbl === 'generated report' ||
      lbl === 'generated report — basic' ||
      lbl === 'generated report — fused (requires audio log)'
    ) {
      row.remove();
    }
  });


  // --------------------------------------------------
  // Determine expected report filenames
  // --------------------------------------------------

  // Basic report:
  // Annotator_report_2026-08-21_100401.xlsx
  // ->
  // Annotator_report_2026-08-21_100401.txt
  const basicReportName = currentReportFileName.replace(
    /\.(xlsx|xls)$/i,
    '.txt'
  );

  // Fused report:
  // Annotator_report_2026-08-21_100401.xlsx
  // ->
  // Annotator_report_2026-08-21_100401_report.pdf
  const fusedReportName = currentReportFileName.replace(
    /\.(xlsx|xls)$/i,
    '_report.pdf'
  );


  // --------------------------------------------------
  // Helper for creating a report row
  // --------------------------------------------------
  function createReportRow(label, reportFilename, clickHandler) {
    const tr = document.createElement('tr');

    const labelTd = document.createElement('td');
    labelTd.textContent = label;

    const valueTd = document.createElement('td');

    // Temporary text while Azure is checked
    valueTd.textContent = 'Checking...';

    if (colCount > 2) {
      valueTd.colSpan = colCount - 1;
    }

    tr.appendChild(labelTd);
    tr.appendChild(valueTd);


    // Check asynchronously whether the file exists
    blobExists(reportFilename).then(exists => {

      // Clear "Checking..."
      valueTd.textContent = '';

      if (exists) {

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = 'Open report';
        btn.addEventListener('click', clickHandler);

        valueTd.appendChild(btn);

      } else {

        const noReport = document.createElement('span');
        noReport.textContent = 'No report generated';

        valueTd.appendChild(noReport);
      }
    });


    return tr;
  }


  // --------------------------------------------------
  // Create both rows
  // --------------------------------------------------

  const basicRow = createReportRow(
    'Generated report  — basic',
    basicReportName,
    () => openAiSummaryPopup()
  );

  const fusedRow = createReportRow(
    'Generated report — fused (requires audio log)',
    fusedReportName,
    () => openFusedReport()
  );


  // --------------------------------------------------
  // Find Participant row
  // --------------------------------------------------
  let insertAfterRow = null;

  for (const row of Array.from(tbody.rows)) {
    const c0 = row.cells[0];
    if (!c0) continue;

    const lbl = c0.textContent.trim().toLowerCase();

    if (lbl === 'participant' || lbl.includes('participant')) {
      insertAfterRow = row;
      break;
    }
  }


  // --------------------------------------------------
  // Insert rows
  // --------------------------------------------------
  if (insertAfterRow) {

    insertAfterRow.insertAdjacentElement(
      'afterend',
      basicRow
    );

    basicRow.insertAdjacentElement(
      'afterend',
      fusedRow
    );

  } else {

    tbody.appendChild(basicRow);
    tbody.appendChild(fusedRow);

  }
}

