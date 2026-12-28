    function showMapUnavailable(error) {
      const status = document.getElementById('mapStatus');
      if (status.hidden) console.warn('Map unavailable:', error);
      status.textContent = 'Map unavailable. GPS can still log your route.';
      status.hidden = false;
    }

    function initMap() {
      map = L.map('map', {
        zoomControl: false,
        scrollWheelZoom: false,
        doubleClickZoom: false,
        touchZoom: false,
        boxZoom: false,
        keyboard: false,
        dragging: false,   // ⟵ blocks mouse & touch drag
        tap: false    // ⟵ blocks iOS “tap-drag” panning
      }).setView([0, 0], 2);

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap contributors'
      }).addTo(map);

      trackLine = L.polyline([], { weight: 4 }).addTo(map);
    }

    /* ── Street-view radius map ───────────────── */
    function initMap2() {
      map2 = L.map('map2', {
        zoomControl: false,
        scrollWheelZoom: false,
        doubleClickZoom: false,
        touchZoom: false,
        boxZoom: false,
        keyboard: false,
        dragging: false,
        tap: false,
        attributionControl: false
      }).setView([0, 0], 18);

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap contributors'
      }).addTo(map2);

      circle2 = L.circle([0, 0], { radius: 100, color: 'blue', fillOpacity: 0.1 }).addTo(map2);
      currentPosMarker2 = L.circleMarker([0, 0], { radius: 8, color: 'red', fillColor: 'red', fillOpacity: 1 }).addTo(map2);
    }

    function initCharts() {
      distanceChart = new Chart(document.getElementById('distanceChart').getContext('2d'), { type: 'line', data: { labels: timeData, datasets: [{ label: 'Distance (km)', data: distData, fill: false, tension: 0.1 }] }, options: { responsive: true, scales: { x: { type: 'time', time: { unit: 'minute', tooltipFormat: 'HH:mm:ss' } }, y: { beginAtZero: true } } } });
      speedChart = new Chart(document.getElementById('speedChart').getContext('2d'), { type: 'line', data: { labels: distData, datasets: [{ label: 'Speed (km/h)', data: speedData, fill: false, tension: 0.1 }] }, options: { responsive: true, scales: { x: { type: 'linear', title: { display: true, text: 'Distance (km)' } }, y: { beginAtZero: true, title: { display: true, text: 'Speed (km/h)' } } } } });
    }

    let sessionVideo = null;
    let sessionVideoIssue = '';

    function showSessionVideoStatus(message) {
      const status = document.getElementById('videoStatus');
      status.hidden = false;
      status.textContent = message;
    }

    async function startSessionVideo() {
      if (!wantsSessionVideo) return;
      let stream;
      showSessionVideoStatus('Requesting camera access for video recording…');
      try {
        if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder !== 'function') {
          throw new Error('Video recording is unavailable in this browser context.');
        }
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { exact: 5 }
          }
        });
        if (sessionEnded) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }
        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack?.getSettings().frameRate !== 5) throw new Error('Camera did not confirm 5 fps');

        const recorder = new MediaRecorder(stream, { videoBitsPerSecond: 500_000 });
        const chunks = [];
        recorder.addEventListener('dataavailable', event => {
          if (event.data.size) chunks.push(event.data);
        });
        const done = new Promise(resolve => recorder.addEventListener('stop', () => {
          stream.getTracks().forEach(track => track.stop());
          const type = recorder.mimeType || chunks[0]?.type;
          resolve(chunks.length && type ? new Blob(chunks, { type }) : null);
        }, { once: true }));
        const interrupted = () => {
          if (sessionEnded) return;
          sessionVideoIssue = 'Video recording was interrupted.';
          showSessionVideoStatus(sessionVideoIssue);
          if (recorder.state !== 'inactive') recorder.stop();
        };
        recorder.addEventListener('error', interrupted);
        videoTrack.addEventListener('ended', interrupted);
        recorder.start(10_000);
        sessionVideo = { recorder, done };
        markDirty();
        showSessionVideoStatus('Recording video (5 fps)');
      } catch (error) {
        stream?.getTracks().forEach(track => track.stop());
        if (sessionEnded) return;
        sessionVideoIssue = 'Could not start 5 fps video. Check camera permission and support.';
        showSessionVideoStatus(sessionVideoIssue);
        console.warn('Session video unavailable:', error);
      }
    }

    async function finishSessionVideo() {
      if (!sessionVideo) return null;
      const { recorder, done } = sessionVideo;
      if (recorder.state !== 'inactive') recorder.stop();
      return done;
    }

    async function uploadSessionVideo(blob) {
      if (!blob) {
        setEndStep('endStepVideo', wantsSessionVideo
          ? sessionVideoIssue || 'No video was captured' : 'Video recording was off',
          wantsSessionVideo ? 'error' : 'skip');
        return !wantsSessionVideo;
      }
      const extension = blob.type.startsWith('video/mp4') ? 'mp4' : 'webm';
      const name = `${reportBaseName}_video.${extension}`;
      setEndStep('endStepVideo', 'Uploading session video', 'working');
      try {
        await uploadBlobWithProgress(annotatorBlobUrl(name), blob, blob.type, (loaded, total) => {
          updateEndSessionUi('Uploading session video…', '', 54 + 15 * loaded / total);
        });
        setEndStep('endStepVideo', sessionVideoIssue
          ? `${sessionVideoIssue} Captured video uploaded.` : 'Session video uploaded',
          sessionVideoIssue ? 'error' : 'done');
        return !sessionVideoIssue;
      } catch (error) {
        saveBlobLocally(blob, name);
        setEndStep('endStepVideo', 'Video upload failed. Local download requested.', 'error');
        return false;
      }
    }

