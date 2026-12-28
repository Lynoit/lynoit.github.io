    async function loadDeviceMapping() {
      const map = new Map();

      try {
        const res = await fetch(nc(DEVICE_MAPPING_CSV), { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);

        const text = await res.text();
        const wb = XLSX.read(text, { type: 'string' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(ws, { header: 1, blankrows: false });

        if (!rows.length) return map;

        const headers = rows[0].map(normalizeKey);
        let deviceIdx = headers.findIndex(h => ['deviceid', 'id', 'deviceidentifier'].includes(h));
        let nameIdx   = headers.findIndex(h => ['name', 'devicename', 'friendlyname', 'displayname'].includes(h));

        // If no recognized header exists, accept a simple 2-column CSV.
        let startRow = 1;
        if (deviceIdx < 0 || nameIdx < 0) {
          deviceIdx = 0;
          nameIdx = 1;
          startRow = 0;
        }

        for (let r = startRow; r < rows.length; r++) {
          const deviceId = String(rows[r]?.[deviceIdx] ?? '').trim();
          const friendly = String(rows[r]?.[nameIdx] ?? '').trim();
          if (deviceId && friendly) map.set(deviceId, friendly);
        }
      } catch (err) {
        console.warn('Could not load device mapping CSV:', err);
      }

      return map;
    }

    // ==========================================================
    // EXCEL SOURCES: AZURE
    // ==========================================================

