    function normalizeHereFc(hereRoadType) {
      const m = String(hereRoadType || '').match(/\bFC([1-5])\b/i);
      return m ? `FC${m[1]}`.toUpperCase() : '';
    }

    function classifyRoadCategory() {
      const hereType = String(currentHereRoadType || '');
      const hereFc = normalizeHereFc(hereType);
      const osmType = String(currentOsmRoadTypeRaw || '').toLowerCase();
      const hereSpeed = Number.isFinite(latestHereSpeedForRoadCategory)
        ? latestHereSpeedForRoadCategory
        : null;
      const osmSpeed = Number.isFinite(latestOsmSpeedForRoadCategory)
        ? latestOsmSpeedForRoadCategory
        : null;

      // 1) HERE controlled-access always wins.
      if (/controlled-access/i.test(hereType)) {
        return 'Highway';
      }

      // 2) HERE speed available.
      if (hereSpeed != null) {
        if (hereSpeed <= 50) {
          return 'City';
        }

        if (osmType === 'motorway' || osmType === 'motorway_link') {
          return 'Highway';
        }

        if (
          hereFc === 'FC1' &&
          osmType === 'trunk' &&
          [70, 80, 100].includes(Math.round(hereSpeed))
        ) {
          return 'Highway';
        }

        if (
          hereFc === 'FC3' &&
          osmType === 'trunk' &&
          Math.round(hereSpeed) === 80
        ) {
          return 'Highway';
        }

        return 'Country';
      }

      // 3) HERE speed missing -> use OSM evidence.
      if (osmType === 'motorway' || osmType === 'motorway_link') {
        return 'Highway';
      }

      if (osmSpeed != null) {
        return osmSpeed <= 50 ? 'City' : 'Country';
      }

      // Last fallback: HERE road type only.
      // FC5 is the strongest city-class fallback; FC1-FC4 are treated as Country
      // unless controlled-access was already detected above.
      if (hereFc === 'FC5') return 'City';
      if (['FC1', 'FC2', 'FC3', 'FC4'].includes(hereFc)) return 'Country';

      return 'Unknown';
    }

    function triggerRoadTypeChangeWarning() {
      const cb = document.getElementById('warnRoadTypeChanges');
      if (!cb?.checked) return;

      // Haptic feedback where supported (notably Android browsers).
      try {
        if (typeof navigator.vibrate === 'function') {
          navigator.vibrate([250, 125, 250, 125, 250]);
        }
      } catch (e) {
        console.warn('Road type vibration failed:', e);
      }

      // Restart the visual pulse even if another change happens quickly.
      if (roadTypeEl) {
        roadTypeEl.classList.remove('roadTypeWarningPulse');
        void roadTypeEl.offsetWidth;
        roadTypeEl.classList.add('roadTypeWarningPulse');

        if (roadTypeWarningTimer) clearTimeout(roadTypeWarningTimer);
        roadTypeWarningTimer = setTimeout(() => {
          roadTypeEl?.classList.remove('roadTypeWarningPulse');
        }, 4700);
      }
    }

    function updateRoadCategoryDisplay() {
      const nextCategory = classifyRoadCategory();
      const previousCategory = lastObservedRoadCategory;

      currentRoadCategory = nextCategory;

      if (roadTypeEl) {
        roadTypeEl.textContent = `Road type: ${currentRoadCategory}`;
        roadTypeEl.title =
          `HERE: ${currentHereRoadType || 'missing'}, ` +
          `HERE speed: ${latestHereSpeedForRoadCategory ?? 'missing'}, ` +
          `OSM: ${currentOsmRoadTypeRaw || 'missing'}, ` +
          `OSM speed: ${latestOsmSpeedForRoadCategory ?? 'missing'}`;
      }

      // Establish the first valid category silently. After that, warn only
      // when the fused Highway/Country/City category actually changes.
      if (['Highway', 'Country', 'City'].includes(nextCategory)) {
        if (
          ['Highway', 'Country', 'City'].includes(previousCategory) &&
          previousCategory !== nextCategory
        ) {
          triggerRoadTypeChangeWarning();
        }
        lastObservedRoadCategory = nextCategory;
      }
    }

