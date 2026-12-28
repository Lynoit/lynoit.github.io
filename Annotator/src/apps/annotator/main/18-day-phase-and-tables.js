    function updateDayPhase(lat, lon) {
      fetch(`https://api.sunrise-sunset.org/json?lat=${lat}&lng=${lon}&formatted=0`)
        .then(r => r.json())
        .then(data => {
          const now = new Date();
          const dawn = new Date(data.results.civil_twilight_begin);
          const sunrise = new Date(data.results.sunrise);
          const sunset = new Date(data.results.sunset);
          const dusk = new Date(data.results.civil_twilight_end);

          let phase;
          if (now < dawn) {
            phase = 'Night';
          } else if (now < sunrise) {
            phase = 'Dawn';
          } else if (now < sunset) {
            phase = 'Daylight';
          } else if (now < dusk) {
            phase = 'Dusk';
          } else {
            phase = 'Night';
          }

          document.getElementById('dayPhase').textContent = `Phase: ${phase}`;
          handlePhaseForAutoIssue(phase);
        })
        .catch(err => console.error('Sun API error', err));
    }

    function updateWeatherTable() {
      let html = `
    <tr>
      <th>Condition</th>
      <th>Distance (km)</th>
      <th>Distance (%)</th>
      <th>No of issues</th>
    </tr>`;

      for (const cond in weatherDistances) {
        const meters = weatherDistances[cond] || 0;
        const km = (meters / 1000).toFixed(1);
        const pct = totalDist > 0
          ? ((meters / totalDist) * 100).toFixed(1)
          : '0.0';
        const count = weatherRedCounts[cond] || 0;

        html += `
      <tr>
        <td>${cond}</td>
        <td>${km}</td>
        <td>${pct}%</td>
        <td>${count}</td>
      </tr>`;
      }

      document.getElementById('weatherTable').innerHTML = html;
    }

    const tablesToUpload = [
      'logTable',
      'statsTable',
      'countTable',
      'streetTable',
      'metaTable',
      'countryTable',
      'weatherTable',
      'phaseTable'
    ];

    async function maybeUpdateTables() {
      const now = Date.now();

      if (now - lastTableUpdate > TABLE_THROTTLE) {
        displayLogTable();
        updateStatsTable();
        updateCountTable();
        updateToggleDistanceTable();
        updateStreetTable();
        updateCountryTable();
        updateWeatherTable();
        updatePhaseTable();
        lastTableUpdate = now;
      }

      if (uploadsEnabled && (now - lastUploadTime > UPLOAD_THROTTLE)) {
        runCloudUploads('throttled');
      }
    }

    function updatePhaseTable() {
      let html = `
    <tr>
      <th>Phase</th>
      <th>Distance (km)</th>
      <th>Distance (%)</th>
      <th>No of issues</th>
    </tr>`;

      for (const ph in phaseDistances) {
        const meters = phaseDistances[ph] || 0;
        const km = (meters / 1000).toFixed(1);
        const pct = totalDist > 0
          ? ((meters / totalDist) * 100).toFixed(1)
          : '0.0';
        const count = phaseRedCounts[ph] || 0;

        html += `
      <tr>
        <td>${ph}</td>
        <td>${km}</td>
        <td>${pct}%</td>
        <td>${count}</td>
      </tr>`;
      }

      document.getElementById('phaseTable').innerHTML = html;
    }

    function updateDateTime() {
      const now = new Date();
      document.getElementById('dateTime').textContent = now.toLocaleString();

      const todayStr = now.toISOString().slice(0, 10); // "YYYY-MM-DD"

      // If a new calendar day has started while the page is still open,
      // automatically end the old session so a new test will start next time.
      if (
        !sessionEnded &&                       // not already ended
        todayStr !== appStartDateStr &&        // date changed
        (totalDist > 0 || logTable.length > 0) // there *was* a test running
      ) {
        console.log('New day detected → auto-ending previous session');
        stopTesting(); // uses your existing shutdown + upload logic
      }
    }

    function tableToCSV(tableEl) {
      const rows = Array.from(tableEl.querySelectorAll('tr'));
      return rows
        .map(row => {
          const cells = Array.from(row.querySelectorAll('th,td'))
            .filter(cell => cell.dataset.export !== 'no');   // ⬅ skip Delete column
          return cells
            .map(cell => {
              // escape quotes, wrap in quotes
              const txt = cell.textContent.replace(/"/g, '""');
              return `"${txt}"`;
            })
            .join(',');
        })
        .join('\n');
    }

