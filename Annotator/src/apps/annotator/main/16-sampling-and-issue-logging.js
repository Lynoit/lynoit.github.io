    function recordSample(issueText = '', dt = new Date()) {
      if (!lastPos) return;

      const rowNo = samplingTable.length + 1;
      const timestamp = formatLocalTimestamp(dt);
      const latitude = lastPos.lat;
      const longitude = lastPos.lon;
      const distanceKm = (totalDist / 1000).toFixed(3);
      const speed = lastSpeedKmh.toFixed(1);
      const maxSpd = maxSpeed.toFixed(1);
      const legalSpd = currentLegalSpeed != null ? currentLegalSpeed : '';
      const hereLegalSpd = currentHereLegalSpeed != null ? currentHereLegalSpeed : '';
      const hereRoadType = currentHereRoadType || '';

      const toggleSnapshot = {};
      toggleDefs.forEach(def => {
        if (def.kind === 'tri') {
          const fallback = def.states?.[0] || 'Not tested';
          toggleSnapshot[def.signal] = toggleState[def.signal] ?? fallback;
        } else {
          toggleSnapshot[def.signal] = toggleState[def.signal] ?? def.offValue;
        }
      });

      samplingTable.push({
        no: rowNo,
        timestamp,
        gpsTimestampMs: lastPos.ts,
        lat: latitude,
        lon: longitude,
        distance: distanceKm,
        speed: speed,
        maxspeed: maxSpd,
        legalSpeed: legalSpd,
        hereLegalSpeed: hereLegalSpd,
        roadType: currentRoadType || 'Unknown',
        hereRoadType,
        fusedRoadType: currentRoadCategory || 'Unknown',
        country: lastCountry || 'Unknown',
        issue: issueText || '',
        toggles: toggleSnapshot
      });
    }

    function buildDistanceSummaryFromSampling(key) {
      const out = {};

      if (!Array.isArray(samplingTable) || samplingTable.length < 2) {
        return out;
      }

      let prevDistKm = Number(samplingTable[0].distance);
      let prevValue = samplingTable[0][key] || 'Unknown';

      for (let i = 1; i < samplingTable.length; i++) {
        const row = samplingTable[i];
        const currDistKm = Number(row.distance);
        const currValue = row[key] || 'Unknown';

        if (Number.isFinite(prevDistKm) && Number.isFinite(currDistKm)) {
          const deltaKm = Math.max(0, currDistKm - prevDistKm);

          // Attribute the segment to the value active at the START of the segment
          const bucket = prevValue || 'Unknown';
          out[bucket] = (out[bucket] || 0) + deltaKm * 1000; // store meters
        }

        prevDistKm = currDistKm;
        prevValue = currValue;
      }

      return out;
    }

    function logButton(name, isRed) {
      if (sessionRole === 'Slave' || sessionEnded) return;
      // ① Timestamp
      const dt = new Date();
      const date = dt.toLocaleDateString();
      const time = dt.toLocaleTimeString();

      // ② Phase & weather
      const fullPhase = document.getElementById('dayPhase').textContent;
      const phase = fullPhase.split(': ')[1] || fullPhase;
      const condition = iconEl.alt || 'Unknown';

      // ③ Location (lat/lon text from sidebar)
      const [lat, lon] = locEl.innerHTML
        .split('<br>')
        .map(l => l.split(': ')[1]);

      // ④ Distance, speed, road type, country
      const dist = (totalDist / 1000).toFixed(1);
      const spd = speedEl.textContent.split(' ')[1];
      const rt = roadTypeEl.textContent.split(': ')[1];
      const country = lastCountry || 'Unknown';

      // ⑤ Comment (apply corrections just once)
      let comment = document.getElementById('textBox').value;
      comment = applyCorrections(comment);


      // ⑦ Push into the log array as an OBJECT (not raw array anymore)
      const row = {
        issue: name,
        date,
        time,
        phase,
        temp: tempEl.textContent,
        condition,
        lat,
        lon,
        dist,
        speed: spd,
        roadType: rt,
        comment,
        isRed: !!isRed,
        country
      };
      logTable.push(row);
      checkUploadEligibility();

      try { playSuccess(isRed ? 'red' : 'normal'); } catch (e) { }

      // still record a sampling row with the issue text
      recordSample(name);
      //recordSample('');

      // ⑧ Map marker for this issue (numbered)
      const issueNumber = logTable.length;
      let marker = null;
      if (map && Number.isFinite(+lat) && Number.isFinite(+lon)) {
        try {
          marker = L.marker([+lat, +lon], {
            icon: L.divIcon({
              className: 'issue-label',
              html: `<strong>${issueNumber}</strong>`
            })
          }).addTo(map);
        } catch (error) {
          showMapUnavailable(error);
        }
      }
      issueMarkers.push(marker);

      // ⑨ Recompute KPI counts from the whole log (so deletions will also work)
      recomputeAggregatesFromLog();
      updateStreetTable();
      updateCountryTable();
      updateWeatherTable();
      updatePhaseTable();
      updateCountTable();

      // ⑩ Refresh tables
      displayLogTable();        // renders Issue list only

      markDirty();
      triggerImmediateUploadOnNewIssue();

      // ⑪ Clear the textbox
      document.getElementById('textBox').value = '';
    }

    function displayLogTable() {
      let mainHtml = `
    <table id="logTable">
      <tr>
        <th>No.</th>
        <th>Issue</th>
        <th>Date</th>
        <th>Time</th>
        <th>Phase</th>
        <th>Temp</th>
        <th>Weather</th>
        <th>Lat</th>
        <th>Lon</th>
        <th>Distance (km)</th>
        <th>Speed (km/h)</th>
        <th>Road</th>
        <th>Comment</th>
        <th data-export="no">Remove</th>
      </tr>`;

      for (let i = logTable.length - 1; i >= 0; i--) {
        const row = logTable[i];
        const hasComment = !!(row.comment && row.comment.trim());

        mainHtml += `
      <tr data-log-index="${i}">
        <td>${i + 1}</td>
        <td>${row.issue ?? '—'}</td>
        <td>${row.date ?? '—'}</td>
        <td>${row.time ?? '—'}</td>
        <td>${row.phase ?? '—'}</td>
        <td>${row.temp ?? '—'}</td>
        <td>${row.condition ?? '—'}</td>
        <td>${row.lat ?? '—'}</td>
        <td>${row.lon ?? '—'}</td>
        <td>${row.dist ?? '—'}</td>
        <td>${row.speed ?? '—'}</td>
        <td>${row.roadType ?? '—'}</td>

        <td class="commentCell ${hasComment ? '' : 'empty'}" contenteditable="true">
          ${hasComment ? row.comment : ''}
        </td>

        <td data-export="no">
          <button type="button"
                  class="bigButton redButton"
                  style="min-width:0;padding:2px 6px;font-size:11px;"
                  onclick="deleteIssue(${i})">
            ✕
          </button>
        </td>
      </tr>`;
      }

      mainHtml += `</table>`;
      document.getElementById('logTableContainer').innerHTML = mainHtml;

      attachCommentEditHandlers();
    }

    function attachCommentEditHandlers() {
      const container = document.getElementById('logTableContainer');
      if (!container) return;

      const cells = container.querySelectorAll('.commentCell');
      cells.forEach(cell => {
        cell.addEventListener('blur', onCommentCellBlur);
      });
    }

    function onCommentCellBlur(e) {
      const cell = e.target;
      const rowEl = cell.closest('tr');
      if (!rowEl) return;

      const index = Number(rowEl.dataset.logIndex);
      if (!Number.isInteger(index) || !logTable[index]) return;

      // Normalize text
      const newText = cell.textContent.replace(/\s+/g, ' ').trim();

      // Update model
      logTable[index].comment = newText;

      // Toggle placeholder style
      if (newText) {
        cell.classList.remove('empty');
      } else {
        cell.classList.add('empty');
      }

      if (typeof markDirty === 'function') {
        markDirty();
      }
    }

    function recomputeAggregatesFromLog() {
      // Reset all per-issue counters
      redCounts = {};
      roadRedCounts = {};
      countryRedCounts = {};
      weatherRedCounts = {};
      phaseRedCounts = {};

      logTable.forEach(row => {
        if (!row || !row.isRed) return;

        const issue = row.issue;
        const rt = row.roadType || 'Unknown';
        const country = row.country || 'Unknown';
        const cond = row.condition || 'Unknown';
        const phase = row.phase || 'Unknown';

        redCounts[issue] = (redCounts[issue] || 0) + 1;
        roadRedCounts[rt] = (roadRedCounts[rt] || 0) + 1;
        countryRedCounts[country] = (countryRedCounts[country] || 0) + 1;
        weatherRedCounts[cond] = (weatherRedCounts[cond] || 0) + 1;
        phaseRedCounts[phase] = (phaseRedCounts[phase] || 0) + 1;
      });
    }

    function deleteIssue(index) {
      if (index < 0 || index >= logTable.length) return;

      const row = logTable[index];
      const label =
        row && row.issue
          ? `#${index + 1} – "${row.issue}"`
          : `issue #${index + 1}`;

      if (!confirm(`Remove ${label}?`)) return;

      // 1) Remove from log
      logTable.splice(index, 1);

      // 2) Remove matching marker if present
      const [removedMarker] = issueMarkers.splice(index, 1);
      if (removedMarker) {
        try {
          map.removeLayer(removedMarker);
        } catch (e) {
          console.warn('Failed to remove marker', e);
        }
      }

      // 3) Re-number marker labels so they match the new indices
      issueMarkers.forEach((marker, i) => {
        marker?.setIcon(L.divIcon({
          className: 'issue-label',
          html: `<strong>${i + 1}</strong>`
        }));
      });

      // 4) Recompute counts and refresh KPI tables
      recomputeAggregatesFromLog();
      updateCountTable();
      updateStreetTable();
      updateCountryTable();
      updateWeatherTable();
      updatePhaseTable();

      // 5) Refresh UI tables
      displayLogTable();

      checkUploadEligibility();
      markDirty();
    }

    function updateCountTable() { let html = '<tr><th>Issue</th><th>Total No of events</th><th>Events per 1000 km</th></tr>'; const km = totalDist / 1000; for (let issue in redCounts) { const c = redCounts[issue]; const per = km > 0 ? ((c / km) * 1000).toFixed(1) : '—'; html += `<tr><td>${issue}</td><td>${c}</td><td>${per}</td></tr>`; } countTbl.innerHTML = html; }

