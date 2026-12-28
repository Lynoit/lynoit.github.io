    function loadCorrections() {
      return fetch('config/corrections.csv')
        .then(r => r.ok ? r.text() : Promise.reject('CSV load failed'))
        .then(csv => {
          const { data } = Papa.parse(csv, { header: true, skipEmptyLines: true });
          data.forEach(({ misheard, correct }) => {
            if (misheard && correct) corrections[misheard.trim().toLowerCase()] = correct.trim();
          });
        });
    }

    function applyCorrections(text) {
      return text.replace(/\b\w+\b/g, w => corrections[w.toLowerCase()] || w);
    }

    function handlePhaseForAutoIssue(newPhase) {
      const now = Date.now();

      // First ever phase: just initialize, no issue
      if (lastLoggedPhase === null) {
        lastLoggedPhase = newPhase;
        phaseCandidate = null;
        phaseCandidateSince = 0;
        return;
      }

      // No change vs accepted phase → clear any pending candidate
      if (newPhase === lastLoggedPhase) {
        phaseCandidate = null;
        phaseCandidateSince = 0;
        return;
      }

      // Phase differs: start (or continue) candidate timer
      if (phaseCandidate !== newPhase) {
        phaseCandidate = newPhase;
        phaseCandidateSince = now;
        return; // not stable long enough yet
      }

      // Candidate is still the same; has it been stable long enough?
      if ((now - phaseCandidateSince) >= PHASE_HYST_MS) {
        // Commit the change
        lastLoggedPhase = phaseCandidate;

        // Log it as a normal (non-red) issue
        logButton(`Phase changed to ${lastLoggedPhase}`, false);

        // Reset candidate
        phaseCandidate = null;
        phaseCandidateSince = 0;
      }
    }

    function formatLocalTimestamp(d = new Date()) {
      const pad = (n, w = 2) => String(n).padStart(w, '0');
      return (
        `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
        `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.` +
        `${pad(d.getMilliseconds(), 3)}`
      );
    }

    function formatLocalTimestamp(d = new Date()) {
      // Always handle undefined / non-Date input safely
      const dt = (d instanceof Date) ? d : new Date(d);

      const pad = n => String(n).padStart(2, '0');
      const YYYY = dt.getFullYear();
      const MM = pad(dt.getMonth() + 1);
      const DD = pad(dt.getDate());
      const hh = pad(dt.getHours());
      const mm = pad(dt.getMinutes());
      const ss = pad(dt.getSeconds());

      return `${YYYY}-${MM}-${DD} ${hh}:${mm}:${ss}`;
    }

    function updateCountryTable() {
      const countryDistancesFromSampling = buildDistanceSummaryFromSampling('country');

      let html = `
    <tr>
      <th>Country</th>
      <th>Distance (km)</th>
      <th>Distance (%)</th>
      <th>No of issues</th>
    </tr>`;

      const countriesToShow = Object.keys(countryDistancesFromSampling);

      if (countriesToShow.length === 0) {
        html += `<tr><td colspan="4">&nbsp;</td></tr>`;
        countryTable.innerHTML = html;
        return;
      }

      countriesToShow.forEach(c => {
        const meters = countryDistancesFromSampling[c] || 0;
        const km = (meters / 1000).toFixed(1);
        const pct = totalDist > 0
          ? ((meters / totalDist) * 100).toFixed(1)
          : '0.0';
        const count = countryRedCounts[c] || 0;

        html += `
      <tr>
        <td>${c}</td>
        <td>${km}</td>
        <td>${pct}%</td>
        <td>${count}</td>
      </tr>`;
      });

      countryTable.innerHTML = html;
    }

    function stripHotWord(text) {
      const match = text.match(/^\s*annotator[,:]?\s*/i);   // any leading spaces
      if (!match) return null;                              // ← hot‑word not found
      return text.slice(match[0].length).trim();            // rest of the phrase
    }

    async function initAzureSpeech() {
      console.log('initAzureSpeech started');
      const warn = msg => console.warn('Speech init:', msg);

      if (!window.SpeechSDK) {
        warn('SpeechSDK global missing – script failed to load?');
        micLamp.style.background = '#ffc107';
        return;
      }

      try {
        const speechConfig = SpeechSDK.SpeechConfig.fromSubscription(
          AZURE_KEY, AZURE_REGION
        );
        speechConfig.speechRecognitionLanguage = 'en-US';
        speechConfig.setProperty(
          SpeechSDK.PropertyId.SpeechServiceResponse_PostProcessingOption,
          'TrueText'
        );

        const audioConfig = SpeechSDK.AudioConfig.fromDefaultMicrophoneInput();
        recognizer = new SpeechSDK.SpeechRecognizer(speechConfig, audioConfig);
      } catch (e) {
        warn(e);
        recognizer = null;
        micLamp.style.background = '#ffc107';
        return;
      }

      recognizer.sessionStarted = () => {
        recogniserRunning = true;
        setAudioModeUi();
      };
      recognizer.sessionStopped = () => {
        recogniserRunning = false;
        setAudioModeUi();
      };
      recognizer.canceled = (_, e) => {
        warn('Canceled: ' + e.errorDetails);
        recogniserRunning = false;
        micLamp.style.background = '#ffc107';
      };

      recognizer.recognizing = (_, e) => {
        const draft = stripHotWord(e.result.text);
        if (draft) {
          textBox.value = draft + ' [draft]';
        }
      };

      recognizer.recognized = (_, e) => {
        if (e.result.reason !== SpeechSDK.ResultReason.RecognizedSpeech) return;
        const cleaned = stripHotWord(e.result.text);
        if (cleaned) {
          textBox.value = cleaned;
          logButton('Manual annotation', false);
        }
      };
    }

    /* ─────────────────────────────────────────────
       OSM / speed-limit helpers
       ───────────────────────────────────────────── */

