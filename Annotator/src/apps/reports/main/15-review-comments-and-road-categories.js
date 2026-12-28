function unifyReportTableStyle(tbl){
  if (!tbl || !(tbl instanceof HTMLTableElement)) return;

  tbl.classList.add('report-table');

  // If there is a header row but no THEAD, promote the first row to THEAD
  let headRow = tbl.tHead?.rows?.[0] || null;
  if (!headRow){
    const firstRow = tbl.querySelector('tr');
    if (firstRow){
      const thead = document.createElement('thead');
      headRow = document.createElement('tr');

      [...firstRow.cells].forEach((cell) => {
        const th = document.createElement('th');
        th.innerHTML = cell.innerHTML;
        headRow.appendChild(th);
      });

      thead.appendChild(headRow);
      tbl.insertBefore(thead, tbl.firstChild);
      firstRow.remove();

      // Wrap remaining rows in TBODY if needed
      if (!tbl.tBodies.length){
        const tbody = document.createElement('tbody');
        while (thead.nextSibling){
          tbody.appendChild(thead.nextSibling);
        }
        tbl.appendChild(tbody);
      }
    }
  } else {
    // Ensure header cells are TH, not TD
    [...headRow.cells].forEach((cell) => {
      if (cell.tagName.toLowerCase() === 'td'){
        const th = document.createElement('th');
        th.innerHTML = cell.innerHTML;
        cell.replaceWith(th);
      }
    });
  }
}

// --- Save "Additional comments" back into the XLSX on Azure --------------------
async function savePostHocCommentToXlsx(filename, wb, sheetName, commentText){
  // Get existing sheet or create a minimal one
  let sheet = wb.Sheets[sheetName];
  let rows = [];
  if (sheet){
    rows = XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false });
  }
  if (!rows.length){
    rows = [['Label', 'Value']];
  }

  // Append a new row with timestamped label
  const label = `Additional comment (${formatTimestampForLabel()})`;
  rows.push([label, commentText]);

  // Write rows back into the sheet
  sheet = XLSX.utils.aoa_to_sheet(rows);
  wb.Sheets[sheetName] = sheet;
  if (!wb.SheetNames.includes(sheetName)) wb.SheetNames.push(sheetName);

  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob(
    [out],
    { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }
  );

  const url = `${BASE_URL}/${filename}?${SAS_TOKEN}`;
  const res = await fetch(url, {
    method: 'PUT',
    headers: {
      'x-ms-blob-type': 'BlockBlob',
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    },
    body: blob
  });

  if (!res.ok){
    throw new Error('Upload failed: ' + res.status + ' ' + res.statusText);
  }

  // Rebuild Test details table from updated sheet
  rerenderTestDetailsTable(wb);
}

// Inject UI under the Test details table
function injectPostHocCommentUI(filename, wb, sheetName, contentEl){
  const safeId    = cssSafeId(filename + '_posthoc');
  const taId      = 'phc_text_'   + safeId;
  const btnId     = 'phc_btn_'    + safeId;
  const statusId  = 'phc_status_' + safeId;

  const container = document.createElement('div');
  container.style.margin = '12px 0 24px';
  container.innerHTML = `
    <h3>Additional comment</h3>
    <textarea id="${taId}"
              rows="3"
              style="width:100%;max-width:800px;"
              placeholder="Add your comment here..."></textarea>
    <br>
    <button id="${btnId}" style="margin-top:6px;">Add comment</button>
    <span id="${statusId}" style="margin-left:10px;font-size:12px;color:#555;"></span>
  `;
  contentEl.appendChild(container);

  const textarea = document.getElementById(taId);
  const button   = document.getElementById(btnId);
  const status   = document.getElementById(statusId);

  button.addEventListener('click', async () => {
    const txt = (textarea.value || '').trim();
    if (!txt){
      status.textContent = 'Please write a comment before saving.';
      return;
    }

    status.textContent = 'Saving…';

    try{
      await savePostHocCommentToXlsx(filename, wb, sheetName, txt);

      // reset field → only ghost text from placeholder is visible
      textarea.value = '';

      status.textContent = 'Saved to XLSX.';
    } catch(err){
      console.error(err);
      status.textContent = 'Save failed: ' + err.message;
    }
  });
}

function buildRoadCategoryTableFromRoadTypesTable(tbl) {
  if (!tbl || tbl.dataset.hasCategoryTable === '1') return;
  tbl.dataset.hasCategoryTable = '1';   // prevent duplicates if loadFile is called again

  const rows = Array.from(tbl.querySelectorAll('tr'));
  if (rows.length < 2) return; // no data

  const catStats = new Map();  // "Highway" → { distanceKm, issues }
  let totalKm = 0;

  for (let i = 1; i < rows.length; i++) {
    const cells = rows[i].cells;
    if (cells.length < 4) continue;

    const type   = cells[0].textContent.trim();
    if (!type) continue;

    // Distance (km) is column 2
    const distKmRaw = cells[1].textContent || '';
    const distKm = parseFloat(
      distKmRaw.replace(/[^\d,.\-]/g, '').replace(',', '.')
    ) || 0;

    // No of issues is column 4
    const issuesRaw = cells[3].textContent || '';
    const issues = parseInt(issuesRaw.replace(/[^\d\-]/g, ''), 10) || 0;

    // Ignore rows that are completely empty
    if (distKm === 0 && issues === 0) continue;

    const cat = classifyRoadType(type);
    if (!catStats.has(cat)) {
      catStats.set(cat, { distanceKm: 0, issues: 0 });
    }
    const entry = catStats.get(cat);
    entry.distanceKm += distKm;
    entry.issues     += issues;
    totalKm          += distKm;
  }

  if (totalKm <= 0 || !catStats.size) return;

  // Create heading
  const heading = document.createElement('h2');
  heading.textContent = 'Road categories';

  // Create table
  const newTable = document.createElement('table');
  newTable.className = 'report-table';
  newTable.id = 'Road categories';

  const bodyRowsHtml = Array.from(catStats.entries())
    .sort(([a], [b]) => {
      const order = {
        'Highway': 0,
        'Country road': 1,
        'City road': 2,
        'Construction': 3,
        'Unclassified': 4
      };
      return (order[a] ?? 99) - (order[b] ?? 99);
    })
    .map(([cat, { distanceKm, issues }]) => {
      const pct = totalKm ? (distanceKm / totalKm) * 100 : 0;
      return `
        <tr>
          <td>${escapeHtml(cat)}</td>
          <td>${distanceKm.toFixed(1)}</td>
          <td>${pct.toFixed(1)}</td>
          <td>${issues}</td>
        </tr>`;
    }).join('');

  newTable.innerHTML = `
    <thead>
      <tr>
        <th>Road category</th>
        <th>Distance (km)</th>
        <th>Distance (%)</th>
        <th>No of issues</th>
      </tr>
    </thead>
    <tbody>
      ${bodyRowsHtml}
    </tbody>
  `;

  // Insert heading + new table *below* the original Road types table
  tbl.insertAdjacentElement('afterend', newTable);
  tbl.insertAdjacentElement('afterend', heading);
}   

// ---------- MODAL HELPERS FOR DELETE SESSION ----------

