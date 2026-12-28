    function chooseLatestPerDevice(records) {
      const latest = new Map();

      for (const record of records) {
        if (!record.deviceId || !isValidCoordinate(record.lat, record.lon)) continue;

        const effectiveTime = record.coordinateTimestamp || record.sessionTimestampMs || record.lastModifiedMs || 0;
        const previous = latest.get(record.deviceId);
        const previousTime = previous
          ? (previous.coordinateTimestamp || previous.sessionTimestampMs || previous.lastModifiedMs || 0)
          : -Infinity;

        if (!previous || effectiveTime > previousTime) {
          latest.set(record.deviceId, record);
        }
      }

      return Array.from(latest.values());
    }

    function getEffectiveSeenTime(record) {
      return record.coordinateTimestamp || record.sessionTimestampMs || record.lastModifiedMs || 0;
    }

    function getDeviceStatus(record) {
      const seen = getEffectiveSeenTime(record);
      if (!seen) return { label: 'No GPS', className: 'status-nogps' };

      const ageMs = Date.now() - seen;
      if (ageMs <= 15 * 60 * 1000) return { label: 'Active', className: 'status-active' };
      if (ageMs <= 24 * 60 * 60 * 1000) return { label: 'Recent', className: 'status-recent' };
      return { label: 'Offline', className: 'status-offline' };
    }

    function formatAge(ms) {
      if (!ms) return 'Unknown';
      const diff = Math.max(0, Date.now() - ms);
      const min = Math.floor(diff / 60000);
      if (min < 1) return 'Now';
      if (min < 60) return `${min} min ago`;
      const hours = Math.floor(min / 60);
      if (hours < 24) return `${hours} h ago`;
      const days = Math.floor(hours / 24);
      return `${days} d ago`;
    }

