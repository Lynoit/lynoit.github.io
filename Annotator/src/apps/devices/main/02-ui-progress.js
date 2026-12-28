    function setStatus(text, isError = false) {
      const el = document.getElementById('status');
      el.textContent = text;
      el.classList.toggle('error', isError);
    }

    function setReadProgress(done, total) {
      const progress = document.getElementById('read-progress');
      const fill = document.getElementById('read-progress-fill');
      if (!progress || !fill) return;

      const safeTotal = Math.max(1, Number(total) || 1);
      const safeDone = Math.max(0, Math.min(safeTotal, Number(done) || 0));
      const percent = (safeDone / safeTotal) * 100;

      progress.classList.add('visible');
      progress.setAttribute('aria-valuenow', String(Math.round(percent)));
      fill.style.width = percent + '%';
      setStatus(`Analyzing test data files ${safeDone} / ${safeTotal}…`);
    }

    function hideReadProgress() {
      const progress = document.getElementById('read-progress');
      const fill = document.getElementById('read-progress-fill');
      if (progress) {
        progress.classList.remove('visible');
        progress.setAttribute('aria-valuenow', '0');
      }
      if (fill) fill.style.width = '0%';
    }


    function setAutoMapProgress(done, total) {
      const wrap = document.getElementById('auto-map-progress-wrap');
      const progress = document.getElementById('auto-map-progress');
      const fill = document.getElementById('auto-map-progress-fill');
      const label = document.getElementById('auto-map-progress-label');
      if (!wrap || !progress || !fill || !label) return;

      const safeTotal = Math.max(1, Number(total) || 1);
      const safeDone = Math.max(0, Math.min(safeTotal, Number(done) || 0));
      const percent = (safeDone / safeTotal) * 100;

      wrap.classList.add('visible');
      progress.setAttribute('aria-valuenow', String(Math.round(percent)));
      fill.style.width = percent + '%';
      label.textContent = 'Automatic mapping of devices';
    }

    function finishAutoMapProgress(total) {
      hideAutoMapProgress();
    }

    function hideAutoMapProgress() {
      const wrap = document.getElementById('auto-map-progress-wrap');
      const progress = document.getElementById('auto-map-progress');
      const fill = document.getElementById('auto-map-progress-fill');
      const label = document.getElementById('auto-map-progress-label');
      if (wrap) wrap.classList.remove('visible');
      if (progress) progress.setAttribute('aria-valuenow', '0');
      if (fill) fill.style.width = '0%';
      if (label) label.textContent = 'Automatic mapping of devices';
    }

