function loadWorkbook(filename) {
  if (workbookCache.has(filename)) return workbookCache.get(filename);

  const p = (async () => {
    // use nc() to add a timestamp → avoid stale HTTP cache
    const url = nc(`${BASE_URL}/${filename}?${SAS_TOKEN}`);
    const res = await fetch(url, { cache: 'no-store' });  // ← was 'default'
    const buf = await res.arrayBuffer();
    const wb  = XLSX.read(new Uint8Array(buf), { type:'array' });
    return { wb, buf };
  })();

  workbookCache.set(filename, p);
  return p;
}

    function cssSafeId(s){ return String(s).replace(/[^a-zA-Z0-9_-]/g,'_'); }
    function toDateOnly(d){ const t = new Date(d); t.setHours(0,0,0,0); return t; }

function escapeHtml(str){
  return String(str)
    .replace(/&/g,'&amp;')
    .replace(/</g,'&lt;')
    .replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;')
    .replace(/'/g,'&#39;');
}
    
// Map OSM highway types → 5 categories:
// Highway, Country road, City road, Construction, Unclassified
function classifyRoadType(osmType) {
  const t = String(osmType || '').toLowerCase();

  // High-speed roads
  if (
    t === 'motorway'      || t === 'motorway_link' ||
    t === 'trunk'         || t === 'trunk_link'
  ) {
    return 'Highway';
  }

  // City / urban roads
  if (
    t === 'residential'   || t === 'living_street' ||
    t === 'service'       || t === 'track'
  ) {
    return 'City road';
  }

  // Explicit separate buckets
  if (t === 'construction') return 'Construction';
  if (t === 'unclassified') return 'Unclassified';

  // Everything else: treat as "Country road"
  // (primary / secondary / tertiary / *_link / etc.)
  return 'Country road';
}
    
// Append a timestamp so each request URL is unique → bypasses caches.
function nc(url){
  return url + (url.includes('?') ? '&' : '?') + 'ts=' + Date.now();
}

    function haversine(lat1, lon1, lat2, lon2) {
      const toRad = d => d * Math.PI / 180;
      const R = 6371000;
      const dLat = toRad(lat2 - lat1);
      const dLon = toRad(lon2 - lon1);
      const a = Math.sin(dLat/2)**2 + Math.cos(toRad(lat1))*Math.cos(toRad(lat2))*Math.sin(dLon/2)**2;
      return 2 * R * Math.asin(Math.sqrt(a));
    }

    /* Title loading indicator helper (uses data-title, default "Loading") */
    function setTitleLoading(el, on, labelText = 'Loading') {
      if (!el) return;
      if (on) {
        if (el.dataset.loading === '1') return; // already loading
        el.dataset.loading = '1';
        el.dataset.originalText = el.dataset.title || el.textContent;
        el.innerHTML = `
          <span>${labelText}</span>
          <span class="title-thinking">
            <span class="dots"><span class="dot"></span><span class="dot"></span><span class="dot"></span></span>
          </span>`;
      } else {
        if (el.dataset.loading !== '1') return;
        const txt = el.dataset.title || el.dataset.originalText || el.textContent;
        el.textContent = txt;
        delete el.dataset.loading;
        delete el.dataset.originalText;
      }
    }

// ===== Deep-link helpers: #session=<filename.xlsx> =====
function getSessionFromUrlHash(){
  const h = (window.location.hash || '').replace(/^#/, '');
  const sp = new URLSearchParams(h);
  return sp.get('session');
}

function setSessionInUrlHash(filename){
  if (filename) {
    const sp = new URLSearchParams();
    sp.set('session', filename);
    window.location.hash = sp.toString();
  } else {
    history.replaceState(null, '', window.location.pathname + window.location.search);
  }
}

async function copyCurrentLinkToClipboard(){
  const url = window.location.href;
  try {
    await navigator.clipboard.writeText(url);
    alert('Link copied to clipboard:\n' + url);
  } catch {
    // fallback
    prompt('Copy this link:', url);
  }
}
    
// === Global loading progress bar helpers ===
function setGlobalLoading(message, percent){
  const box = document.getElementById('loading-status');
  if (!box) return;
  box.classList.remove('hidden');

  const msgEl = document.getElementById('loading-text');
  if (msgEl && message) {
    msgEl.textContent = message;
  }

  const barEl = document.getElementById('loading-bar');
  if (barEl && typeof percent === 'number') {
    const clamped = Math.max(0, Math.min(100, percent));
    barEl.style.width = clamped + '%';
    barEl.setAttribute('aria-valuenow', String(Math.round(clamped)));
  }
}

function hideGlobalLoading(){
  const box = document.getElementById('loading-status');
  if (!box) return;
  box.classList.add('hidden');
}

// --- Simple stateful progress helpers for the "reading sessions" phase ---
let globalProgressTotalFiles = 0;

function initGlobalProgress(totalFiles) {
  globalProgressTotalFiles = totalFiles || 0;
  if (globalProgressTotalFiles > 0) {
    // start at 0%
    setGlobalLoading(
      `Reading 0 of ${globalProgressTotalFiles} sessions…`,
      0
    );
  }
}

function updateGlobalProgress(doneCount) {
  if (!globalProgressTotalFiles) return;

  const safeDone = Math.min(doneCount, globalProgressTotalFiles);
  const pct = (safeDone / globalProgressTotalFiles) * 100;  // 88/88 = 100%

  setGlobalLoading(
    `Reading session ${safeDone} of ${globalProgressTotalFiles}…`,
    pct
  );
}
    
