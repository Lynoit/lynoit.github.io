    function showEndSessionConfirmation() {
      return new Promise(resolve => {
        // Remove any stale end-session overlay before showing the confirmation card.
        const oldOverlay = document.getElementById('endSessionOverlay');
        if (oldOverlay) oldOverlay.remove();

        const overlay = document.createElement('div');
        overlay.id = 'endSessionOverlay';
        overlay.innerHTML = `
          <div id="endSessionCard">
            <h2>End test session?</h2>
            <div id="endSessionStatus">This will stop logging and upload all remaining session data.</div>
            <div id="endSessionDetail">The session will remain active if you cancel.</div>
            <div id="endSessionConfirmActions">
              <button id="cancelEndSessionBtn" type="button" class="bigButton blueButton">Cancel</button>
              <button id="confirmEndSessionBtn" type="button" class="bigButton redButton">End test</button>
            </div>
          </div>`;

        document.body.appendChild(overlay);

        const cancelBtn = document.getElementById('cancelEndSessionBtn');
        const confirmBtn = document.getElementById('confirmEndSessionBtn');
        let resolved = false;

        const finish = result => {
          if (resolved) return;
          resolved = true;
          document.removeEventListener('keydown', onKeyDown);
          overlay.remove();
          resolve(result);
        };

        const onKeyDown = e => {
          if (e.key === 'Escape') finish(false);
          if (e.key === 'Enter') finish(true);
        };

        cancelBtn?.addEventListener('click', () => finish(false));
        confirmBtn?.addEventListener('click', () => finish(true));
        document.addEventListener('keydown', onKeyDown);

        // Put focus on the safe choice by default.
        setTimeout(() => cancelBtn?.focus(), 0);
      });
    }

    function showEndSessionOverlay() {
      let overlay = document.getElementById('endSessionOverlay');
      if (overlay) return overlay;

      overlay = document.createElement('div');
      overlay.id = 'endSessionOverlay';
      overlay.innerHTML = `
        <div id="endSessionCard">
          <h2>Ending session...</h2>
          <div id="endSessionStatus">Preparing final data</div>
          <div id="endSessionProgressOuter"><div id="endSessionProgressInner"></div></div>
          <div id="endSessionDetail"></div>
          <ol id="endSessionSteps">
            <li id="endStepAudioStop">Waiting: finalize audio recording</li>
            <li id="endStepAudioZip">Waiting: create audio ZIP</li>
            <li id="endStepJson">Waiting: upload JSON</li>
            <li id="endStepXlsx">Waiting: upload XLSX</li>
            <li id="endStepDriveTrace">Waiting: upload GPS trace</li>
            <li id="endStepVideo">Waiting: upload session video</li>
            <li id="endStepAudioUpload">Waiting: upload audio ZIP</li>
          </ol>
          <button id="retryAudioUploadBtn" class="bigButton blueButton" style="display:none;margin-top:16px;">Retry audio upload</button>
        </div>`;
      document.body.appendChild(overlay);
      return overlay;
    }

    function updateEndSessionUi(status, detail = '', pct = null) {
      const statusEl = document.getElementById('endSessionStatus');
      const detailEl = document.getElementById('endSessionDetail');
      const bar = document.getElementById('endSessionProgressInner');
      if (statusEl) statusEl.textContent = status;
      if (detailEl) detailEl.textContent = detail;
      if (bar && pct != null) bar.style.width = `${Math.max(0, Math.min(100, pct))}%`;
    }

    function setEndStep(id, text, state = 'working') {
      const el = document.getElementById(id);
      if (!el) return;
      const prefix = state === 'done' ? '✓' : state === 'error' ? '⚠' : state === 'skip' ? '–' : '⏳';
      el.textContent = `${prefix} ${text}`;
    }

    async function createAudioZipBlob() {
      const segments = await getAudioSegmentsForSession();
      if (!segments.length) return { blob: null, count: 0, totalBytes: 0 };

      const zip = new JSZip();
      let totalBytes = 0;
      segments.forEach(seg => {
        totalBytes += Number(seg.size) || seg.blob?.size || 0;
        zip.file(seg.filename, seg.blob, { binary: true, compression: 'STORE' });
      });

      zip.file('audio_manifest.json', JSON.stringify({
        schemaVersion: 1,
        reportBaseName,
        createdAt: new Date().toISOString(),
        segmentDurationTargetSeconds: AUDIO_SEGMENT_MS / 1000,
        bitrateTarget: AUDIO_BITRATE,
        segments: segments.map(seg => ({
          segmentNo: seg.segmentNo,
          filename: seg.filename,
          startTime: new Date(seg.startMs).toISOString(),
          endTime: new Date(seg.endMs).toISOString(),
          mimeType: seg.mimeType,
          size: seg.size
        }))
      }, null, 2));

      const blob = await zip.generateAsync(
        { type: 'blob', compression: 'STORE' },
        meta => updateEndSessionUi('Creating audio ZIP...', `${Math.round(meta.percent)}%`, 10 + meta.percent * 0.20)
      );
      return { blob, count: segments.length, totalBytes };
    }

    function uploadBlobWithProgress(uploadUrl, blob, contentType, onProgress) {
      return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('PUT', uploadUrl, true);
        xhr.setRequestHeader('x-ms-blob-type', 'BlockBlob');
        xhr.setRequestHeader('Content-Type', contentType);
        xhr.upload.onprogress = e => {
          if (e.lengthComputable && onProgress) onProgress(e.loaded, e.total);
        };
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) resolve();
          else reject(new Error(`Upload failed: ${xhr.status} ${xhr.statusText}`));
        };
        xhr.onerror = () => reject(new Error('Network error during upload'));
        xhr.onabort = () => reject(new Error('Upload aborted'));
        xhr.send(blob);
      });
    }

    async function uploadFinalAudioZip() {
      if (!finalAudioZipBlob) return false;
      finalAudioZipName = `${reportBaseName}_audio.zip`;
      const uploadUrl = annotatorBlobUrl(finalAudioZipName);

      if (!navigator.onLine) throw new Error('Offline - audio ZIP remains stored locally');

      await uploadBlobWithProgress(uploadUrl, finalAudioZipBlob, 'application/zip', (loaded, total) => {
        const pct = total > 0 ? loaded / total : 0;
        const mbLoaded = (loaded / 1024 / 1024).toFixed(1);
        const mbTotal = (total / 1024 / 1024).toFixed(1);
        updateEndSessionUi('Uploading audio ZIP...', `${mbLoaded} MB / ${mbTotal} MB`, 70 + pct * 29);
      });

      await clearAudioSegmentsForSession();
      console.log(`✔ Uploaded audio ZIP as ${finalAudioZipName}`);
      return true;
    }

    // 1) Grab the existing Upload button
