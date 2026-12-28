function buildLatestRoutePreviews(files){
  const withDates = files
    .map(f => ({ filename: f, m: f.match(/(\d{4}-\d{2}-\d{2})/) }))
    .filter(x => x.m)
    .map(x => ({ filename: x.filename, dayStr: x.m[1] }));

return Promise.all(
  withDates.map(x =>
    ensureSummary(x.filename).then(s => ({ ...x, ...s }))
  )
).then(rows => {
    // Filter and sort strictly by date + last-modified
    const take = rows
      .filter(r => r.mileageKm != null && r.mileageKm >= MIN_KM_FOR_OVERVIEW)
      .sort((a, b) => {
        const d = b.dayStr.localeCompare(a.dayStr);                 // YYYY-MM-DD DESC
        if (d) return d;
        const lmDiff = (blobMeta.get(b.filename) || 0) - (blobMeta.get(a.filename) || 0); // Last-Modified DESC
        if (lmDiff) return lmDiff;
        return b.filename.localeCompare(a.filename);                // tie-break
      })
      .slice(0, 10);

    const grid = document.getElementById('routes-grid');
    if (!grid) return;
    grid.innerHTML = '';
    if (!take.length) return;

    // 1) Place all cards (with summary data, no workbook parsing yet)
    const slots = take.map(item => {
      const card = document.createElement('div');
      card.className = 'route-card';

      const niceName = item.filename.replace(`${item.dayStr}_`, '').replace('.xlsx','');

      const title = document.createElement('div');
      title.className = 'route-title';
      const link = document.createElement('a');
      link.className = 'route-link';
      link.href = '#';
      link.innerHTML = `<span class="u">${item.dayStr} — ${niceName}</span>`;
      link.addEventListener('click', (e)=>{ e.preventDefault(); loadFile(item.filename); });
      title.appendChild(link);
      card.appendChild(title);

const mapDiv = document.createElement('div');
mapDiv.className = 'route-map';
mapDiv.id = `route_${cssSafeId(item.filename)}`;
card.appendChild(mapDiv);
showMiniMapLoading(mapDiv, 'Preparing map…', 5);

const lm = blobMeta.get(item.filename) || 0;
const isActive = (Date.now() - lm) <= ACTIVE_WINDOW_MS;

if (isActive) {
  const activeBadge = document.createElement('div');
  activeBadge.className = 'route-map-active-badge';
  activeBadge.textContent = 'Active';
  mapDiv.appendChild(activeBadge);
}

      const meta = document.createElement('div');
      meta.className = 'route-meta';

      // Build left-side details from summary (no extra XLSX parsing)
const leftParts = [];
if (item.testObject)   leftParts.push(`Test object: ${item.testObject}`);
if (item.testPurpose)  leftParts.push(`Purpose: ${item.testPurpose}`);
if (item.participants) leftParts.push(`Participants: ${item.participants}`);

const leftText = leftParts.length ? leftParts.join('  •  ') + '  •  ' : '';
const kmText = (item.mileageKm ?? '–');

meta.textContent = `${leftText}Mileage: ${kmText} km  •  Issues: ${item.issueCount}`;
      card.appendChild(meta);

      grid.appendChild(card);
      return { item, mapDiv, meta };
    });

    // 2) For each card, draw the mini route map using the cached workbook
slots.forEach(({ item, mapDiv }) => {
  showMiniMapLoading(mapDiv, 'Loading route…', null);
  loadWorkbook(item.filename)
    .then(({ wb }) => {
      const samplingName = wb.SheetNames.find(n => n.toLowerCase() === 'sampling');
      if (!samplingName) return;

      const { path } = computeMileageAndPathFromSampling(wb.Sheets[samplingName]);
      if (!path || path.length < 2) return;

const mini = L.map(mapDiv, {
  attributionControl: false,
  zoomControl: false,
  scrollWheelZoom: false,
  doubleClickZoom: false,
  touchZoom: false,
  boxZoom: false,
  keyboard: false
});

const tiles = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png').addTo(mini);

// ✅ hide the progress overlay when tiles are ready (or fail)
let done = false;
const finish = () => {
  if (done) return;
  done = true;
  hideMiniMapLoading(mapDiv);
  requestAnimationFrame(() => mini.invalidateSize(true));
};

tiles.once('load', finish);
tiles.once('tileerror', finish);
setTimeout(finish, 2000); // fallback so it never gets stuck

      const line = L.polyline(path, { color:'blue', weight:3, opacity:0.8 }).addTo(mini);
      mini.fitBounds(line.getBounds(), { padding:[8,8] });

      // Lock zoom level after fitBounds (so user can’t zoom in/out)
      const fixedZoom = mini.getZoom();
      mini.setMinZoom(fixedZoom);
      mini.setMaxZoom(fixedZoom);

      mini.whenReady(() => mini.invalidateSize());
    })
    .catch(() => { /* ignore individual failures for a single card */ });
});
  });
}

// Build "Test groups" section (between Latest tests and Test activity overview).
// A group qualifies only if the same Additional comment appears in ≥ 2 sessions.

