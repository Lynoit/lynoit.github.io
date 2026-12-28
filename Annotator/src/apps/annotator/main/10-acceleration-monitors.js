    function handleDeviceMotion(event) {
      // Prefer gravity-free acceleration
      let ax = event.acceleration?.x;
      let ay = event.acceleration?.y;
      let az = event.acceleration?.z;

      // Fallback if acceleration is null
      if (ax == null || ay == null || az == null) {
        ax = event.accelerationIncludingGravity?.x ?? 0;
        ay = event.accelerationIncludingGravity?.y ?? 0;
        az = event.accelerationIncludingGravity?.z ?? 0;

        // Very slow baseline tracker to remove static gravity/bias
        const alphaBase = 0.02;
        accelBaseline.x = (1 - alphaBase) * accelBaseline.x + alphaBase * ax;
        accelBaseline.y = (1 - alphaBase) * accelBaseline.y + alphaBase * ay;
        accelBaseline.z = (1 - alphaBase) * accelBaseline.z + alphaBase * az;

        ax -= accelBaseline.x;
        ay -= accelBaseline.y;
        az -= accelBaseline.z;
      }

      // Smooth slightly to suppress sensor noise
      const alpha = 0.25;
      accelSmoothed.x = (1 - alpha) * accelSmoothed.x + alpha * ax;
      accelSmoothed.y = (1 - alpha) * accelSmoothed.y + alpha * ay;
      accelSmoothed.z = (1 - alpha) * accelSmoothed.z + alpha * az;

      // Portrait, upright, back camera forward:
      // lateral ~ x
      // longitudinal ~ z or -z depending on sign convention
      const lateral = accelSmoothed.x;
      const longitudinal = -accelSmoothed.z; // flip if road test shows opposite sign

      currentAccel = {
        x: accelSmoothed.x,
        y: accelSmoothed.y,
        z: accelSmoothed.z,
        lateral,
        longitudinal,
        ts: Date.now()
      };

      checkAutoAccelerationIssues();
    }

    function checkAutoAccelerationIssues() {
      const now = Date.now();

      if (
        accelAutoState.lateralEnabled &&
        Math.abs(currentAccel.lateral) >= accelAutoState.lateralThreshold &&
        now - accelAutoState.lastLateralLogTs >= accelAutoState.cooldownMs
      ) {
        document.getElementById('textBox').value =
          `Auto lateral acceleration event: ${currentAccel.lateral.toFixed(2)} m/s² (threshold ${accelAutoState.lateralThreshold.toFixed(2)})`;

        logButton('Auto lateral acceleration threshold exceeded', true);
        accelAutoState.lastLateralLogTs = now;
      }

      if (
        accelAutoState.longitudinalEnabled &&
        Math.abs(currentAccel.longitudinal) >= accelAutoState.longitudinalThreshold &&
        now - accelAutoState.lastLongitudinalLogTs >= accelAutoState.cooldownMs
      ) {
        document.getElementById('textBox').value =
          `Auto longitudinal acceleration event: ${currentAccel.longitudinal.toFixed(2)} m/s² (threshold ${accelAutoState.longitudinalThreshold.toFixed(2)})`;

        logButton('Auto longitudinal acceleration threshold exceeded', true);
        accelAutoState.lastLongitudinalLogTs = now;
      }
    }

    function initAccelMonitorUi() {
      const latToggle = document.getElementById('autoLatToggle');
      const lonToggle = document.getElementById('autoLonToggle');
      const latThr = document.getElementById('autoLatThreshold');
      const lonThr = document.getElementById('autoLonThreshold');
      const live = document.getElementById('accelLiveReadout');

      latToggle?.addEventListener('change', async () => {
        accelAutoState.lateralEnabled = latToggle.checked;
        accelAutoState.lateralThreshold = Number(latThr.value) || 0;
        if (latToggle.checked) await ensureMotionAccess();
      });

      lonToggle?.addEventListener('change', async () => {
        accelAutoState.longitudinalEnabled = lonToggle.checked;
        accelAutoState.longitudinalThreshold = Number(lonThr.value) || 0;
        if (lonToggle.checked) await ensureMotionAccess();
      });

      latThr?.addEventListener('input', () => {
        accelAutoState.lateralThreshold = Number(latThr.value) || 0;
      });

      lonThr?.addEventListener('input', () => {
        accelAutoState.longitudinalThreshold = Number(lonThr.value) || 0;
      });

      setInterval(() => {
        if (!live) return;
        live.textContent =
          `Lateral: ${currentAccel.lateral.toFixed(2)} m/s² | ` +
          `Longitudinal: ${currentAccel.longitudinal.toFixed(2)} m/s²`;
      }, 250);
    }

