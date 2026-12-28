
    /* --- Chime audio setup --- */
    let audioCtx = null;
    let chimeBus = null; // master gain for chimes

    function initAudioOnce() {
      if (audioCtx) return;
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      chimeBus = audioCtx.createGain();
      chimeBus.gain.value = 0.08;       // overall chime volume
      chimeBus.connect(audioCtx.destination);
    }

    /* Unlock the AudioContext on first user gesture */
    ['click', 'touchstart', 'keydown'].forEach(evt => {
      window.addEventListener(evt, () => {
        initAudioOnce();
        if (audioCtx.state === 'suspended') audioCtx.resume();
      }, { once: true, passive: true });
    });

    /* --- Success audio (ascending 3-note arpeggio) --- */
    function playSuccess(kind = 'normal') {
      if (!audioCtx || audioCtx.state !== 'running') return;

      const now = audioCtx.currentTime;

      // Base pitches (C major-ish)
      const notes = (kind === 'red')
        ? [659.25, 783.99, 987.77]   // E5, G5, B5 – a bit brighter for red
        : [523.25, 659.25, 783.99];  // C5, E5, G5

      const dur = 0.08;      // each pip
      const gap = 0.04;      // tiny space between pips
      const peak = 0.22;     // envelope peak
      const tail = 0.0001;   // end level

      notes.forEach((hz, i) => {
        const t0 = now + i * (dur + gap);
        const osc = audioCtx.createOscillator();
        const env = audioCtx.createGain();

        // slightly bell-like: sine + tiny frequency dip
        osc.type = 'sine';
        osc.frequency.setValueAtTime(hz, t0);
        osc.frequency.exponentialRampToValueAtTime(hz * 0.98, t0 + dur * 0.5);

        // quick attack/decay envelope
        env.gain.setValueAtTime(tail, t0);
        env.gain.linearRampToValueAtTime(peak, t0 + 0.01);
        env.gain.exponentialRampToValueAtTime(tail, t0 + dur);

        osc.connect(env).connect(chimeBus);
        osc.start(t0);
        osc.stop(t0 + dur + 0.02);
      });
    }
  