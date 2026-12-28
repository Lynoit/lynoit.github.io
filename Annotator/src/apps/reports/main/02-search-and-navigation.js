function setSessionTextFilter(value){
  currentSessionTextFilter = value || '';
}

function setSessionTextFilterSearching(isSearching){
  const input = document.getElementById('session-text-filter-input');
  if (!input) return;

  if (isSearching) {
    input.dataset.prevPlaceholder = input.placeholder || '';
    input.placeholder = 'Searching...';
    input.style.backgroundColor = '#f3f8ff';
    input.style.borderColor = '#007bff';
    input.style.cursor = 'progress';
    input.disabled = true;
  } else {
    input.placeholder = input.dataset.prevPlaceholder || 'Filter sessions...';
    input.style.backgroundColor = '#fff';
    input.style.borderColor = '#bbb';
    input.style.cursor = '';
    input.disabled = false;
    delete input.dataset.prevPlaceholder;
  }
}

function clearSessionTextFilter(){
  setSessionTextFilter('');
  const input = document.getElementById('session-text-filter-input');
  if (input) input.value = '';
}    

function normalizeSearchText(s){
  return String(s || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function extractSearchableTestDetailsText(wb){
  const sheetName = wb.SheetNames.find(n => /test\s*details/i.test(n));
  if (!sheetName) return '';

  const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], {
    header: 1,
    blankrows: false
  });
  if (!rows || !rows.length) return '';

  const parts = [];

  for (let r = 0; r < rows.length; r++){
    const row = rows[r];
    if (!row || row.length < 2) continue;

    const rightColValue = row[1];
    if (rightColValue == null) continue;

    const s = String(rightColValue).trim();
    if (s) parts.push(s);
  }

  return normalizeSearchText(parts.join(' '));
}

const testDetailsSearchCache = new Map(); // filename -> normalized searchable text

function buildDetailedAnalysisLinksSection(){
  let wrap = document.getElementById('detailed-links-wrap');
  if (wrap) wrap.remove();

  const testGroupsWrap = document.getElementById('test-groups-wrap');
  const routesWrap = document.querySelector('.routes-wrap');

  const anchor = testGroupsWrap || routesWrap;
  if (!anchor) return;

  wrap = document.createElement('div');
  wrap.id = 'detailed-links-wrap';
  wrap.className = 'detailed-links-wrap';
  wrap.innerHTML = `
    <h2>Links</h2>
    <table class="report-table detailed-links-table">
      <thead>
        <tr>
          <th>Name</th>
          <th>Link</th>
          <th>Description</th>
        </tr>
      </thead>
      <tbody>
        <tr>
  <td>Annotator device status</td>
  <td>
    <a href="Annotator_devices.html"
       target="_blank"
       rel="noopener noreferrer">
      Open Device status
    </a>
  </td>
  <td>Displays the location and status of the devices running Annotator</td>
</tr>
        
      </tbody>
    </table>
  `;

  anchor.insertAdjacentElement('afterend', wrap);
}
    
async function getSearchableTestDetailsText(filename){
  if (testDetailsSearchCache.has(filename)) {
    return testDetailsSearchCache.get(filename);
  }

  const { wb } = await loadWorkbook(filename);
  const text = extractSearchableTestDetailsText(wb);
  testDetailsSearchCache.set(filename, text);
  return text;
}

async function filterFilesByTestDetailsText(files, searchText){
  const q = normalizeSearchText(searchText);
  if (!q) return files.slice();

  const out = [];
  for (const filename of files){
    try{
      const haystack = await getSearchableTestDetailsText(filename);
      if (haystack.includes(q)) {
        out.push(filename);
      }
    }catch(e){
      console.warn('Failed text-filter read for', filename, e);
    }
  }
  return out;
}

function clearSessionTextFilter(){
  setSessionTextFilter('');
  const input = document.getElementById('session-text-filter-input');
  if (input) input.value = '';
}
    
const workbookCache = new Map(); // filename -> Promise<{ wb, buf }>

// === Per-map mini loading overlay helpers ===
function showMiniMapLoading(mapDiv, message, percent){
  if (!mapDiv) return;

  let overlay = mapDiv.querySelector('.mini-loading');
  if (!overlay){
    overlay = document.createElement('div');
    overlay.className = 'mini-loading';
    overlay.innerHTML = `
      <div class="loading-status">
        <div class="loading-text">Loading…</div>
        <div class="loading-bar-wrap">
          <div class="loading-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100"></div>
        </div>
      </div>`;
    mapDiv.appendChild(overlay);
  }

  const msgEl = overlay.querySelector('.loading-text');
  if (msgEl && message) msgEl.textContent = message;

  const barEl = overlay.querySelector('.loading-bar');
  if (barEl && typeof percent === 'number'){
    const clamped = Math.max(0, Math.min(100, percent));
    barEl.style.width = clamped + '%';
    barEl.setAttribute('aria-valuenow', String(Math.round(clamped)));
  }
}

function hideMiniMapLoading(mapDiv){
  const overlay = mapDiv?.querySelector('.mini-loading');
  if (overlay) overlay.remove();
}

function showMiniMapError(mapDiv, message){
  hideMiniMapLoading(mapDiv);
  if (!mapDiv) return;
  mapDiv.innerHTML = `<div style="padding:10px;font-size:12px;color:#666;">${escapeHtml(message || 'No data')}</div>`;
}

function setTestGroupLoading(message, percent){
  const box = document.getElementById('test-group-loading');
  if (!box) return;
  box.classList.remove('hidden');

  const msgEl = document.getElementById('test-group-loading-text');
  if (msgEl && message) msgEl.textContent = message;

  const barEl = document.getElementById('test-group-loading-bar');
  if (barEl && typeof percent === 'number'){
    const clamped = Math.max(0, Math.min(100, percent));
    barEl.style.width = clamped + '%';
    barEl.setAttribute('aria-valuenow', String(Math.round(clamped)));
  }
}

function hideTestGroupLoading(){
  const box = document.getElementById('test-group-loading');
  if (box) box.classList.add('hidden');
}   
    
function endInitialLoading(){
  document.body.classList.remove('initial-loading');
}
    
function formatTimestampForLabel(d = new Date()) {
  const pad = n => String(n).padStart(2, '0');
  const yyyy = d.getFullYear();
  const mm   = pad(d.getMonth() + 1);
  const dd   = pad(d.getDate());
  const hh   = pad(d.getHours());
  const mi   = pad(d.getMinutes());
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}`;
}
    
