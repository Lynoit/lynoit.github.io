    function checkUploadEligibility() {
      uploadsEnabled = sessionRole === 'Slave' ? Boolean(lastPos) : totalDist >= 100 || logTable.length > 0;
      const btn = document.getElementById('uploadNowButton');
      if (btn) btn.disabled = !uploadsEnabled; // optional UX: grey out button until allowed
    }

    function markDirty() { isDirty = true; }
    function markClean() { isDirty = false; }

    function formatAppStartTimestamp() {
      const d = appStartTime;
      const pad = n => String(n).padStart(2, '0');
      const YYYY = d.getFullYear();
      const MM = pad(d.getMonth() + 1);
      const DD = pad(d.getDate());
      const hh = pad(d.getHours());
      const mm = pad(d.getMinutes());
      const ss = pad(d.getSeconds());
      return `${YYYY}-${MM}-${DD}_${hh}${mm}${ss}`;
    }

    let lastXlsxUploadMs = 0;

    function formatMinutesAgo(ms) {
      if (!ms) return 'never';
      const mins = Math.floor((Date.now() - ms) / 60000); // milliseconds → minutes
      if (mins === 0) return 'just now';
      if (mins === 1) return '1 minute ago';
      return `${mins} minutes ago`;
    }

    function nudge(el) {
      if (!el) return;
      el.classList.add('updated');
      setTimeout(() => el.classList.remove('updated'), 250);
    }

    function updateUploadAgo() {
      const el = document.getElementById('xlsxAgo');
      if (!el) return;
      el.textContent = `Last upload: ${formatMinutesAgo(lastXlsxUploadMs)}`;
      nudge(el);
    }

    const reportId = Array.from(crypto.getRandomValues(new Uint8Array(12)),
      byte => byte.toString(16).padStart(2, '0')).join('');
    const reportBaseName = `Annotator_report_${formatAppStartTimestamp()}_${reportId}`;

    window.addEventListener('beforeunload', e => {
      if (!isDirty) return;
      e.preventDefault();
      e.returnValue = '';
    });

    toggleBtn.onclick = () => {
      const exp = sidebar.classList.toggle('expanded');
      sidebar.classList.toggle('collapsed', !exp);
      toggleBtn.setAttribute('aria-expanded', exp);
    };


