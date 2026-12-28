    function nc(url) {
      return url + (url.includes('?') ? '&' : '?') + 'ts=' + Date.now();
    }

    function escapeHtml(value) {
      return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function normalizeKey(value) {
      return String(value ?? '')
        .trim()
        .toLowerCase()
        .replace(/[\s_\-:]+/g, '');
    }

    function isValidCoordinate(lat, lon) {
      return Number.isFinite(lat) && Number.isFinite(lon) &&
             lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180 &&
             !(lat === 0 && lon === 0);
    }

    function getAgeCutoffMs(filterValue = currentAgeFilter) {
      const cutoff = new Date();

      if (filterValue === '1w') {
        cutoff.setDate(cutoff.getDate() - 7);
      } else if (filterValue === '2w') {
        cutoff.setDate(cutoff.getDate() - 14);
      } else if (filterValue === '1m') {
        cutoff.setMonth(cutoff.getMonth() - 1);
      } else if (filterValue === '3m') {
        cutoff.setMonth(cutoff.getMonth() - 3);
      } else {
        cutoff.setDate(cutoff.getDate() - 14);
      }

      return cutoff.getTime();
    }

    function getAgeFilterLabel(filterValue = currentAgeFilter) {
      return ({
        '1w': '1 week',
        '2w': '2 weeks',
        '1m': '1 month',
        '3m': '3 months'
      })[filterValue] || '1 week';
    }

    // Prefer the session date encoded in filenames such as
    // Annotator_report_2026-08-21_100401.xlsx.
    // Fall back to Azure Last-Modified if no date exists in the name.
    function getSessionTimestampMs(blob) {
      const m = String(blob.name || '').match(/(\d{4}-\d{2}-\d{2})(?:[_T](\d{2})(\d{2})(\d{2})?)?/);
      if (m) {
        const hh = m[2] || '00';
        const mm = m[3] || '00';
        const ss = m[4] || '00';
        const parsed = Date.parse(`${m[1]}T${hh}:${mm}:${ss}`);
        if (!Number.isNaN(parsed)) return parsed;
      }
      return blob.lastModifiedMs || 0;
    }

    function formatDateTime(ms) {
      if (!ms) return 'Unknown';
      const d = new Date(ms);
      return d.toLocaleString();
    }

    // ==========================================================
    // DEVICE NAME CSV
    // ==========================================================

