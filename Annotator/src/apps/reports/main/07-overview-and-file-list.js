function applyOverviewFlagsToDom() {
  // --- Overview heatmaps block + its title ---
  if (DISABLE_OVERVIEW_HEATMAPS) {
    document.getElementById('title-overview')?.remove();                 // removes "Test activity overview"
    document.querySelector('#overview .overview-heatmaps')?.remove();    // removes the 4 heatmaps container
  }

  // --- EU mileage block (title + map wrapper) ---
  if (DISABLE_EU_MILEAGE_MAP) {
    document.querySelector('#overview .eu-mileage-wrap')?.remove();      // removes "Mileage per country" + map div
    // (the title is inside eu-mileage-wrap, so no need to remove separately)
  }

  // If overview becomes empty, remove it too (optional)
  const overview = document.getElementById('overview');
  if (overview && overview.children.length === 0) {
    overview.remove();
  }
}

function applyOverviewVisibilityToDom() {
  const h1   = document.getElementById('title-overview');
  const ov   = document.getElementById('overview');
  const heat = document.querySelector('#overview .overview-heatmaps');
  const eu   = document.querySelector('#overview .eu-mileage-wrap');

  // If at least one overview block is enabled, show the overview container
  const anyEnabled = (!DISABLE_OVERVIEW_HEATMAPS) || (!DISABLE_EU_MILEAGE_MAP);
  if (ov) ov.style.display = anyEnabled ? 'grid' : 'none';

  // Heatmaps block
  if (!DISABLE_OVERVIEW_HEATMAPS) {
    if (h1)   h1.style.display = 'block';
    if (heat) heat.style.display = 'contents'; // lets its 4 children be the grid items
  } else {
    if (h1)   h1.style.display = 'none';
    if (heat) heat.style.display = 'none';
  }

  // EU mileage block
  if (!DISABLE_EU_MILEAGE_MAP) {
    if (eu) eu.style.display = 'block';
  } else {
    if (eu) eu.style.display = 'none';
  }
}  
    
    // Helper to render the default overview page
    function renderOverview(){
      setSessionInUrlHash(null);
      setActiveSessionInSidebar(null);
      endInitialLoading(); // ✅ ensure overview is not hidden when returning
  const content = document.getElementById('content');
  content.innerHTML = `
    <!-- Latest routes FIRST -->
    <div class="routes-wrap" style="grid-column: 1 / -1;">
      <h2 id="title-latest-routes" data-title="Latest tests" data-loading="1" style="margin-top:0;">
        <span>Loading</span>
        <span class="title-thinking">
          <span class="dots"><span class="dot"></span><span class="dot"></span><span class="dot"></span></span>
        </span>
      </h2>
      <div id="routes-grid" class="route-grid"></div>
    </div>

  <!-- Then Test activity overview -->
  <h1 id="title-overview" data-title="Test activity overview" data-loading="1" style="margin-top:24px; display:none;">
    <span>Loading</span>
    <span class="title-thinking">
      <span class="dots"><span class="dot"></span><span class="dot"></span><span class="dot"></span></span>
    </span>
  </h1>

  <div id="overview" class="overview" style="display:none;">
    <div class="overview-heatmaps" style="display:none;">
      <div><div id="heatmap-host"></div></div>
      <div><div id="country-host"></div></div>
      <div><div id="temp-host"></div></div>
      <div><div id="weather-host"></div></div>
    </div>

    <div class="eu-mileage-wrap" style="grid-column: 1 / -1; display:none;">
      <h2 id="title-eu-mileage" data-title="Mileage per country" data-loading="1" style="margin-top:16px;">
        <span>Loading</span>
        <span class="title-thinking">
          <span class="dots"><span class="dot"></span><span class="dot"></span><span class="dot"></span></span>
        </span>
      </h2>
      <div id="eu-mileage-map" class="eu-mileage-map"></div>
    </div>
  </div>
  `;

  applyOverviewFlagsToDom();
  applyOverviewVisibilityToDom();

  if (allFiles.length){
    const h1  = document.getElementById('title-overview');
    const h2  = document.getElementById('title-latest-routes');
    const hEU = document.getElementById('title-eu-mileage');

    setTitleLoading(h1, true, 'Loading');
    setTitleLoading(h2, true, 'Loading');
    setTitleLoading(hEU, true, 'Loading');

if (!DISABLE_OVERVIEW_HEATMAPS) {
  buildOverviewHeatmap(allFiles).finally(() => setTitleLoading(h1, false));
  buildCountryMonthChart(allFiles);
  buildTempMonthChart(allFiles);
  buildWeatherMonthChart(allFiles);
} else {
  setTitleLoading(h1, false);
  document.getElementById('heatmap-host')?.insertAdjacentHTML(
    'beforeend',
    `<div style="color:#666;font-size:12px;">(Overview heatmaps disabled)</div>`
  );
}

if (!DISABLE_EU_MILEAGE_MAP) {
  buildEUMileageMap(allFiles).finally(() => setTitleLoading(hEU, false));
} else {
  setTitleLoading(hEU, false);
  document.getElementById('eu-mileage-map')?.insertAdjacentHTML(
    'beforeend',
    `<div style="padding:10px;color:#666;font-size:12px;">(EU mileage map disabled)</div>`
  );
}
    
    // Latest routes
    buildLatestRoutePreviews(allFiles).finally(() => setTitleLoading(h2, false));

// 🔹 Test groups (between Latest routes & overview)
buildTestGroupsSection(allFiles).then(() => buildDetailedAnalysisLinksSection());
  }
}

