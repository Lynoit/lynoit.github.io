    async function ensureMotionAccess() {
      try {
        if (
          typeof DeviceMotionEvent !== 'undefined' &&
          typeof DeviceMotionEvent.requestPermission === 'function'
        ) {
          const result = await DeviceMotionEvent.requestPermission();
          motionPermissionGranted = (result === 'granted');
          if (!motionPermissionGranted) {
            console.warn('Device motion permission denied');
            return false;
          }
        } else {
          motionPermissionGranted = true;
        }

        if (!motionListening) {
          window.addEventListener('devicemotion', handleDeviceMotion, { passive: true });
          motionListening = true;
        }

        return true;
      } catch (err) {
        console.error('Failed to enable device motion:', err);
        return false;
      }
    }

    function stopMotionAccess() {
      if (motionListening) {
        window.removeEventListener('devicemotion', handleDeviceMotion);
        motionListening = false;
      }
    }

