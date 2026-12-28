    function splitParticipants(value) {
      const text = String(value ?? '').trim();
      if (!text) return [];

      // Participant fields are normally comma separated, but also accept
      // semicolons, slashes, ampersands, line breaks and the word "and".
      const parts = text
        .replace(/\s+and\s+/gi, ',')
        .replace(/\s+och\s+/gi, ',')
        .split(/[,;\/&\n\r]+/)
        .map(v => v.trim())
        .filter(Boolean);

      // Avoid counting the same person twice in one test session.
      const unique = new Map();
      for (const part of parts) {
        const key = part.toLocaleLowerCase();
        if (!unique.has(key)) unique.set(key, part);
      }
      return Array.from(unique.values());
    }

    function makePhoneName(personName) {
      const name = String(personName || '').trim();
      if (!name) return 'Unregistered device';
      return /s$/i.test(name) ? `${name}' phone` : `${name}'s phone`;
    }

    function inferAutomaticDeviceNames(records, manualDeviceNames) {
      // Device ID -> participant key -> accumulated evidence.
      const evidenceByDevice = new Map();

      for (const record of records) {
        const deviceId = String(record.deviceId || '').trim();
        if (!deviceId || manualDeviceNames.has(deviceId)) continue;

        const participants = splitParticipants(record.participants);
        if (!participants.length) continue;

        // A participant listed alone is strong evidence. If several people
        // participated, each gets only a weak contribution for that session.
        const weight = participants.length === 1 ? 1.0 : AUTO_MAPPING_GROUP_WEIGHT;

        let deviceEvidence = evidenceByDevice.get(deviceId);
        if (!deviceEvidence) {
          deviceEvidence = new Map();
          evidenceByDevice.set(deviceId, deviceEvidence);
        }

        for (const participant of participants) {
          const key = participant.toLocaleLowerCase();
          const current = deviceEvidence.get(key) || {
            name: participant,
            score: 0,
            appearances: 0,
            soloAppearances: 0
          };
          current.score += weight;
          current.appearances += 1;
          if (participants.length === 1) current.soloAppearances += 1;
          deviceEvidence.set(key, current);
        }
      }

      const inferred = new Map();

      for (const [deviceId, participantMap] of evidenceByDevice) {
        const candidates = Array.from(participantMap.values())
          .sort((a, b) => b.score - a.score || b.appearances - a.appearances);
        if (!candidates.length) continue;

        const best = candidates[0];
        const second = candidates[1] || null;
        const totalScore = candidates.reduce((sum, item) => sum + item.score, 0);
        const dominance = totalScore > 0 ? best.score / totalScore : 0;
        const clearlyAhead = !second || best.score >= second.score * 1.5;

        if (
          best.appearances >= AUTO_MAPPING_MIN_APPEARANCES &&
          best.score >= AUTO_MAPPING_MIN_WEIGHTED_SCORE &&
          dominance >= AUTO_MAPPING_MIN_DOMINANCE &&
          clearlyAhead
        ) {
          inferred.set(deviceId, {
            friendlyName: makePhoneName(best.name),
            participant: best.name,
            appearances: best.appearances,
            soloAppearances: best.soloAppearances,
            weightedScore: best.score,
            dominance
          });
        }
      }

      return inferred;
    }

    function combineDeviceNames(manualDeviceNames, automaticMapping) {
      const combined = new Map(manualDeviceNames);
      for (const [deviceId, info] of automaticMapping || []) {
        if (!combined.has(deviceId)) {
          const friendlyName = typeof info === 'string' ? info : info?.friendlyName;
          if (friendlyName) combined.set(deviceId, friendlyName);
        }
      }
      return combined;
    }

    function parseAutomaticMappingCsv(text) {
      const mapping = new Map();
      const wb = XLSX.read(String(text || ''), { type: 'string' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      if (!ws) return mapping;

      const rows = XLSX.utils.sheet_to_json(ws, { header: 1, blankrows: false, defval: '' });
      if (!rows.length) return mapping;

      const headers = rows[0].map(normalizeKey);
      const deviceIdx = headers.findIndex(h => ['deviceid', 'id', 'deviceidentifier'].includes(h));
      const nameIdx = headers.findIndex(h => ['friendlyname', 'name', 'devicename', 'displayname'].includes(h));
      const participantIdx = headers.findIndex(h => h === 'participant');
      const appearancesIdx = headers.findIndex(h => h === 'appearances');
      const soloIdx = headers.findIndex(h => h === 'soloappearances');
      const scoreIdx = headers.findIndex(h => ['weightedscore', 'score'].includes(h));
      const dominanceIdx = headers.findIndex(h => h === 'dominance');

      if (deviceIdx < 0 || nameIdx < 0) return mapping;

      for (let r = 1; r < rows.length; r++) {
        const deviceId = String(rows[r]?.[deviceIdx] ?? '').trim();
        const friendlyName = String(rows[r]?.[nameIdx] ?? '').trim();
        if (!deviceId || !friendlyName) continue;

        mapping.set(deviceId, {
          friendlyName,
          participant: participantIdx >= 0 ? String(rows[r]?.[participantIdx] ?? '').trim() : '',
          appearances: appearancesIdx >= 0 ? Number(rows[r]?.[appearancesIdx]) || 0 : 0,
          soloAppearances: soloIdx >= 0 ? Number(rows[r]?.[soloIdx]) || 0 : 0,
          weightedScore: scoreIdx >= 0 ? Number(rows[r]?.[scoreIdx]) || 0 : 0,
          dominance: dominanceIdx >= 0 ? Number(rows[r]?.[dominanceIdx]) || 0 : 0
        });
      }
      return mapping;
    }

    async function loadAutomaticMappingFromAzure(cacheBlob) {
      if (!cacheBlob) return new Map();
      try {
        const url = `${AZURE_BASE_URL}/${encodeURIComponent(AUTO_MAPPING_CSV_BLOB)}?${SAS_TOKEN}`;
        const res = await fetch(nc(url), { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return parseAutomaticMappingCsv(await res.text());
      } catch (err) {
        console.warn('Could not load automatic device mapping CSV:', err);
        return new Map();
      }
    }

    function csvEscape(value) {
      const text = String(value ?? '');
      return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    }

    function buildAutomaticMappingCsv(inferred) {
      const generatedUtc = new Date().toISOString();
      const rows = [[
        'Device ID',
        'Friendly name',
        'Participant',
        'Appearances',
        'Solo appearances',
        'Weighted score',
        'Dominance',
        'Generated UTC'
      ]];

      for (const [deviceId, info] of Array.from(inferred.entries()).sort((a, b) => a[0].localeCompare(b[0]))) {
        rows.push([
          deviceId,
          info.friendlyName || '',
          info.participant || '',
          info.appearances ?? '',
          info.soloAppearances ?? '',
          Number(info.weightedScore || 0).toFixed(3),
          Number(info.dominance || 0).toFixed(3),
          generatedUtc
        ]);
      }

      return rows.map(row => row.map(csvEscape).join(',')).join('\r\n') + '\r\n';
    }

    async function uploadAutomaticMappingToAzure(inferred) {
      const url = `${AZURE_BASE_URL}/${encodeURIComponent(AUTO_MAPPING_CSV_BLOB)}?${SAS_TOKEN}`;
      const csv = buildAutomaticMappingCsv(inferred);
      const res = await fetch(url, {
        method: 'PUT',
        headers: {
          'x-ms-blob-type': 'BlockBlob',
          'x-ms-version': '2023-11-03',
          'Content-Type': 'text/csv; charset=utf-8',
          'Cache-Control': 'no-cache'
        },
        body: csv
      });
      if (!res.ok) {
        const detail = await res.text().catch(() => '');
        throw new Error(`Azure CSV upload failed: HTTP ${res.status}${detail ? ` - ${detail}` : ''}`);
      }
    }

    function automaticMappingIsStale(blobs, cacheBlob) {
      if (!cacheBlob?.lastModifiedMs) return true;

      const newestExcelMs = blobs
        .filter(b => /\.xlsx$/i.test(b.name))
        .reduce((latest, b) => Math.max(
          latest,
          b.lastModifiedMs || 0,
          getSessionTimestampMs(b) || 0
        ), 0);

      if (!newestExcelMs) return false;
      return (newestExcelMs - cacheBlob.lastModifiedMs) > AUTO_MAPPING_MAX_LAG_MS;
    }

    function applyAutomaticMapping(latestDevices, manualDeviceNames, automaticMapping, baseStatusText) {
      const combinedNames = combineDeviceNames(manualDeviceNames, automaticMapping);
      renderDevices(latestDevices, combinedNames);

      const visibleAutoMapped = latestDevices.filter(record =>
        !manualDeviceNames.has(record.deviceId) && automaticMapping.has(record.deviceId)
      ).length;

      setStatus(
        visibleAutoMapped > 0
          ? `${baseStatusText} · ${visibleAutoMapped} device(s) auto-mapped`
          : baseStatusText
      );
    }

    async function rebuildAutomaticDeviceMapping(blobs, alreadyReadRecords, latestDevices, manualDeviceNames, generation, baseStatusText) {
      try {
        const monthCutoff = new Date();
        monthCutoff.setMonth(monthCutoff.getMonth() - 1);
        const monthCutoffMs = monthCutoff.getTime();

        const monthExcel = blobs
          .filter(b => /\.xlsx$/i.test(b.name))
          .filter(b => getSessionTimestampMs(b) >= monthCutoffMs)
          .sort((a, b) => getSessionTimestampMs(b) - getSessionTimestampMs(a));

        const recordsByFilename = new Map(
          alreadyReadRecords.map(record => [record.filename, record])
        );

        const remaining = monthExcel.filter(blob => !recordsByFilename.has(blob.name));
        let completedMappingFiles = monthExcel.length - remaining.length;
        setAutoMapProgress(completedMappingFiles, monthExcel.length);

        let nextIndex = 0;
        const CONCURRENCY = 2;

        async function worker() {
          while (true) {
            const index = nextIndex++;
            if (index >= remaining.length) break;
            if (generation !== refreshGeneration) return;

            const blob = remaining[index];
            try {
              const info = await readWorkbookInfo(blob);
              recordsByFilename.set(blob.name, info);
            } catch (err) {
              console.warn('Automatic device mapping read failed:', blob.name, err);
            } finally {
              completedMappingFiles++;
              if (generation === refreshGeneration) {
                setAutoMapProgress(completedMappingFiles, monthExcel.length);
              }
            }
          }
        }

        await Promise.all(Array.from({ length: Math.min(CONCURRENCY, Math.max(1, remaining.length)) }, worker));
        if (generation !== refreshGeneration) return;

        const monthRecords = monthExcel
          .map(blob => recordsByFilename.get(blob.name))
          .filter(Boolean);

        const inferred = inferAutomaticDeviceNames(monthRecords, manualDeviceNames);
        if (generation !== refreshGeneration) return;

        // Update what the user sees before uploading the cache. Even if Azure
        // rejects the write (for example because of CORS), this page load still
        // benefits from the newly calculated names.
        applyAutomaticMapping(latestDevices, manualDeviceNames, inferred, baseStatusText);

        try {
          await uploadAutomaticMappingToAzure(inferred);
        } catch (uploadErr) {
          console.warn('Automatic device mapping was calculated but the CSV cache could not be saved:', uploadErr);
        }
      } catch (err) {
        console.warn('Automatic device mapping failed:', err);
        if (generation === refreshGeneration) setStatus(baseStatusText);
      } finally {
        if (generation === refreshGeneration) hideAutoMapProgress();
      }
    }

    // ==========================================================
    // MAP RENDERING
    // ==========================================================

