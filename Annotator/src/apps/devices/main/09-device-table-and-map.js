    function selectDevice(deviceId, panToMarker = false) {
      selectedDeviceId = deviceId;

      document.querySelectorAll('#device-table tbody tr').forEach(tr => {
        tr.classList.toggle('selected', tr.dataset.deviceId === deviceId);
      });

      const marker = markersByDevice.get(deviceId);
      if (marker && panToMarker) {
        map.setView(marker.getLatLng(), Math.max(map.getZoom(), 13));
        marker.openPopup();
      }
    }

    function renderDeviceTable(records, deviceNames) {
      const tbody = document.querySelector('#device-table tbody');
      const summary = document.getElementById('device-summary');
      tbody.innerHTML = '';

      const sorted = [...records].sort((a, b) => getEffectiveSeenTime(b) - getEffectiveSeenTime(a));
      const counts = { Active: 0, Recent: 0, Offline: 0, 'No GPS': 0 };

      for (const record of sorted) {
        const friendlyName = deviceNames.get(record.deviceId) || 'Unregistered device';
        const status = getDeviceStatus(record);
        counts[status.label] = (counts[status.label] || 0) + 1;

        const tr = document.createElement('tr');
        tr.dataset.deviceId = record.deviceId;
        if (selectedDeviceId === record.deviceId) tr.classList.add('selected');

        const values = [
          friendlyName,
          null,
          formatAge(getEffectiveSeenTime(record)),
          [record.city, record.country].filter(Boolean).join(' / ') || '—',
          record.testPurpose || '—',
          record.participants || '—'
        ];

        values.forEach((value, index) => {
          const td = document.createElement('td');
          if (index === 1) {
            const pill = document.createElement('span');
            pill.className = `status-pill ${status.className}`;
            pill.textContent = status.label;
            td.appendChild(pill);
          } else {
            td.textContent = value;
            if (index === 0) td.style.fontWeight = '700';
            if (value === '—') td.classList.add('muted');
          }
          tr.appendChild(td);
        });

        tr.title = `${friendlyName}\nLast seen: ${formatDateTime(getEffectiveSeenTime(record))}`;
        tr.addEventListener('click', () => selectDevice(record.deviceId, true));
        tbody.appendChild(tr);
      }

      summary.textContent =
        `Devices: ${sorted.length} · Active: ${counts.Active} · Recent: ${counts.Recent} · Offline: ${counts.Offline}`;
    }

    function renderDevices(records, deviceNames) {
      markerLayer.clearLayers();
      markersByDevice.clear();
      const bounds = [];

      for (const record of records) {
        const friendlyName = deviceNames.get(record.deviceId) || 'Unregistered device';
        const status = getDeviceStatus(record);
        const locationText = [record.city, record.country].filter(Boolean).join(' / ') || 'Unknown';
        let marker;

        // Show the complete route only for ACTIVE sessions.
        // This uses every valid GPS coordinate from the Sampling sheet.
        const fullRouteLatLngs = (record.fullTrace || [])
          .filter(p => isValidCoordinate(p.lat, p.lon))
          .map(p => [p.lat, p.lon]);

        if (status.label === 'Active' && fullRouteLatLngs.length >= 2) {
          // White halo under the route improves contrast against the map.
          L.polyline(fullRouteLatLngs, {
            color: '#ffffff',
            weight: 6,
            opacity: 0.55,
            lineCap: 'round',
            lineJoin: 'round',
            interactive: false
          }).addTo(markerLayer);

          // Main route: darker and more opaque than before.
          L.polyline(fullRouteLatLngs, {
            color: '#6f7680',
            weight: 3,
            opacity: 0.80,
            lineCap: 'round',
            lineJoin: 'round',
            interactive: false
          }).addTo(markerLayer);
        }

        if (status.label === 'Active') {
          const traceLatLngs = (record.trace || [])
            .filter(p => isValidCoordinate(p.lat, p.lon))
            .map(p => [p.lat, p.lon]);

          if (traceLatLngs.length >= 2) {
            L.polyline(traceLatLngs, {
              weight: 5, opacity: 0.65, lineCap: 'round', lineJoin: 'round'
            }).addTo(markerLayer);

            traceLatLngs.slice(0, -1).forEach((ll, index) => {
              const opacity = 0.18 + 0.55 * ((index + 1) / traceLatLngs.length);
              L.circleMarker(ll, { radius: 3, weight: 0, fillOpacity: opacity }).addTo(markerLayer);
            });
          }

          const bearing = getTraceBearing(record.trace || []);
          const arrowIcon = L.divIcon({
            className: '',
            html: `<div class="active-direction-marker"><div class="active-direction-arrow" style="transform:rotate(${bearing}deg)"></div></div>`,
            iconSize: [34, 34],
            iconAnchor: [17, 17]
          });
          marker = L.marker([record.lat, record.lon], { icon: arrowIcon, zIndexOffset: 1000 });
        } else {
          marker = L.marker([record.lat, record.lon]);
        }

        marker.bindTooltip(escapeHtml(friendlyName), {
          permanent: true, direction: 'top', offset: [0, -10], className: 'device-label', interactive: true
        });

        const streetViewUrl = buildStreetViewUrl(record.lat, record.lon);
        const streetViewOpenUrl = buildStreetViewOpenUrl(record.lat, record.lon);
        const testSessionUrl = 'Annotator_reports_viewer.html#session=' + encodeURIComponent(record.filename);

        marker.bindPopup(`
          <div class="device-popup">
            <strong>${escapeHtml(friendlyName)}</strong><br>
            Status: ${escapeHtml(status.label)}<br>
            Location: ${escapeHtml(locationText)}<br>
            Test purpose: ${escapeHtml(record.testPurpose || 'Unknown')}<br>
            Participants: ${escapeHtml(record.participants || 'Unknown')}<br>
            Total test time: ${escapeHtml(record.totalTestTime || 'Unknown')}<br>
            Total test distance: ${escapeHtml(record.totalTestDistance || 'Unknown')}<br>
            Position: ${record.lat.toFixed(6)}, ${record.lon.toFixed(6)}<br>
            GPS time: ${escapeHtml(formatDateTime(getEffectiveSeenTime(record)))}<br>
            <a href="${escapeHtml(testSessionUrl)}" target="_blank" rel="noopener noreferrer">Open test session</a>
            <div class="streetview-wrap">
              <div class="streetview-title">Street View</div>
              <iframe
                class="streetview-frame"
                src="${escapeHtml(streetViewUrl)}"
                loading="lazy"
                referrerpolicy="no-referrer-when-downgrade"
                title="Street View at ${escapeHtml(friendlyName)}">
              </iframe>
              <a class="streetview-link" href="${escapeHtml(streetViewOpenUrl)}" target="_blank" rel="noopener noreferrer">Open Street View</a>
            </div>
          </div>
        `, { maxWidth: 380, minWidth: 320 });

        marker.on('click', () => selectDevice(record.deviceId, false));
        marker.on('tooltipopen', (e) => {
          const tooltipEl = e.tooltip.getElement();
          if (!tooltipEl) return;
          tooltipEl.style.cursor = 'pointer';
          tooltipEl.addEventListener('click', (ev) => {
            ev.stopPropagation();
            marker.openPopup();
            selectDevice(record.deviceId, false);
          });
        });
        marker.addTo(markerLayer);
        markersByDevice.set(record.deviceId, marker);
        bounds.push([record.lat, record.lon]);
      }

      renderDeviceTable(records, deviceNames);

      if (firstSuccessfulRender && bounds.length) {
        if (bounds.length === 1) map.setView(bounds[0], 13);
        else map.fitBounds(bounds, { padding: [40, 40], maxZoom: 14 });
        firstSuccessfulRender = false;
      }

      setTimeout(() => map.invalidateSize(), 0);
    }

    // ==========================================================
    // REFRESH LOOP
    // ==========================================================

