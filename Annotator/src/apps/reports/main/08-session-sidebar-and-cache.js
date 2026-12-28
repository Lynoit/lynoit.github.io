function renderSessionAgeFilter(parentEl){
  const row = document.createElement('div');
  row.className = 'session-filter-row';

  SESSION_FILTER_OPTIONS.forEach(opt => {
    const label = document.createElement('label');
    label.className = 'session-filter-option';

    const input = document.createElement('input');
    input.type = 'checkbox';
    input.name = 'session-age-filter';
    input.value = opt.value;
    input.checked = currentSessionAgeFilter === opt.value;

    input.addEventListener('change', () => {
      // Make these checkboxes behave like a single-choice selector
      if (!input.checked) {
        input.checked = true;
        return;
      }

      document
        .querySelectorAll('#sidebar input[name="session-age-filter"]')
        .forEach(cb => {
          cb.checked = (cb === input);
        });

      if (currentSessionAgeFilter !== opt.value) {
        setSessionAgeFilter(opt.value);
        setGlobalLoading('Applying session age filter…', 0);
        listBlobs();
      }
    });

    label.appendChild(input);
    label.appendChild(document.createTextNode(opt.label));
    row.appendChild(label);
  });

  parentEl.appendChild(row);
}

function renderSessionTextFilter(parentEl){
  const wrap = document.createElement('div');
  wrap.className = 'session-text-filter';

  const input = document.createElement('input');
  input.type = 'text';
  input.id = 'session-text-filter-input';
  input.placeholder = 'Filter sessions...';
  input.value = currentSessionTextFilter;
  wrap.appendChild(input);

  let debounceTimer = null;

  input.addEventListener('input', () => {
    const rawValue = input.value;

    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      const oldValue = currentSessionTextFilter;
      if (rawValue === oldValue) return;

      setSessionTextFilter(rawValue);
      setGlobalLoading('Applying text filter…', 0);
      listBlobs();
    }, 1500);
  });

  parentEl.appendChild(wrap);
}
    
    // ---------- SIDEBAR ----------
function buildSidebar(files) {
  const sb = document.getElementById('sidebar');
  sb.innerHTML = '';

const logoWrap = document.createElement('div');
logoWrap.className = 'sidebar-logo';

const logoImg = document.createElement('img');
logoImg.src = 'assets/AnnotatorLogo.png';
logoImg.alt = 'Annotator logo';

logoWrap.appendChild(logoImg);
logoWrap.style.cursor = 'pointer';
logoWrap.title = 'Back to overview';
logoWrap.addEventListener('click', (e) => {
  e.preventDefault();
  clearSessionTextFilter();
  setSessionInUrlHash(null);
  setActiveSessionInSidebar(null);
  setGlobalLoading('Loading all test sessions…', 0);
  listBlobs();
});

sb.appendChild(logoWrap);

  const header = document.createElement('h2');
  header.textContent = 'Test sessions';
header.style.padding = '8px 16px 16px 16px';
header.style.margin = '0';
header.style.borderBottom = '1px solid #ddd';
  header.style.cursor = 'pointer';
  header.title = 'Back to overview';
  //header.style.textAlign = 'center';
header.addEventListener('click', (e) => {
  e.preventDefault();
  clearSessionTextFilter();
  setSessionInUrlHash(null);
  setActiveSessionInSidebar(null);
  setGlobalLoading('Loading all test sessions…', 0);
  listBlobs();
});
  sb.appendChild(header);
  renderSessionAgeFilter(sb);
  renderSessionTextFilter(sb);

  // Group by day
  const groups = files.reduce((acc, f) => {
    const m = f.match(/(\d{4}-\d{2}-\d{2})/);
    if (!m) return acc;
    (acc[m[1]] ||= []).push(f);
    return acc;
  }, {});

  // Days: newest → oldest (string sort works for YYYY-MM-DD)
  Object.keys(groups).sort().reverse().forEach(day => {
    const hdr = document.createElement('div');
    hdr.className = 'day-header';
    hdr.setAttribute('role','button');
    hdr.setAttribute('aria-expanded','false');
    hdr.tabIndex = 0;
    hdr.title = 'Show sessions';

    const label = document.createElement('span');
    label.textContent = day;
    hdr.appendChild(label);

    const count = document.createElement('span');
    count.className = 'day-count';
    count.textContent = String(groups[day].length);
    hdr.appendChild(count);

    const lst = document.createElement('ul');
    lst.className = 'session-list';
    lst.style.display = 'none';

    // Sessions within a day: newest → oldest (by Last-Modified, then name)
    groups[day]
      .sort((a, b) => {
        const la = blobMeta.get(a) || 0;
        const lb = blobMeta.get(b) || 0;
        if (lb !== la) return lb - la;
        return b.localeCompare(a);
      })
      .forEach(f => {
        const namePretty = f.replace(`${day}_`, '').replace('.xlsx','');
        const li = document.createElement('li');
        li.className = 'session-item';
        li.id = `sess_${cssSafeId(f)}`;
        li.onclick = () => {
           setSessionInUrlHash(f);  // ✅ NEW
           loadFile(f);
        };

        const row = document.createElement('div');
        row.className = 'session-title-row';

        const title = document.createElement('div');
        title.textContent = namePretty;

        // KPI badge (will be filled by preloader)
        const kpiBadge = document.createElement('span');
        kpiBadge.className = 'kpi-badge';
        kpiBadge.id = `kpi_${cssSafeId(f)}`;
        kpiBadge.style.display = 'none';

        // Active badge (kept as before)
        const lm = blobMeta.get(f) || 0;
        const isActive = (Date.now() - lm) <= ACTIVE_WINDOW_MS;
        const activeBadge = document.createElement('span');
        activeBadge.className = 'active-badge';
        activeBadge.textContent = 'Active';
        activeBadge.dataset.lm = String(lm);
        if (!isActive) activeBadge.style.display = 'none';

        row.appendChild(title);
        row.appendChild(kpiBadge);
        row.appendChild(activeBadge);

        const meta = document.createElement('div');
        meta.className = 'meta';
        meta.id = `meta_${cssSafeId(f)}`;
        meta.textContent = 'Loading…';   // will be replaced by preloader

        li.appendChild(row);
        li.appendChild(meta);
        lst.appendChild(li);
      });

    const toggle = () => {
      const expand = lst.style.display !== 'block';
      lst.style.display = expand ? 'block' : 'none';
      hdr.setAttribute('aria-expanded', expand ? 'true' : 'false');
      hdr.title = expand ? 'Hide sessions' : 'Show sessions';
    };

    hdr.addEventListener('click', toggle);
    hdr.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggle();
      }
    });

    sb.appendChild(hdr);
    sb.appendChild(lst);
  });

  ensureActiveBadgeUpdater();
}

    let _activeBadgeTimer = null;
