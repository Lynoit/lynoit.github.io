    async function requestWakeLock() {
      if ('wakeLock' in navigator) {
        try {
          wakeLock = await navigator.wakeLock.request('screen');
          console.log('Wake lock acquired');
          wakeLock.addEventListener('release', () => {
            console.log('Wake lock released');
          });
        } catch (err) {
          console.error('Failed to acquire wake lock:', err);
        }
      } else {
        console.warn('Wake Lock API not supported on this browser');
      }
    }

    async function releaseWakeLock() {
      if (wakeLock) {
        try {
          await wakeLock.release();
          wakeLock = null;
          console.log('Wake lock released manually');
        } catch (err) {
          console.error('Error releasing wake lock:', err);
        }
      }
    }

    document.addEventListener('visibilitychange', () => {
      if (wakeLock !== null && document.visibilityState === 'visible') {
        requestWakeLock();
      }
    });

    // Acquire wake lock on first user interaction too (one-time)
    ['click', 'touchstart', 'keydown'].forEach(evt =>
      window.addEventListener(evt, () => requestWakeLock(), { once: true, passive: true })
    );

    // Stop testing + final upload
    // Stop testing + final upload + end-screen
    async function stopTesting() {
      try {
        if (arguments?.[0]?.type === 'click') {
          const ok = await showEndSessionConfirmation();
          if (!ok) return;
        }
      } catch (e) {
        console.warn('End-session confirmation failed:', e);
        return;
      }

      if (typeof sessionEnded !== 'undefined' && sessionEnded) return;
      sessionEnded = true;

      showEndSessionOverlay();
      updateEndSessionUi('Ending session...', 'Do not close this window until upload is complete.', 2);

      try { stopMotionAccess(); } catch { }

      try {
        try {
          document.querySelectorAll('#buttonGroups button, #micToggle, #audioRecordToggle, #uploadNowButton, #stopTestingBtn')
            .forEach(b => b && (b.disabled = true));
        } catch { }

        if (lastPos && samplingTable.at(-1)?.gpsTimestampMs !== lastPos.ts) recordSample('');

        try { if (samplingIntervalId) clearInterval(samplingIntervalId); } catch { }
        try { if (dateTimeIntervalId) clearInterval(dateTimeIntervalId); } catch { }
        try { if (uploadAgoIntervalId) clearInterval(uploadAgoIntervalId); } catch { }
        try {
          if (geoWatchId !== null) {
            navigator.geolocation.clearWatch(geoWatchId);
            geoWatchId = null;
          }
        } catch { }

        // Finalize whichever audio mode is active before building the ZIP.
        const videoFinalization = finishSessionVideo();
        if (sessionRole === 'Master') {
          setEndStep('endStepAudioStop', 'Finalizing audio recording', 'working');
          updateEndSessionUi('Finalizing audio...', 'Closing the active microphone safely.', 5);
          try { await stopVoiceControl({ dispose: true }); } catch (e) { console.warn(e); }
          try { await stopContinuousAudioRecording(); } catch (e) { console.error('Final audio stop failed:', e); }
          setEndStep('endStepAudioStop', 'Audio recording finalized', 'done');
        } else {
          setEndStep('endStepAudioStop', 'Audio is off in Slave mode', 'skip');
        }

        try { await releaseWakeLock(); } catch { }

        void getBatteryStatusText().then(status => {
          batteryEndText = status;
          updateStatsTable();
        }).catch(err => console.warn('Could not update final battery status:', err));

        try { displayLogTable(); } catch { }
        try { updateStatsTable(); } catch { }
        try { updateCountTable(); } catch { }
        try { updateToggleDistanceTable(); } catch { }
        try { updateStreetTable(); } catch { }
        try { updateCountryTable(); } catch { }
        try { updateWeatherTable(); } catch { }
        try { updatePhaseTable(); } catch { }

        // Build one audio ZIP for the complete session. Opus is already compressed,
        // so STORE avoids wasting CPU/battery on recompression.
        if (sessionRole === 'Master') {
          setEndStep('endStepAudioZip', 'Creating audio ZIP', 'working');
          try {
            const audioZip = await createAudioZipBlob();
            finalAudioZipBlob = audioZip.blob;
            if (audioZip.blob) {
              setEndStep('endStepAudioZip', `Audio ZIP created (${audioZip.count} segments, ${(audioZip.blob.size / 1024 / 1024).toFixed(1)} MB)`, 'done');
            } else {
              setEndStep('endStepAudioZip', 'No continuous audio was recorded', 'skip');
            }
          } catch (e) {
            console.error('Audio ZIP creation failed:', e);
            setEndStep('endStepAudioZip', `Audio ZIP creation failed: ${e.message || e}`, 'error');
          }
        } else {
          setEndStep('endStepAudioZip', 'No audio ZIP in Slave mode', 'skip');
        }

        await uploadInFlight;
        let reportUploadOk = true;
        setEndStep('endStepJson', 'Uploading JSON', 'working');
        updateEndSessionUi('Uploading report data...', 'JSON', 32);
        try {
          await uploadMinimalJsonToAzure();
          setEndStep('endStepJson', 'JSON uploaded', 'done');
        } catch (e) {
          reportUploadOk = false;
          console.error('Final JSON upload failed:', e);
          setEndStep('endStepJson', 'JSON upload failed / local fallback used', 'error');
        }

        setEndStep('endStepXlsx', 'Uploading XLSX', 'working');
        updateEndSessionUi('Uploading report data...', 'XLSX workbook', 42);
        try {
          await uploadWorkbookToAzure();
          lastXlsxUploadMs = Date.now();
          updateUploadAgo();
          setEndStep('endStepXlsx', 'XLSX uploaded', 'done');
        } catch (e) {
          reportUploadOk = false;
          console.error('Final XLSX upload failed:', e);
          setEndStep('endStepXlsx', 'XLSX upload failed / local fallback used', 'error');
        }

        try {
          const hasTrace = await uploadDriveTrace();
          setEndStep('endStepDriveTrace', hasTrace ? 'GPS trace uploaded' : 'No GPS fixes recorded', hasTrace ? 'done' : 'skip');
        } catch (e) {
          reportUploadOk = false;
          console.error('GPS trace upload failed:', e);
          setEndStep('endStepDriveTrace', 'GPS trace upload failed', 'error');
        }

        const videoUploadOk = await uploadSessionVideo(await videoFinalization);

        let audioUploadOk = true;
        if (finalAudioZipBlob) {
          setEndStep('endStepAudioUpload', 'Uploading audio ZIP', 'working');
          updateEndSessionUi('Uploading audio ZIP...', 'Starting upload', 70);
          try {
            await uploadFinalAudioZip();
            setEndStep('endStepAudioUpload', `Audio ZIP uploaded (${finalAudioZipName})`, 'done');
          } catch (e) {
            audioUploadOk = false;
            console.error('Final audio ZIP upload failed:', e);
            setEndStep('endStepAudioUpload', `Audio ZIP upload failed: ${e.message || e}`, 'error');
            updateEndSessionUi('Audio upload failed', 'Audio segments are still stored locally in this browser. You can retry now.', 70);

            const retryBtn = document.getElementById('retryAudioUploadBtn');
            if (retryBtn) {
              retryBtn.style.display = '';
              retryBtn.onclick = async () => {
                retryBtn.disabled = true;
                retryBtn.textContent = 'Retrying...';
                setEndStep('endStepAudioUpload', 'Retrying audio ZIP upload', 'working');
                try {
                  await uploadFinalAudioZip();
                  setEndStep('endStepAudioUpload', `Audio ZIP uploaded (${finalAudioZipName})`, 'done');
                  updateEndSessionUi(reportUploadOk && videoUploadOk ? 'All data uploaded successfully' : 'Session ended with upload or recording issues', 'See the session status above.', 100);
                  retryBtn.style.display = 'none';
                  markClean();
                } catch (retryErr) {
                  setEndStep('endStepAudioUpload', `Retry failed: ${retryErr.message || retryErr}`, 'error');
                  updateEndSessionUi('Audio upload still failed', 'Audio remains stored locally in this browser. Check network and retry.', 70);
                  retryBtn.disabled = false;
                  retryBtn.textContent = 'Retry audio upload';
                }
              };
            }
          }
        } else {
          setEndStep('endStepAudioUpload', 'No audio ZIP to upload', 'skip');
        }

        if (audioUploadOk && reportUploadOk && videoUploadOk) {
          updateEndSessionUi('All data uploaded successfully', 'Session ended. Reload window to start a new test.', 100);
          const h2 = document.querySelector('#endSessionCard h2');
          if (h2) h2.textContent = 'Session ended';
          try { markClean(); } catch { }
        } else if (audioUploadOk) {
          updateEndSessionUi('Session ended with upload or recording issues', 'See the session status above.', 100);
        }

      } finally {
        const sb = document.getElementById('sidebar');
        const tgl = document.getElementById('toggleSidebar');
        if (sb) sb.style.display = 'none';
        if (tgl) tgl.style.display = 'none';
        console.log('✔ Session shutdown sequence completed');
      }
    }

    async function getBatteryStatusText() {
      try {
        if (!navigator.getBattery) {
          return 'Unavailable';
        }

        const battery = await navigator.getBattery();
        const levelPct = Math.round((battery.level ?? 0) * 100);

        let stateText = 'Unknown';
        if (battery.charging === true) stateText = 'Charging';
        else if (battery.charging === false) stateText = 'Not charging';

        return `${levelPct}% (${stateText})`;
      } catch (err) {
        console.warn('Battery status fetch failed:', err);
        return 'Unavailable';
      }
    }

    function startApp() {
      document.body.dataset.sessionRole = sessionRole;
      document.getElementById('activeSessionMode').textContent = `${sessionRole} mode`;
      startGpsWatch();
      void requestWakeLock();
      void startSessionVideo();
      updateDateTime();
      dateTimeIntervalId = setInterval(updateDateTime, 1000);
      updateUploadAgo();
      uploadAgoIntervalId = setInterval(updateUploadAgo, 60 * 1000);

      // 🔹 one-time clock offset measurement vs Azure
      measureAzureClockOffset();

      void getBatteryStatusText().then(status => {
        batteryStartText = status;
        if (!sessionEnded) updateStatsTable();
      }).catch(err => console.warn('Could not update session statistics:', err));
      try {
        initMap();
      } catch (err) {
        showMapUnavailable(err);
      }

      if (sessionRole === 'Slave') return;
      void ensureMotionAccess().then(() => {
        if (sessionEnded) stopMotionAccess();
      });
      initAccelMonitorUi();
      loadCorrections().catch(err => console.warn('Corrections load failed:', err));
      const configSelect = document.getElementById('buttonConfig');
      configSelect.addEventListener('change', e => buildButtons(e.target.value));
      buildButtons(configSelect.value);
    }

    function startGpsWatch() {
      if (window.isSecureContext === false) {
        showError({ message: 'GPS requires HTTPS on a phone or tablet. Open the secure app link.' });
        return;
      }
      if (!navigator.geolocation) {
        showError({ message: 'This browser does not provide location access.' });
        return;
      }

      setGpsStatus('Waiting for GPS. Allow location access if prompted.');
      const staleAfterMs = 10_000;
      const options = { enableHighAccuracy: true, maximumAge: 0, timeout: 10_000 };
      const watchStartedAt = Date.now();
      let permissionDenied = false;
      let refreshPending = false;
      let lastRefreshAt = watchStartedAt;
      let lastSampleMeters = 0;
      let lastSampleTimeMs = 0;
      function takeGpsSample() {
        recordSample('');
        lastSampleMeters = totalDist;
        lastSampleTimeMs = Date.now();
      }
      function onFix(pos) {
        if (sessionEnded) return;
        if (!Number.isFinite(pos.timestamp) || pos.timestamp <= (lastPos?.ts ?? 0) ||
            Date.now() - pos.timestamp >= staleAfterMs) return;
        permissionDenied = false;
        try {
          showPosition(pos);
        } catch (err) {
          console.warn('GPS display update failed:', err);
        }
        if (!lastSampleTimeMs && lastPos) takeGpsSample();
      }

      function onWatchError(error) {
        if (sessionEnded) return;
        if (error.code === 1) permissionDenied = true;
        if (permissionDenied && error.code !== 1) return;
        if (error.code === 1 || !lastPos || Date.now() - lastPos.ts >= staleAfterMs) showError(error);
      }

      function refreshGpsWhenStale(now) {
        if (permissionDenied || document.hidden || now - (lastPos?.ts ?? watchStartedAt) < staleAfterMs) return;
        if (lastPos) speedEl.textContent = 'Speed: N/A';
        if (refreshPending || now - lastRefreshAt < staleAfterMs) return;
        setGpsStatus(lastPos ? 'No recent GPS position. Requesting a fresh fix…' : 'Still waiting for GPS. Requesting a fresh fix…');
        refreshPending = true;
        lastRefreshAt = now;
        navigator.geolocation.getCurrentPosition(pos => {
          refreshPending = false;
          onFix(pos);
        }, error => {
          refreshPending = false;
          onWatchError(error);
        }, options);
      }

      geoWatchId = navigator.geolocation.watchPosition(onFix, onWatchError, options);
      samplingIntervalId = setInterval(() => {
        if (sessionEnded) return;
        const now = Date.now();
        updateGpsFixDetails(now);
        refreshGpsWhenStale(now);
        if (!lastPos || samplingTable.at(-1)?.gpsTimestampMs === lastPos.ts) return;
        if (totalDist - lastSampleMeters >= 25 || now - lastSampleTimeMs >= 10_000) takeGpsSample();
      }, 2_000);
    }

    // ─────────────────────────────────────────────
    // Audio modes: Azure voice control OR continuous raw audio recording.
    // They are intentionally mutually exclusive.
    // ─────────────────────────────────────────────
