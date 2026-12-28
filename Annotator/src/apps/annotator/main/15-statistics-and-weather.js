    function updateStreetTable() {
      const roadDistancesFromSampling = buildDistanceSummaryFromSampling('roadType');

      let html = `
    <tr>
      <th>Road type</th>
      <th>Distance (km)</th>
      <th>Distance (%)</th>
      <th>No of issues</th>
    </tr>`;

      const roadTypesToShow = Object.keys(roadDistancesFromSampling);

      if (roadTypesToShow.length === 0) {
        html += `<tr><td colspan="4">&nbsp;</td></tr>`;
        streetTbl.innerHTML = html;
        return;
      }

      roadTypesToShow.forEach(rt => {
        const meters = roadDistancesFromSampling[rt] || 0;
        const km = (meters / 1000).toFixed(1);
        const pct = totalDist > 0
          ? ((meters / totalDist) * 100).toFixed(1)
          : '0.0';
        const count = roadRedCounts[rt] || 0;

        html += `
      <tr>
        <td>${rt}</td>
        <td>${km}</td>
        <td>${pct}%</td>
        <td>${count}</td>
      </tr>`;
      });

      streetTbl.innerHTML = html;
    }

    function formatAzureOffsetForStats(offsetMs) {
      if (offsetMs == null) return 'Not measured';

      const seconds = (offsetMs / 1000).toFixed(2);
      const sign = offsetMs > 0 ? '+' : '';
      let dir;

      if (offsetMs > 0) dir = 'device ahead of Azure';
      else if (offsetMs < 0) dir = 'device behind Azure';
      else dir = 'in sync with Azure';

      return `${sign}${seconds} s (${dir})`;
    }

    function getPlatformName() {
      const ua = navigator.userAgent || '';
      const platform = navigator.platform || '';

      if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS';
      if (/Android/i.test(ua)) return 'Android';
      if (/Win/i.test(platform)) return 'Windows';
      if (/Mac/i.test(platform)) return 'macOS';
      if (/Linux/i.test(platform)) return 'Linux';

      return 'Unknown';
    }

    function getPersistentDeviceId() {
      const storageKey = 'annotatorDeviceId';

      try {
        // A device supplied in the URL always has highest priority.
        // Example: Annotator.html?device=%231%20Tiger  ->  #1 Tiger
        const params = new URLSearchParams(window.location.search);
        const deviceFromUrl = (params.get('device') || '').trim();

        if (deviceFromUrl) {
          // Keep the friendly name readable, but avoid accidental control characters
          // and unreasonably long values in reports.
          const normalizedDeviceId = deviceFromUrl
            .replace(/[\u0000-\u001F\u007F]/g, '')
            .slice(0, 80)
            .trim();

          if (normalizedDeviceId) {
            localStorage.setItem(storageKey, normalizedDeviceId);
            console.log('Device ID provisioned from URL:', normalizedDeviceId);
            return normalizedDeviceId;
          }
        }

        // Otherwise reuse the ID previously provisioned for this origin.
        const storedDeviceId = (localStorage.getItem(storageKey) || '').trim();
        if (storedDeviceId) {
          return storedDeviceId;
        }

        // Never silently generate a new identity. This makes missing/cleared
        // storage visible instead of making one physical tablet appear as a new device.
        return 'Device not registered';
      } catch (err) {
        console.warn('Could not read/write persistent Device ID:', err);
        return 'Device ID unavailable';
      }
    }

    function escapeHtmlText(value) {
      return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function getBrowserNameVersion() {
      const ua = navigator.userAgent || '';
      let m;

      if ((m = ua.match(/Edg\/(\d+(\.\d+)?)/))) return `Edge ${m[1]}`;
      if ((m = ua.match(/OPR\/(\d+(\.\d+)?)/))) return `Opera ${m[1]}`;
      if ((m = ua.match(/CriOS\/(\d+(\.\d+)?)/))) return `Chrome iOS ${m[1]}`;
      if ((m = ua.match(/FxiOS\/(\d+(\.\d+)?)/))) return `Firefox iOS ${m[1]}`;
      if ((m = ua.match(/Chrome\/(\d+(\.\d+)?)/)) && !/Edg|OPR/.test(ua)) return `Chrome ${m[1]}`;
      if ((m = ua.match(/Firefox\/(\d+(\.\d+)?)/))) return `Firefox ${m[1]}`;
      if ((m = ua.match(/Version\/(\d+(\.\d+)?).*Safari/)) && !/Chrome|CriOS|FxiOS|Edg|OPR/.test(ua)) return `Safari ${m[1]}`;

      return 'Unknown';
    }

    function updateStatsTable() {
      const totalMs = (startTime && lastPos) ? (lastPos.ts - startTime) : 0;
      const timeStr = totalMs > 0
        ? new Date(totalMs).toISOString().substring(11, 19)
        : '00:00:00';

      const km = (totalDist / 1000).toFixed(1);
      const hrs = totalMs / 3_600_000;
      const meanSpd = hrs > 0 ? ((totalDist / 1000) / hrs).toFixed(1) : '—';

      const citiesList = Array.from(citySet).join(' - ') || '—';

      const countryDistancesFromSampling = buildDistanceSummaryFromSampling('country');
      const countriesList = Object.keys(countryDistancesFromSampling).join(' - ') || '—';

      const clockOffsetText = formatAzureOffsetForStats(azureClockOffsetMs);
      const deviceIdText = escapeHtmlText(getPersistentDeviceId());
      const platformText = getPlatformName();
      const browserText = getBrowserNameVersion();

      const showKpiButtonsChecked = document.getElementById('showButtons')?.checked;
      const buttonSetupText = showKpiButtonsChecked
        ? (Array.from(usedButtonSetups).join(' - ') || '—')
        : '';

      document.getElementById('statsTable').innerHTML = `
    <tr><th>Metric</th><th>Value</th></tr>
    <tr><td>Total test time</td><td>${timeStr}</td></tr>
    <tr><td>Device clock offset vs Azure</td><td>${clockOffsetText}</td></tr>
    <tr><td>Device battery at session start</td><td>${batteryStartText}</td></tr>
    <tr><td>Device battery at session end</td><td>${batteryEndText}</td></tr>
    <tr><td>Device ID</td><td>${deviceIdText}</td></tr>
    <tr><td>Device platform</td><td>${platformText}</td></tr>
    <tr><td>Device browser</td><td>${browserText}</td></tr>
    <tr><td>Button setups used</td><td>${buttonSetupText}</td></tr>
    <tr><td>Total test distance</td><td>${km} km</td></tr>
    <tr><td>Max speed</td><td>${maxSpeed.toFixed(1)} km/h</td></tr>
    <tr><td>Mean speed</td><td>${meanSpd} km/h</td></tr>
    <tr><td>Speed limit changes</td><td>${limitChanges}</td></tr>
    <tr><td>Roundabouts</td><td>${roundaboutCount}</td></tr>
    <tr><td>Traffic-light junctions</td><td>${trafficLightCount}</td></tr>
    <tr><td>Bridges</td><td>${bridgeCount}</td></tr>
    <tr><td>Tunnels</td><td>${tunnelCount}</td></tr>
    <tr><td>Cities</td><td>${citiesList}</td></tr>
    <tr><td>Countries</td><td>${countriesList}</td></tr>`;
    }

    function resetDistance() { totalDist = 0; lastPos = null; positions = []; roadTypes.clear(); distEl.textContent = 'Distance: 0.0 km'; speedEl.textContent = 'Speed: N/A'; roadTypeEl.textContent = 'Road type: N/A'; timeData = []; distData = []; speedData = []; trackLine.setLatLngs([]); map.setView([0, 0], 2); updateStreetTable(); updateCountTable(); }
    function saveAndPrint() {
      const btn = event.currentTarget;
      btn.disabled = true;

      const orig = btn.textContent;
      btn.innerHTML = '<span class="spinner"></span> Generating…';

      // Removed: logButton('Save report to PDF', false);

      // Give the spinner a brief moment to show, then print
      setTimeout(() => {
        window.print();
        btn.disabled = false;
        btn.textContent = orig;
      }, 500);
    }
    function setGpsStatus(message) {
      const status = document.getElementById('gpsStatus');
      if (status.textContent !== message) status.textContent = message;
    }

    function updateGpsFixDetails(now) {
      if (!lastPos) return;
      const age = Math.max(0, Math.floor((now - lastPos.ts) / 1000));
      const accuracy = Number.isFinite(lastPos.accuracy) ? ` · Accuracy ±${Math.round(lastPos.accuracy)} m` : '';
      const details = document.getElementById('gpsFixDetails');
      details.textContent = `Last GPS fix: ${age} s ago${accuracy}`;
      details.hidden = false;
    }

    function showError(error) {
      const message = error.code === 1 ? 'GPS permission denied. Allow location access in your browser and reload.'
        : error.code === 2 ? 'GPS position unavailable. Check your device location settings.'
        : error.code === 3 ? 'GPS timed out. Still waiting for a location fix…'
        : error.message;
      setGpsStatus(message);
      speedEl.textContent = 'Speed: N/A';
    }
    function getWeather(city) {
      fetch(`https://api.weatherapi.com/v1/current.json?key=${encodeURIComponent(window.AnnotatorConfig.weatherApiKey)}&q=${encodeURIComponent(city)}`)
      .then(r => r.json()).then(d => { const iconPath = d.current.condition.icon || ''; const iconUrl = iconPath.startsWith('//') ? 'https:' + iconPath : iconPath; iconEl.src = iconUrl; iconEl.alt = d.current.condition.text || 'weather'; tempEl.textContent = `Temp: ${d.current.temp_c}°C`; }).catch(err => { tempEl.textContent = 'Temp: N/A'; console.error('Weather error', err); });
    }