function ensureActiveBadgeUpdater(){
  if (_activeBadgeTimer) return;
  const tick = () => {
    const now = Date.now();
    document.querySelectorAll('.active-badge[data-lm]').forEach(el => {
      const lm = Number(el.dataset.lm || 0);
      const show = (now - lm) <= ACTIVE_WINDOW_MS;
      el.style.display = show ? 'inline-flex' : 'none';
    });
  };
  tick(); // initial
  _activeBadgeTimer = setInterval(tick, 30000); // every 30s
}

async function preloadSummariesSequentially(files) {
  let done = 0;

  for (const f of files) {
    try {
      const summary = await ensureSummary(f);   // 🔄 use ensureSummary
      applySummaryToSidebar(f, summary);
    } catch (e) {
      console.error('Failed to preload summary for', f, e);
    }
    done++;
    updateGlobalProgress(done);
  }
}

async function ensureSummary(filename) {
  // already cached for this session?
  if (summaryCache.has(filename)) {
    return summaryCache.get(filename);
  }

  const base = filename.replace(/\.xlsx$/i, '');
  const jsonName = base + '.json';

  const xMs = blobMeta.get(filename) || 0;
  const jMs = blobMeta.get(jsonName) || 0;

  // 1) If JSON exists and is not older than XLSX → try using it
if (jMs && jMs >= xMs) {
  try {
    const url = `${BASE_URL}/${encodeURIComponent(jsonName)}?${SAS_TOKEN}`;
    const res = await fetch(url, { cache: "no-store" });

    if (res.ok) {
      const summary = await res.json();

      // Patch missing testGroupKey from additionalComment
      if (!summary?.testGroupKey && summary?.additionalComment) {
        summary.testGroupKey = String(summary.additionalComment).trim();
      }

      summaryCache.set(filename, summary);
      return summary;
    }
  } catch (e) {
    console.warn("Failed to load summary JSON for", filename, e);
    // fall through to XLSX parsing
  }
}

  // 2) Otherwise: fall back to full XLSX parse (your existing logic)
  const summary = await fetchSessionSummary(filename);  // you already have this
  summaryCache.set(filename, summary);

  // 3) Try to upload JSON so next app open can reuse it
  try {
    const jsonUrl = `${BASE_URL}/${encodeURIComponent(jsonName)}?${SAS_TOKEN}`;
    await fetch(jsonUrl, {
      method: 'PUT',
      headers: {
        'x-ms-blob-type': 'BlockBlob',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(summary)
    });
    // locally update the meta so in this session we know JSON exists
    blobMeta.set(jsonName, Date.now());
  } catch (e) {
    console.warn('Failed to upload summary JSON for', filename, e);
  }

  return summary;
}
    
// Fill sidebar meta line + KPI badge for a single session
function applySummaryToSidebar(filename, summary) {
  if (!summary) return;
  const { mileageKm, issueCount, testObject, testPurpose, kpiScore } = summary;

  const metaEl = document.getElementById(`meta_${cssSafeId(filename)}`);
  if (metaEl) {
    const parts = [];
    if (testPurpose) parts.push(String(testPurpose));
    if (testObject)  parts.push(String(testObject));
    const left = parts.length ? parts.join('  •  ') + '  •  ' : '';
    const mileageText = (mileageKm ?? '–') + (mileageKm != null ? 'km' : '');
    metaEl.textContent = `${left}Mileage: ${mileageText}  No of issues: ${issueCount ?? 0}`;
  }

  const kb = document.getElementById(`kpi_${cssSafeId(filename)}`);
  if (kb) {
    if (typeof kpiScore === 'number' && kpiScore >= 1 && kpiScore <= 10) {
      kb.textContent = `KPI ${kpiScore}`;
      kb.className = `kpi-badge s${kpiScore}`;
      kb.style.display = 'inline-flex';
    } else {
      kb.style.display = 'none';
    }
  }
}
   
    // ---------- OVERVIEW HEATMAP (Test activity) ----------
