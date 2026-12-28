    const uploadNowBtn = document.getElementById('uploadNowButton');

    // 2) Helper to show a brief spinner state (you already have this)
    function withSpinner(btn, fn) {
      const orig = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner"></span> Uploading…';
      return fn()
        .catch(err => console.error('Manual upload failed:', err))
        .finally(() => {
          btn.disabled = false;
          btn.innerHTML = orig;
        });
    }

    // 3) Wire it all together
    uploadNowBtn.addEventListener('click', () => {
      withSpinner(uploadNowBtn, async () => {
        await runCloudUploads('manual');
        console.log('✔ All uploads complete');
      });
    });

    // Stop testing button
    const stopBtn = document.getElementById('stopTestingBtn');
    if (stopBtn) {
      stopBtn.addEventListener('click', (e) => withSpinner(stopBtn, () => stopTesting(e)));
    }

