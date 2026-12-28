    function showPosition(pos) {
      const { latitude: lat, longitude: lon, accuracy } = pos.coords;
      const ts = pos.timestamp;

      let segDist = 0;
      let acceptedForDistance = false;
      const prevAcceptedPos = lastAcceptedPos;
      const accuracyBad = accuracy != null && accuracy > 35;

      if (!startTime) startTime = ts;

      // Always store newest raw fix
      lastPos = { lat, lon, ts, accuracy };
      setGpsStatus(accuracyBad ? 'GPS active. Accuracy is too low to update distance.' : 'GPS active. Location is being recorded.');
      updateGpsFixDetails(Date.now());
      locEl.innerHTML = `Lat: ${lat}<br>Lon: ${lon}`;
      nudge(locEl);
      if (sessionRole === 'Slave' && !uploadsEnabled) checkUploadEligibility();

      // Only accumulate from previously accepted fix
      if (prevAcceptedPos) {
        const dt = (ts - prevAcceptedPos.ts) / 1000;
        const candidateDist = calculateDistance(
          prevAcceptedPos.lat, prevAcceptedPos.lon,
          lat, lon
        );
        const candidateSpeedKmh = dt > 0 ? (candidateDist / dt) * 3.6 : 0;

        const tinyJitter = candidateDist < 1;
        const speedBad = candidateSpeedKmh > 250;

        if (!accuracyBad && !tinyJitter && !speedBad) {
          segDist = candidateDist;
          acceptedForDistance = true;

          totalDist += segDist;
          accumulateToggleDistances(segDist);

          checkUploadEligibility();

          const phaseText =
            document.getElementById('dayPhase').textContent.split(': ')[1] || 'Unknown';
          phaseDistances[phaseText] = (phaseDistances[phaseText] || 0) + segDist;

          const condition = iconEl.alt || 'Unknown';
          weatherDistances[condition] = (weatherDistances[condition] || 0) + segDist;
        }

      }

      // initialize first accepted point, or advance accepted point after valid movement
      if ((!lastAcceptedPos && !accuracyBad) || acceptedForDistance) {
        lastAcceptedPos = { lat, lon, ts, accuracy };
      }

      posCount++;
      positions.push([lat, lon]);

      // Speed display: based on previous accepted point
      if (prevAcceptedPos && acceptedForDistance) {
        const dt = (ts - prevAcceptedPos.ts) / 1000;
        const speedKmh = dt > 0 ? (segDist / dt) * 3.6 : 0;

        lastSpeedKmh = speedKmh;

        if (speedKmh > 0) {
          topSpeeds.push(speedKmh);
          topSpeeds.sort((a, b) => b - a);
          if (topSpeeds.length > 10) topSpeeds.pop();

          maxSpeed = topSpeeds.length === 10
            ? topSpeeds[9]
            : topSpeeds[0];
        }

        speedEl.textContent = `Speed: ${speedKmh.toFixed(1)} km/h`;
      } else {
        lastSpeedKmh = 0;
        speedEl.textContent = 'Speed: 0.0 km/h';
      }

      // Distance display
      const displayDistance = totalDist < 1000 ? `${Math.floor(totalDist)} m` : `${(totalDist / 1000).toFixed(2)} km`;
      distEl.textContent = `Distance: ${displayDistance}`;
      distEl.classList.add('updated');
      setTimeout(() => distEl.classList.remove('updated'), 500);

      if (Date.now() - lastChartTs > 5000) {
        maybeUpdateTables();
        lastChartTs = Date.now();
      }

      if (map && trackLine) {
        try {
          updateGpsMap(lat, lon);
        } catch (err) {
          showMapUnavailable(err);
        }
      }

      if (sessionRole === 'Slave') return;
      if (acceptedForDistance) maybeLogTestStart();

      const now = Date.now();
      if (now - lastPhaseUpdate > PHASE_THROTTLE) {
        updateDayPhase(lat, lon);
        lastPhaseUpdate = now;
      }

      // OSM context lookup: throttled, cached, and stale-response safe
      if (shouldLookupOsm(lat, lon)) {
        updateOsmContext(lat, lon, ts).catch(err => {
          streetCityEl.textContent = 'OSM error: ' + err.message;
          console.error('OSM lookup error', err);
        });
      }

      // HERE speed-limit lookup
      if (shouldLookupHere(lat, lon)) {
        updateHereSpeedLimit(lat, lon, ts).catch(err => {
          console.warn('HERE speed-limit lookup error:', err);
        });
      }

      if (map2) {
        map2.setView([lat, lon], 20);
        currentPosMarker2.setLatLng([lat, lon]);
      }
    }

    function updateGpsMap(lat, lon) {
      // Distance marker
      const distKm = (totalDist / 1000).toFixed(2);
      const labelHtml = `<div class="distance-label">${distKm} km</div>`;

      if (!currentDistMarker) {
        currentDistMarker = L.marker([lat, lon], {
          icon: L.divIcon({
            className: '',
            html: labelHtml,
            iconSize: [0, 0],
            iconAnchor: [0, -10]
          })
        }).addTo(map);
      } else {
        currentDistMarker.setLatLng([lat, lon]);
        currentDistMarker.setIcon(L.divIcon({
          className: '',
          html: labelHtml,
          iconSize: [0, 0],
          iconAnchor: [0, -10]
        }));
      }

      // Map trace
      trackLine.addLatLng([lat, lon]);

      if (positions.length === 1) {
        map.setView([lat, lon], 15);
      } else if (posCount % 20 === 0) {
        map.fitBounds(trackLine.getBounds().pad(0.2));
      }
    }

    function calculateDistance(lat1, lon1, lat2, lon2) {
      const R = 6_371_000;          // earth’s radius in meters
      const toRad = Math.PI / 180;
      const φ1 = lat1 * toRad;
      const φ2 = lat2 * toRad;
      const dφ = (lat2 - lat1) * toRad;
      const dλ = (lon2 - lon1) * toRad;

      const a = Math.sin(dφ / 2) ** 2
        + Math.cos(φ1) * Math.cos(φ2) * Math.sin(dλ / 2) ** 2;

      // clamp (1 - a) to [0,1] to avoid small floating‑point overshoot
      const oneMinusA = Math.max(0, 1 - a);

      const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(oneMinusA));
      return R * c;  // distance in meters
    }