async function fetchReportBlobs() {
  if (!BASE_URL) throw new Error('Configure the Azure session container.');
  const blobs = [];
  let marker = '';
  do {
    const url = `${BASE_URL}?restype=container&comp=list&include=metadata&${SAS_TOKEN}` +
      (marker ? `&marker=${encodeURIComponent(marker)}` : '');
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) throw new Error(`Azure list failed: HTTP ${response.status}`);
    const doc = new DOMParser().parseFromString(await response.text(), 'application/xml');
    if (doc.querySelector('parsererror')) throw new Error('Invalid Azure blob listing');
    for (const b of doc.getElementsByTagName('Blob')) {
      const name = b.getElementsByTagName('Name')[0]?.textContent || '';
      const lm = b.getElementsByTagName('Last-Modified')[0]?.textContent;
      const metadata = b.getElementsByTagName('Metadata')[0];
      const role = metadata?.getElementsByTagName('role')[0]?.textContent;
      const start = Number(metadata?.getElementsByTagName('startms')[0]?.textContent);
      const end = Number(metadata?.getElementsByTagName('endms')[0]?.textContent);
      blobs.push({ name, lastModifiedMs: Date.parse(lm) || 0, role, start, end });
    }
    marker = doc.getElementsByTagName('NextMarker')[0]?.textContent || '';
  } while (marker);
  return blobs;
}

