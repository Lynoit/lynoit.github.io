
    // 1) pull in questions from CSV
    function loadMetaQueries() {
      console.log('⏳ loading meta-questions…');
      return fetch('config/Metaqueries.csv')
        .then(r => {
          if (!r.ok) throw new Error('CSV not found');
          return r.text();
        })
        .then(csv => {
          const { data } = Papa.parse(csv, { header: true, skipEmptyLines: true });
          return data.map(r => r.question).filter(q => q);
        });
    }

    // 2) build the form fields
    function startLaunchFlow() {
      const form = document.getElementById('metaForm');
      const submit = form.querySelector('button[type=submit]');
      const skipBtn = document.getElementById('skipButton');
      let questions = [];
      let launched = false;

      function launchSession() {
        if (launched) return;
        launched = true;
        sessionRole = document.getElementById('sessionRole').value;
        wantsSessionVideo = document.getElementById('recordSessionVideo').checked;
        window.metaAnswers['Session mode'] = sessionRole;
        document.getElementById('metaOverlay').style.display = 'none';
        renderMetaTable();
        try {
          startApp();
        } catch (error) {
          console.error('Session startup failed:', error);
          document.getElementById('gpsStatus').textContent = 'Session startup failed. Reload the page and try again.';
        }
      }

      // Wire up the Skip button
      skipBtn.addEventListener('click', () => {
        // Populate defaults
        window.metaAnswers = {};
        questions.forEach(q => {
          window.metaAnswers[q] = 'Not filled in';
        });

        launchSession();
      });

      // Inject question inputs just before the submit button
      loadMetaQueries().then(loadedQuestions => {
        if (launched) return;
        questions = loadedQuestions;
        questions.forEach((q, i) => {
          const lbl = document.createElement('label');
          lbl.htmlFor = `mq-${i}`;
          lbl.textContent = q;

          const inp = document.createElement('input');
          inp.type = 'text';
          inp.id = `mq-${i}`;
          inp.name = q;
          inp.required = true;

          form.insertBefore(lbl, submit);
          form.insertBefore(inp, submit);
        });
      }).catch(err => console.warn('Test details unavailable:', err));

      // Handle the OK (submit) action
      form.addEventListener('submit', e => {
        e.preventDefault();
        window.metaAnswers = {};
        questions.forEach(q => {
          window.metaAnswers[q] = form.elements[q].value.trim();
        });

        launchSession();
      });
    }

    // 3) show the answers in your new table
    function renderMetaTable() {
      const tbl = document.getElementById('metaTable');
      Object.entries(window.metaAnswers).forEach(([q, a]) => {
        const row = document.createElement('tr');
        row.insertCell().textContent = q;
        row.insertCell().textContent = a;
        tbl.appendChild(row);
      });
    }

    startLaunchFlow();
  
