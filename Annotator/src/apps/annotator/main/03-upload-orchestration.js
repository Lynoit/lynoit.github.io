    function runCloudUploads(reason = 'auto') {
      if (!uploadsEnabled || sessionEnded) return Promise.resolve();

      if (uploadInFlight) {
        pendingUploadAfterCurrent = true;
        return uploadInFlight;
      }

      uploadInFlight = (async () => {
        for (const upload of [uploadMinimalJsonToAzure, uploadWorkbookToAzure]) {
          try {
            await upload();
          } catch (error) {
            console.error(`Report upload failed (${reason}):`, error);
          }
        }
        lastUploadTime = Date.now();
      })().finally(() => {
        uploadInFlight = null;
        if (pendingUploadAfterCurrent) {
          pendingUploadAfterCurrent = false;
          void runCloudUploads('queued');
        }
      });
      return uploadInFlight;
    }

    function triggerImmediateUploadOnNewIssue() {
      checkUploadEligibility();
      if (!uploadsEnabled) return;
      runCloudUploads('new-issue');
    }

    // ── Whitelist of road types we care about ──