function listBlobs() {
  fetchReportBlobs().then(blobs => {

      blobMeta.clear();
      driveIndex.clear();
      blobs.forEach(b => {
        blobMeta.set(b.name, b.lastModifiedMs);
        if (b.name.endsWith('_drive.json') && (b.role === 'Master' || b.role === 'Slave') &&
            Number.isFinite(b.start) && Number.isFinite(b.end) && b.start <= b.end) {
          driveIndex.set(b.name.replace(/_drive\.json$/, '.xlsx'), b);
        }
      });

      const xlsxAll = blobs.filter(b => b.name.toLowerCase().endsWith('.xlsx'));
      if (xlsxAll.length === 0) {
        showError('No .xlsx files found.');
        return;
      }

      let xlsx = filterBlobsByAge(xlsxAll, currentSessionAgeFilter);

      xlsx.sort((a, b) => {
        const ta = getSessionTimestampMs(a);
        const tb = getSessionTimestampMs(b);
        if (tb !== ta) return tb - ta;

        const la = a.lastModifiedMs || 0;
        const lb = b.lastModifiedMs || 0;
        if (lb !== la) return lb - la;

        return b.name.localeCompare(a.name);
      });

      const xlsxNamesAfterAge = xlsx.map(b => b.name);
      const searchText = currentSessionTextFilter.trim();

      const proceedWithNames = (xlsxNames) => {
if (xlsxNames.length === 0) {
  allFiles = [];
  buildSidebar([]);

  renderOverview();
  hideGlobalLoading();
  endInitialLoading();

  const routesGrid = document.getElementById('routes-grid');
  if (routesGrid) {
    routesGrid.innerHTML = `
      <div class="error">
        No sessions found for the selected filters.
      </div>
    `;
  }

  const titleLatest = document.getElementById('title-latest-routes');
  if (titleLatest) {
    setTitleLoading(titleLatest, false);
    titleLatest.textContent = 'Latest tests';
  }

  const testGroupsWrap = document.getElementById('test-groups-wrap');
  if (testGroupsWrap) {
    testGroupsWrap.remove();
  }

  return;
}

        allFiles = xlsxNames;
        buildSidebar(xlsxNames);

        const wanted = getSessionFromUrlHash();
        const hasWanted = wanted && xlsxNames.includes(wanted);

        initGlobalProgress(xlsxNames.length);

        return preloadSummariesSequentially(xlsxNames)
.then(() => {
  if (hasWanted) {
    hideGlobalLoading();
    endInitialLoading();
    loadFile(wanted);
    return;
  }

  // Rebuild the overview page first if we are coming from a session/group view
  renderOverview();

  const h1  = document.getElementById('title-overview');
  const h2  = document.getElementById('title-latest-routes');
  const hEU = document.getElementById('title-eu-mileage');

  setTitleLoading(h1, true, 'Loading');
  setTitleLoading(h2, true, 'Loading');
  setTitleLoading(hEU, true, 'Loading');

  endInitialLoading();
  applyOverviewFlagsToDom();
  applyOverviewVisibilityToDom();

  const tasks = [];

            if (!DISABLE_OVERVIEW_HEATMAPS) {
              tasks.push(
                buildOverviewHeatmap(xlsxNames).finally(() => setTitleLoading(h1, false)),
                buildCountryMonthChart(xlsxNames),
                buildTempMonthChart(xlsxNames),
                buildWeatherMonthChart(xlsxNames)
              );
            } else {
              setTitleLoading(h1, false);
              document.getElementById('heatmap-host')?.insertAdjacentHTML(
                'beforeend',
                `<div style="color:#666;font-size:12px;">(Overview heatmaps disabled)</div>`
              );
            }

            if (!DISABLE_EU_MILEAGE_MAP) {
              tasks.push(
                buildEUMileageMap(xlsxNames).finally(() => setTitleLoading(hEU, false))
              );
            } else {
              setTitleLoading(hEU, false);
              document.getElementById('eu-mileage-map')?.insertAdjacentHTML(
                'beforeend',
                `<div style="padding:10px;color:#666;font-size:12px;">(EU mileage map disabled)</div>`
              );
            }

tasks.push(
  buildLatestRoutePreviews(xlsxNames).finally(() => setTitleLoading(h2, false)),
  buildTestGroupsSection(xlsxNames).then(() => buildDetailedAnalysisLinksSection())
);

            return Promise.all(tasks).then(() => {
              hideGlobalLoading();
              setTimeout(hideGlobalLoading, 800);
            });
          });
      };

      if (!searchText) {
        setSessionTextFilterSearching(false);
        return proceedWithNames(xlsxNamesAfterAge);
      }

      setGlobalLoading('Applying filter…', 0);
      setSessionTextFilterSearching(true);

      return filterFilesByTestDetailsText(xlsxNamesAfterAge, searchText)
        .then(filteredNames => proceedWithNames(filteredNames))
        .finally(() => {
          setSessionTextFilterSearching(false);
        });
    })
    .catch(err => {
      console.error(err);
      showError(`Failed to list blobs: ${err.message || err}`);
    });
}         // <-- closes function listBlobs

