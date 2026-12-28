    let recognizer = null;
    let recogniserRunning = false;

    let audioRecorder = null;
    let audioRecorderStream = null;
    let audioRecorderChunks = [];
    let audioRecordingRunning = false;
    let audioSegmentStartMs = 0;
    let audioSegmentTimerId = null;
    let audioRecordingUiTimerId = null;
    let audioRecordingStartedMs = 0;
    let audioSegmentSerial = 0;
    let audioStopPromise = null;
    let finalAudioZipBlob = null;
    let finalAudioZipName = '';

    const AUDIO_SEGMENT_MS = 5 * 60 * 1000;
    const AUDIO_BITRATE = 32000;
    const AUDIO_DB_NAME = 'AnnotatorAudioDB';
    const AUDIO_DB_VERSION = 1;
    const AUDIO_STORE = 'segments';

    function formatAudioClock(ms) {
      const totalSec = Math.max(0, Math.floor(ms / 1000));
      const h = String(Math.floor(totalSec / 3600)).padStart(2, '0');
      const m = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
      const sec = String(totalSec % 60).padStart(2, '0');
      return `${h}:${m}:${sec}`;
    }

    function formatAudioFileTime(ms) {
      const d = new Date(ms);
      const pad = n => String(n).padStart(2, '0');
      return `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
    }

    function setAudioModeUi() {
      const micBtn = document.getElementById('micToggle');
      if (micBtn) micBtn.textContent = recogniserRunning ? 'Stop voice control' : 'Start voice control';
      if (micLamp) micLamp.style.background = recogniserRunning ? '#f44336' : '#888';

      if (audioRecordToggle) {
        audioRecordToggle.textContent = audioRecordingRunning
          ? 'Stop continuous audio recording'
          : 'Start continuous audio recording';
      }
      if (recordingLamp) recordingLamp.style.background = audioRecordingRunning ? '#f44336' : '#888';

      if (!audioRecordingRunning && audioRecordingStatus) {
        audioRecordingStatus.textContent = 'Audio recording off';
      }
    }

    function updateAudioRecordingTimer() {
      if (!audioRecordingRunning || !audioRecordingStatus) return;
      const elapsed = Date.now() - audioRecordingStartedMs;
      audioRecordingStatus.textContent = `REC ${formatAudioClock(elapsed)} · 5 min segments`;
    }

    function openAudioDb() {
      return new Promise((resolve, reject) => {
        const req = indexedDB.open(AUDIO_DB_NAME, AUDIO_DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(AUDIO_STORE)) {
            const store = db.createObjectStore(AUDIO_STORE, { keyPath: 'id' });
            store.createIndex('session', 'session', { unique: false });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('Could not open audio IndexedDB'));
      });
    }

    async function saveAudioSegmentToDb(record) {
      const db = await openAudioDb();
      try {
        await new Promise((resolve, reject) => {
          const tx = db.transaction(AUDIO_STORE, 'readwrite');
          tx.objectStore(AUDIO_STORE).put(record);
          tx.oncomplete = resolve;
          tx.onerror = () => reject(tx.error || new Error('Audio segment IndexedDB write failed'));
          tx.onabort = () => reject(tx.error || new Error('Audio segment IndexedDB write aborted'));
        });
      } finally {
        db.close();
      }
    }

    async function getAudioSegmentsForSession() {
      const db = await openAudioDb();
      try {
        return await new Promise((resolve, reject) => {
          const tx = db.transaction(AUDIO_STORE, 'readonly');
          const idx = tx.objectStore(AUDIO_STORE).index('session');
          const req = idx.getAll(reportBaseName);
          req.onsuccess = () => {
            const rows = req.result || [];
            rows.sort((a, b) => a.segmentNo - b.segmentNo);
            resolve(rows);
          };
          req.onerror = () => reject(req.error || new Error('Could not read audio segments'));
        });
      } finally {
        db.close();
      }
    }

    async function clearAudioSegmentsForSession() {
      const rows = await getAudioSegmentsForSession();
      if (!rows.length) return;
      const db = await openAudioDb();
      try {
        await new Promise((resolve, reject) => {
          const tx = db.transaction(AUDIO_STORE, 'readwrite');
          const store = tx.objectStore(AUDIO_STORE);
          rows.forEach(r => store.delete(r.id));
          tx.oncomplete = resolve;
          tx.onerror = () => reject(tx.error || new Error('Could not clear uploaded audio segments'));
        });
      } finally {
        db.close();
      }
    }

    function chooseAudioMimeType() {
      const candidates = [
        'audio/webm;codecs=opus',
        'audio/ogg;codecs=opus',
        'audio/mp4;codecs=mp4a.40.2',
        'audio/mp4'
      ];
      for (const type of candidates) {
        if (window.MediaRecorder?.isTypeSupported?.(type)) return type;
      }
      return '';
    }

    function extensionForAudioMime(type) {
      const t = String(type || '').toLowerCase();
      if (t.includes('ogg')) return 'ogg';
      if (t.includes('mp4')) return 'm4a';
      return 'webm';
    }

    async function stopVoiceControl({ dispose = true } = {}) {
      if (!recognizer) {
        recogniserRunning = false;
        setAudioModeUi();
        return;
      }

      const r = recognizer;
      await new Promise(resolve => {
        if (!recogniserRunning) return resolve();
        try {
          r.stopContinuousRecognitionAsync(
            () => resolve(),
            err => {
              console.warn('Voice control stop error:', err);
              resolve();
            }
          );
        } catch (e) {
          console.warn('Voice control stop exception:', e);
          resolve();
        }
      });

      recogniserRunning = false;
      if (dispose) {
        try { r.close(); } catch { }
        if (recognizer === r) recognizer = null;
      }
      setAudioModeUi();
    }

    async function startVoiceControl() {
      if (audioRecordingRunning) {
        await stopContinuousAudioRecording();
      }

      if (!recognizer) {
        await initAzureSpeech();
      }
      if (!recognizer) throw new Error('Azure speech recognizer could not be initialized');
      if (recogniserRunning) return;

      await new Promise((resolve, reject) => {
        recognizer.startContinuousRecognitionAsync(
          () => resolve(),
          err => reject(err instanceof Error ? err : new Error(String(err)))
        );
      });
      recogniserRunning = true;
      setAudioModeUi();
    }

    async function startAudioSegment() {
      if (!audioRecordingRunning || !audioRecorderStream) return;

      const mimeType = chooseAudioMimeType();
      const options = { audioBitsPerSecond: AUDIO_BITRATE };
      if (mimeType) options.mimeType = mimeType;

      audioRecorderChunks = [];
      audioSegmentStartMs = Date.now();
      const thisSegmentNo = ++audioSegmentSerial;

      audioRecorder = new MediaRecorder(audioRecorderStream, options);
      audioRecorder.ondataavailable = e => {
        if (e.data && e.data.size > 0) audioRecorderChunks.push(e.data);
      };

      audioRecorder.onerror = e => {
        console.error('MediaRecorder error:', e.error || e);
        if (recordingLamp) recordingLamp.style.background = '#ffc107';
      };

      audioRecorder.onstop = async () => {
        const endMs = Date.now();
        const actualMime = audioRecorder?.mimeType || mimeType || audioRecorderChunks[0]?.type || 'audio/webm';
        const blob = new Blob(audioRecorderChunks, { type: actualMime });
        const ext = extensionForAudioMime(actualMime);
        const filename = `audio_${String(thisSegmentNo).padStart(4, '0')}_${formatAudioFileTime(audioSegmentStartMs)}-${formatAudioFileTime(endMs)}.${ext}`;

        try {
          if (blob.size > 0) {
            await saveAudioSegmentToDb({
              id: `${reportBaseName}:${String(thisSegmentNo).padStart(6, '0')}`,
              session: reportBaseName,
              segmentNo: thisSegmentNo,
              startMs: audioSegmentStartMs,
              endMs,
              mimeType: actualMime,
              filename,
              size: blob.size,
              blob
            });
            console.log(`✔ Audio segment saved locally: ${filename} (${blob.size} bytes)`);
          }
        } catch (err) {
          console.error('Failed to save audio segment locally:', err);
          if (recordingLamp) recordingLamp.style.background = '#ffc107';
        } finally {
          audioRecorderChunks = [];
          audioRecorder = null;
          if (audioRecordingRunning) {
            try { await startAudioSegment(); } catch (err) { console.error('Could not start next audio segment:', err); }
          }
        }
      };

      audioRecorder.start();
      clearTimeout(audioSegmentTimerId);
      audioSegmentTimerId = setTimeout(() => {
        if (audioRecorder && audioRecorder.state === 'recording') audioRecorder.stop();
      }, AUDIO_SEGMENT_MS);
    }

    async function startContinuousAudioRecording() {
      if (audioRecordingRunning) return;
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
        throw new Error('Continuous audio recording is not supported by this browser');
      }

      await stopVoiceControl({ dispose: true });

      audioRecorderStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: { ideal: 1 },
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        },
        video: false
      });

      audioRecordingRunning = true;
      audioRecordingStartedMs = Date.now();
      setAudioModeUi();
      updateAudioRecordingTimer();
      clearInterval(audioRecordingUiTimerId);
      audioRecordingUiTimerId = setInterval(updateAudioRecordingTimer, 1000);
      await startAudioSegment();
    }

    async function stopContinuousAudioRecording() {
      if (audioStopPromise) return audioStopPromise;
      if (!audioRecordingRunning && !audioRecorder) {
        setAudioModeUi();
        return;
      }

      audioStopPromise = (async () => {
        audioRecordingRunning = false;
        clearTimeout(audioSegmentTimerId);
        audioSegmentTimerId = null;
        clearInterval(audioRecordingUiTimerId);
        audioRecordingUiTimerId = null;

        if (audioRecorder && audioRecorder.state !== 'inactive') {
          await new Promise(resolve => {
            const current = audioRecorder;
            const originalStop = current.onstop;
            current.onstop = async ev => {
              try { if (originalStop) await originalStop.call(current, ev); }
              finally { resolve(); }
            };
            try { current.stop(); } catch { resolve(); }
          });
        }

        if (audioRecorderStream) {
          try { audioRecorderStream.getTracks().forEach(t => t.stop()); } catch { }
          audioRecorderStream = null;
        }
        setAudioModeUi();
      })();

      try {
        await audioStopPromise;
      } finally {
        audioStopPromise = null;
      }
    }

    document.getElementById('micToggle').onclick = async () => {
      try {
        if (recogniserRunning) await stopVoiceControl({ dispose: true });
        else await startVoiceControl();
      } catch (err) {
        console.error('Voice control toggle failed:', err);
        if (micLamp) micLamp.style.background = '#ffc107';
        alert(`Voice control could not start: ${err.message || err}`);
      }
    };

    audioRecordToggle?.addEventListener('click', async () => {
      try {
        if (audioRecordingRunning) await stopContinuousAudioRecording();
        else await startContinuousAudioRecording();
      } catch (err) {
        console.error('Continuous audio recording toggle failed:', err);
        if (recordingLamp) recordingLamp.style.background = '#ffc107';
        if (audioRecordingStatus) audioRecordingStatus.textContent = 'Audio recording error';
        alert(`Continuous audio recording could not start: ${err.message || err}`);
      }
    });

    setAudioModeUi();

