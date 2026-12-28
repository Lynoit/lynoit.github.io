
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
          const qs = data.map(r => r.question).filter(q => q);
          renderMetaForm(qs);
        });
    }

    // 2) build the form fields
    function renderMetaForm(questions) {
      const form = document.getElementById('metaForm');
      const submit = form.querySelector('button[type=submit]');
      const skipBtn = document.getElementById('skipButton');

      function launchSession() {
        sessionRole = document.getElementById('sessionRole').value;
        wantsSessionVideo = document.getElementById('recordSessionVideo').checked;
        window.metaAnswers['Session mode'] = sessionRole;
        document.getElementById('metaOverlay').style.display = 'none';
        renderMetaTable();
        void startApp();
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
      questions.forEach((q, i) => {
        const lbl = document.createElement('label');
        lbl.htmlFor = `mq-${i}`;
        lbl.textContent = q;

        const inp = document.createElement('input');
        inp.id = `mq-${i}`;
        inp.name = q;
        inp.required = true;

        form.insertBefore(lbl, submit);
        form.insertBefore(inp, submit);
      });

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

    function startLaunchFlow() {
      loadMetaQueries().catch(err => {
        console.error('MetaQueries load failed:', err);
        renderMetaForm([]);
      });
    }

    window.addEventListener('load', startLaunchFlow);
  
