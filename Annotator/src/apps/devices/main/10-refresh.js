    async function refresh() {
      hideAutoMapProgress();
      if (refreshInProgress) return;
      refreshInProgress = true;
      const generation = ++refreshGeneration;

      const refreshButton = document.getElementById('refresh-now');
      if (refreshButton) {
        refreshButton.disabled = true;
        refreshButton.textContent = 'Refreshing…';
      }

      try {
        setStatus('Scanning Azure…');

        const [deviceNames, blobs] = await Promise.all([
          loadDeviceMapping(),
          listAzureBlobs()
        ]);

        // Automatic_Device_Mapping.csv remains an Azure-managed cache.
        const autoMappingCacheBlob = blobs.find(b => b.name === AUTO_MAPPING_CSV_BLOB) || null;
        // Start the tiny cache download immediately while the Excel files are being read.
        const cachedAutomaticMappingPromise = loadAutomaticMappingFromAzure(autoMappingCacheBlob);

        const cutoffMs = getAgeCutoffMs();
        const recentExcel = blobs
          .filter(b => /\.xlsx$/i.test(b.name))
          .filter(b => getSessionTimestampMs(b) >= cutoffMs)
          .sort((a, b) => getSessionTimestampMs(b) - getSessionTimestampMs(a));

        if (!recentExcel.length) {
          markerLayer.clearLayers();
          markersByDevice.clear();
          document.querySelector('#device-table tbody').innerHTML = '';
          document.getElementById('device-summary').textContent = 'No devices found for the selected period.';
          hideReadProgress();
          setStatus(`No Excel sessions found from the latest ${getAgeFilterLabel()}.`);
          return;
        }

        const results = [];
        const CONCURRENCY = 4;
        let nextIndex = 0;
        let completedCount = 0;
        setReadProgress(0, recentExcel.length);

        async function worker() {
          while (true) {
            const index = nextIndex++;
            if (index >= recentExcel.length) break;

            const blob = recentExcel[index];
            try {
              const info = await readWorkbookInfo(blob);
              results.push(info);
            } catch (err) {
              console.warn('Workbook read failed:', blob.name, err);
            } finally {
              completedCount++;
              setReadProgress(completedCount, recentExcel.length);
            }
          }
        }

        await Promise.all(Array.from({ length: Math.min(CONCURRENCY, recentExcel.length) }, worker));

        hideReadProgress();

        const latestDevices = chooseLatestPerDevice(results);
        const cachedAutomaticMapping = await cachedAutomaticMappingPromise;

        const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        const baseStatusText = `${latestDevices.length} device(s) shown · ${recentExcel.length} Azure sessions checked · Updated ${now}`;

        // Manual Device_ID_mapping.csv always has priority over the automatic cache.
        applyAutomaticMapping(latestDevices, deviceNames, cachedAutomaticMapping, baseStatusText);

        // Only rebuild the expensive one-month mapping when the Azure cache is
        // missing or more than 24 hours behind the newest Excel blob. The page
        // is already fully usable before this background phase begins.
        if (automaticMappingIsStale(blobs, autoMappingCacheBlob)) {
          void rebuildAutomaticDeviceMapping(
            blobs,
            results,
            latestDevices,
            deviceNames,
            generation,
            baseStatusText
          );
        }
      } catch (err) {
        hideReadProgress();
        console.error(err);
        setStatus(`Update failed: ${err.message || err}`, true);
      } finally {
        refreshInProgress = false;
        if (refreshButton) {
          refreshButton.disabled = false;
          refreshButton.textContent = 'Refresh now';
        }
      }
    }

    const ageFilterSelect = document.getElementById('age-filter');
    if (ageFilterSelect) {
      ageFilterSelect.value = DEFAULT_AGE_FILTER;
      currentAgeFilter = ageFilterSelect.value;
      ageFilterSelect.addEventListener('change', () => {
        currentAgeFilter = ageFilterSelect.value || DEFAULT_AGE_FILTER;
        refresh();
      });
    }

    document.getElementById('refresh-now')?.addEventListener('click', () => refresh());

    refresh();
    setInterval(refresh, REFRESH_INTERVAL_MS);
