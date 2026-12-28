    function shouldLookupHere(lat, lon) {
      const now = Date.now();

      if (!HERE_API_KEY || HERE_API_KEY === 'YOUR_HERE_API_KEY_HERE') {
        return false;
      }

      if (now - lastHereLookupMs < HERE_MIN_INTERVAL_MS) {
        return false;
      }

      if (lastHereLookupPos) {
        const d = calculateDistance(
          lastHereLookupPos.lat,
          lastHereLookupPos.lon,
          lat,
          lon
        );

        if (d < HERE_MIN_DISTANCE_M) {
          return false;
        }
      }

      return true;
    }

    function addHereTracePoint(lat, lon, gpsTs) {
      hereTracePoints.push({
        lat,
        lon,
        ts: new Date(gpsTs || Date.now()).toISOString()
      });

      while (hereTracePoints.length > HERE_TRACE_MAX_POINTS) {
        hereTracePoints.shift();
      }
    }

    function buildHereGpx(points) {
      const trkpts = points.map(p =>
        `<trkpt lat="${p.lat}" lon="${p.lon}"><time>${p.ts}</time></trkpt>`
      ).join('');

      return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Annotator">
  <trk><name>annotator-live-trace</name><trkseg>${trkpts}</trkseg></trk>
</gpx>`;
    }

    function extractHereSpeedLimitKmh(json) {
      const candidates = [];

      function walk(node) {
        if (!node || typeof node !== 'object') return;

        // HERE speed-limit layer fields
        const fromRef = node.FROM_REF_SPEED_LIMIT ?? node.fromRefSpeedLimit;
        const toRef = node.TO_REF_SPEED_LIMIT ?? node.toRefSpeedLimit;
        const unit = String(node.UNIT ?? node.unit ?? 'K').toUpperCase();

        [fromRef, toRef].forEach(v => {
          const n = Number(v);
          if (Number.isFinite(n) && n > 0) {
            candidates.push(unit === 'M' ? Math.round(n * 1.60934) : Math.round(n));
          }
        });

        // Fallback for possible normalized response names
        for (const [k, v] of Object.entries(node)) {
          if (/speed.*limit/i.test(k)) {
            const n = Number(v);
            if (Number.isFinite(n) && n > 0) {
              candidates.push(Math.round(n));
            }
          }

          if (v && typeof v === 'object') {
            walk(v);
          }
        }
      }

      walk(json);

      // Use the last candidate because the latest route link is usually the current one.
      return candidates.length ? candidates[candidates.length - 1] : null;
    }

    async function updateHereSpeedLimit(lat, lon, gpsTs) {
      addHereTracePoint(lat, lon, gpsTs);

      // Route matching needs a trace, not just one standalone point.
      if (hereTracePoints.length < 2) return;

      lastHereLookupMs = Date.now();
      lastHereLookupPos = { lat, lon };

      const seq = ++hereLookupSeq;

      const url =
        `https://routematching.hereapi.com/v8/match/routelinks` +
        `?routeMatch=1` +
        `&mode=fastest;car` +
        `&attributes=SPEED_LIMITS_FCn(FROM_REF_SPEED_LIMIT,TO_REF_SPEED_LIMIT,UNIT),LINK_ATTRIBUTE_FCn(*)` +
        `&apiKey=${encodeURIComponent(HERE_API_KEY)}`;

      const gpx = buildHereGpx(hereTracePoints);

      const resp = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/binary'
        },
        body: gpx
      });

      if (!resp.ok) {
        throw new Error(`HERE HTTP ${resp.status}`);
      }

      const data = await resp.json();

      // Ignore stale slow responses.
      if (seq !== hereLookupSeq) return;

      const speed = extractHereSpeedLimitKmh(data);

      // For road-category classification, missing must really mean missing in
      // the latest HERE lookup. The existing speed-sign behaviour can still
      // retain its last valid displayed value.
      latestHereSpeedForRoadCategory = speed != null ? Number(speed) : null;

      if (speed != null) {
        currentHereLegalSpeed = speed;

        if (hereLegalSpeedEl) {
          hereLegalSpeedEl.textContent = String(speed);
          hereLegalSpeedEl.title = 'HERE speed limit';
        }
      }

      const hereRoadType = extractHereRoadType(data);

      if (hereRoadType) {
        currentHereRoadType = hereRoadType;
      }

      updateRoadCategoryDisplay();

    }

