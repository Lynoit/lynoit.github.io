    function extractDeviceIdFromStatistics(wb) {
      const sheetName = wb.SheetNames.find(n => /statistics/i.test(n));
      if (!sheetName) return null;

      const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], {
        header: 1,
        blankrows: false,
        defval: ''
      });

      const acceptedLabels = new Set([
        'deviceid',
        'deviceidentifier',
        'deviceidentifierid'
      ]);

      for (let r = 0; r < rows.length; r++) {
        const row = rows[r] || [];

        for (let c = 0; c < row.length; c++) {
          const normalized = normalizeKey(row[c]);
          if (!acceptedLabels.has(normalized)) continue;

          // Most likely layout: label in one cell, value directly to the right.
          for (let offset = 1; offset <= 3; offset++) {
            const candidate = String(row[c + offset] ?? '').trim();
            if (candidate) return candidate;
          }

          // Fallback: value directly below the label.
          const below = String(rows[r + 1]?.[c] ?? '').trim();
          if (below) return below;
        }
      }

      return null;
    }

    function extractValueFromSheetByLabel(wb, sheetRegex, acceptedLabels) {
      const sheetName = wb.SheetNames.find(n => sheetRegex.test(n));
      if (!sheetName) return null;

      const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], {
        header: 1,
        blankrows: false,
        defval: ''
      });

      const labels = new Set(acceptedLabels.map(normalizeKey));
      for (let r = 0; r < rows.length; r++) {
        const row = rows[r] || [];
        for (let c = 0; c < row.length; c++) {
          if (!labels.has(normalizeKey(row[c]))) continue;

          for (let offset = 1; offset <= 3; offset++) {
            const candidate = String(row[c + offset] ?? '').trim();
            if (candidate) return candidate;
          }

          const below = String(rows[r + 1]?.[c] ?? '').trim();
          if (below) return below;
        }
      }
      return null;
    }

    function getLastCityFromValue(value) {
      const text = String(value ?? '').trim();
      if (!text) return null;

      // The Statistics sheet can store the driven city sequence in one cell,
      // e.g. "Santa Oliva - ... - Tarragona - el Catllar".
      // Only the final city is relevant for the device's latest location.
      const cities = text
        .split(/\s+-\s+/)
        .map(v => v.trim())
        .filter(Boolean);

      return cities.length ? cities[cities.length - 1] : text;
    }

    function extractCityFromStatistics(wb) {
      const sheetName = wb.SheetNames.find(n => /statistics/i.test(n));
      if (!sheetName) return null;

      const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], {
        header: 1,
        blankrows: false,
        defval: ''
      });

      // There can be more than one City/Cities entry. Use the LAST one in the sheet.
      // If its value contains a city history separated by " - ", use only the last city.
      for (let r = rows.length - 1; r >= 0; r--) {
        const row = rows[r] || [];
        for (let c = row.length - 1; c >= 0; c--) {
          const cityKey = normalizeKey(row[c]);
          if (cityKey !== 'city' && cityKey !== 'cities') continue;

          for (let offset = 1; offset <= 3; offset++) {
            const candidate = String(row[c + offset] ?? '').trim();
            if (candidate) return getLastCityFromValue(candidate);
          }

          const below = String(rows[r + 1]?.[c] ?? '').trim();
          if (below) return getLastCityFromValue(below);
        }
      }
      return null;
    }

    function extractStatisticsSummary(wb) {
      return {
        totalTestTime: extractValueFromSheetByLabel(
          wb,
          /statistics/i,
          ['Total test time', 'Test time', 'Total time']
        ),
        totalTestDistance: extractValueFromSheetByLabel(
          wb,
          /statistics/i,
          ['Total test distance', 'Test distance', 'Total distance']
        )
      };
    }

    function buildStreetViewUrl(lat, lon) {
      // Google Street View embed centered on the latest GPS position.
      // This no-key embed format opens Street View when imagery is available.
      const ll = `${Number(lat).toFixed(6)},${Number(lon).toFixed(6)}`;
      return `https://www.google.com/maps?layer=c&cbll=${encodeURIComponent(ll)}&cbp=11,0,0,0,0&output=svembed`;
    }

    function buildStreetViewOpenUrl(lat, lon) {
      const ll = `${Number(lat).toFixed(6)},${Number(lon).toFixed(6)}`;
      return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${encodeURIComponent(ll)}`;
    }

    function extractTestDetails(wb) {
      const details = {};
      const sheetName = wb.SheetNames.find(n => /test\s*details/i.test(n));
      if (!sheetName) return details;

      const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], {
        header: 1,
        blankrows: false,
        defval: ''
      });

      for (const row of rows) {
        if (!row || row.length < 2) continue;
        const key = String(row[0] ?? '').trim().toLowerCase();
        const value = String(row[1] ?? '').trim();
        if (key && value) details[key] = value;
      }
      return details;
    }

    function findColumn(headers, patterns) {
      return headers.findIndex(header => patterns.some(p => p.test(header)));
    }

    function parseSamplingTimestamp(raw) {
      if (raw instanceof Date) return raw.getTime();
      if (typeof raw === 'number' && Number.isFinite(raw)) {
        const parsed = XLSX.SSF.parse_date_code(raw);
        if (parsed) {
          return new Date(parsed.y, parsed.m - 1, parsed.d, parsed.H || 0, parsed.M || 0, parsed.S || 0).getTime();
        }
      }
      const parsed = Date.parse(String(raw || ''));
      return Number.isNaN(parsed) ? null : parsed;
    }

    function extractLatestGpsFromSampling(wb) {
      const sheetName = wb.SheetNames.find(n => /^sampling$/i.test(n.trim())) ||
                        wb.SheetNames.find(n => /sampling/i.test(n));
      if (!sheetName) return null;

      const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], {
        header: 1, blankrows: false, defval: ''
      });
      if (rows.length < 2) return null;

      const headers = rows[0].map(v => String(v ?? '').trim().toLowerCase());
      const latIdx = findColumn(headers, [/^lat$/, /latitude/, /gps.*lat/, /lat.*gps/]);
      const lonIdx = findColumn(headers, [/^lon$/, /^lng$/, /^long$/, /longitude/, /gps.*lon/, /lon.*gps/]);
      const timeIdx = findColumn(headers, [/^timestamp$/, /^time$/, /sampling.*time/, /timestamp/, /datetime/, /date.*time/]);
      const countryIdx = findColumn(headers, [/^country$/, /country/]);
      if (latIdx < 0 || lonIdx < 0) return null;

      const validPoints = [];
      for (let r = 1; r < rows.length; r++) {
        const lat = parseFloat(String(rows[r][latIdx]).replace(',', '.'));
        const lon = parseFloat(String(rows[r][lonIdx]).replace(',', '.'));
        if (!isValidCoordinate(lat, lon)) continue;
        validPoints.push({
          lat, lon,
          timestamp: timeIdx >= 0 ? parseSamplingTimestamp(rows[r][timeIdx]) : null,
          country: countryIdx >= 0 ? String(rows[r][countryIdx] ?? '').trim() : ''
        });
      }
      if (!validPoints.length) return null;

      const latest = validPoints[validPoints.length - 1];
      let trace = [];
      if (latest.timestamp) {
        const cutoff = latest.timestamp - 2 * 60 * 1000;
        trace = validPoints.filter(p => p.timestamp && p.timestamp >= cutoff);
      }
      if (!trace.length) trace = validPoints.slice(-30);
      if (trace.length > 30) trace = trace.slice(-30);

      return {
        lat: latest.lat,
        lon: latest.lon,
        coordinateTimestamp: latest.timestamp,
        country: latest.country || null,
        trace,
        // Full GPS route for the complete test session.
        // Kept separately from the short trace used for the blue direction arrow.
        fullTrace: validPoints
      };
    }

    function calculateBearing(lat1, lon1, lat2, lon2) {
      const toRad = deg => deg * Math.PI / 180;
      const toDeg = rad => rad * 180 / Math.PI;
      const phi1 = toRad(lat1);
      const phi2 = toRad(lat2);
      const dLon = toRad(lon2 - lon1);
      const y = Math.sin(dLon) * Math.cos(phi2);
      const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLon);
      return (toDeg(Math.atan2(y, x)) + 360) % 360;
    }

    function getTraceBearing(trace) {
      if (!Array.isArray(trace) || trace.length < 2) return 0;
      const last = trace[trace.length - 1];
      for (let i = trace.length - 2; i >= 0; i--) {
        const prev = trace[i];
        if (Math.abs(last.lat - prev.lat) > 0.000001 || Math.abs(last.lon - prev.lon) > 0.000001) {
          return calculateBearing(prev.lat, prev.lon, last.lat, last.lon);
        }
      }
      return 0;
    }

    async function readWorkbookInfo(blob) {
      const cacheKey = `${blob.source || 'azure'}:${blob.name}`;
      const cached = fileCache.get(cacheKey);

      // Azure exposes Last-Modified, so its cache can be validated precisely.
      if (cached && cached.lastModifiedMs === blob.lastModifiedMs) {
        return cached;
      }

      const url = getWorkbookUrl(blob);
      const res = await fetch(nc(url), { cache: 'no-store' });
      if (!res.ok) throw new Error(`${blob.name}: HTTP ${res.status}`);

      const buffer = await res.arrayBuffer();
      const wb = XLSX.read(new Uint8Array(buffer), { type: 'array', cellDates: true });

      const deviceId = extractDeviceIdFromStatistics(wb);
      const city = extractCityFromStatistics(wb);
      const details = extractTestDetails(wb);
      const stats = extractStatisticsSummary(wb);
      const gps = extractLatestGpsFromSampling(wb);

      const testPurpose =
        details['purpose'] ||
        details['test purpose'] ||
        null;

      const participants =
        details['participants'] ||
        details['participant'] ||
        null;

      const info = {
        filename: blob.name,
        lastModifiedMs: blob.lastModifiedMs,
        sessionTimestampMs: getSessionTimestampMs(blob),
        deviceId,
        city,
        country: gps?.country ?? null,
        trace: gps?.trace ?? [],
        fullTrace: gps?.fullTrace ?? [],
        testPurpose,
        participants,
        totalTestTime: stats.totalTestTime || null,
        totalTestDistance: stats.totalTestDistance || null,
        lat: gps?.lat ?? null,
        lon: gps?.lon ?? null,
        coordinateTimestamp: gps?.coordinateTimestamp ?? null,
        source: blob.source || 'azure'
      };

      fileCache.set(cacheKey, info);
      return info;
    }

    // ==========================================================
    // AUTOMATIC DEVICE NAME INFERENCE
    // ==========================================================

