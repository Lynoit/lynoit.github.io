    function resortTriToggles() {
      const groups = document.querySelectorAll('#buttonGroups .button-group');

      groups.forEach(group => {
        // only tri-state toggles (we’ll tag them in buildButtons)
        const triButtons = Array.from(
          group.querySelectorAll('button[data-toggle-kind="tri"]')
        );
        if (triButtons.length === 0) return;

        triButtons.sort((a, b) => {
          const sigA = a.dataset.signal;
          const sigB = b.dataset.signal;

          const stateA = toggleState[sigA]; // "Not tested" / "No" / "Yes"
          const stateB = toggleState[sigB];

          const rankA = stateA === 'Not tested' ? 0 : 1;
          const rankB = stateB === 'Not tested' ? 0 : 1;

          if (rankA !== rankB) return rankA - rankB;

          // same rank → keep original CSV order
          const orderA = Number(a.dataset.order || 0);
          const orderB = Number(b.dataset.order || 0);
          return orderA - orderB;
        });

        // remove and append back in sorted order
        triButtons.forEach(btn => group.removeChild(btn));
        triButtons.forEach(btn => group.appendChild(btn));
      });
    }

    function updateKpiUsageLabels() {
      const groups = document.querySelectorAll('#buttonGroups .button-group');

      groups.forEach(group => {
        const groupKey = group.dataset.groupKey;
        const groupCount = groupUsageCounts[groupKey] || 0;

        const headerBtn = group.querySelector('.group-header');
        if (headerBtn) {
          const baseLabel = headerBtn.dataset.baseLabel || groupKey;
          headerBtn.textContent = `${baseLabel} (${groupCount})`;
        }

        const sortableButtons = group.querySelectorAll('button[data-usage-sortable="1"]');
        sortableButtons.forEach(btn => {
          const baseLabel = btn.dataset.baseLabel || '';
          const logName = btn.dataset.logName || baseLabel;
          const key = getButtonCountKey(groupKey, logName);
          const count = buttonUsageCounts[key] || 0;
          btn.textContent = `${baseLabel} (${count})`;
        });
      });
    }

    function sortKpiButtonsWithinGroup(groupEl) {
      const sortableButtons = Array.from(
        groupEl.querySelectorAll('button[data-usage-sortable="1"]')
      );

      sortableButtons.sort((a, b) => {
        const groupKey = groupEl.dataset.groupKey;

        const keyA = getButtonCountKey(groupKey, a.dataset.logName || a.dataset.baseLabel);
        const keyB = getButtonCountKey(groupKey, b.dataset.logName || b.dataset.baseLabel);

        const countA = buttonUsageCounts[keyA] || 0;
        const countB = buttonUsageCounts[keyB] || 0;

        if (countB !== countA) return countB - countA;

        return Number(a.dataset.originalOrder) - Number(b.dataset.originalOrder);
      });

      sortableButtons.forEach(btn => groupEl.appendChild(btn));
    }

    function sortKpiGroups() {
      const buttonGroupsEl = document.getElementById('buttonGroups');
      if (!buttonGroupsEl) return;

      const groups = Array.from(buttonGroupsEl.querySelectorAll('.button-group'));

      groups.sort((a, b) => {
        const groupA = a.dataset.groupKey;
        const groupB = b.dataset.groupKey;

        const countA = groupUsageCounts[groupA] || 0;
        const countB = groupUsageCounts[groupB] || 0;

        if (countB !== countA) return countB - countA;

        return Number(a.dataset.originalOrder) - Number(b.dataset.originalOrder);
      });

      groups.forEach(group => buttonGroupsEl.appendChild(group));
    }

    function registerKpiUsage(groupKey, logName) {
      const key = getButtonCountKey(groupKey, logName);

      buttonUsageCounts[key] = (buttonUsageCounts[key] || 0) + 1;
      groupUsageCounts[groupKey] = (groupUsageCounts[groupKey] || 0) + 1;

      const groupEl = document.querySelector(
        `#buttonGroups .button-group[data-group-key="${CSS.escape(groupKey)}"]`
      );

      if (groupEl) {
        updateKpiUsageLabels();
        sortKpiButtonsWithinGroup(groupEl);
        sortKpiGroups();
      }
    }

    // Build buttons from CSV using fetch + PapaParse
    function buildButtons(csvFile = 'KPI_buttons.csv') {
      // Track every button setup used during this session
      usedButtonSetups.add(csvFile);

      const buttonGroups = document.getElementById('buttonGroups');
      buttonGroups.innerHTML = '';
      toggleDefs = []; // reset on rebuild
      toggleNotes = {}; // reset all notes when loading a new button config
      Object.keys(triToggleTouched).forEach(k => delete triToggleTouched[k]);

      groupOriginalOrder = 0;
      buttonOriginalOrder = 0;

      fetch('config/' + csvFile)
        .then(r => {
          if (!r.ok) throw new Error(`Failed to load ${csvFile}: ${r.status} ${r.statusText}`);
          return r.text();
        })
        .then(csvText => {
          const { data, errors } = Papa.parse(csvText, { header: true, skipEmptyLines: true });
          if (errors?.length) console.error('CSV parse errors:', errors);

          const groups = {};  // { groupKey: <div.button-group> }

          data.forEach(row => {
            // --- normalize all CSV fields (trim + sane defaults) ---
            // For NOA buttons, apply a special horizontal layout class
            if (csvFile === 'NOA_buttons.csv') {
              document.querySelector('.button-group')?.classList.add('horizontal-wrap');
            }
            const groupKey = String(row.group ?? '').trim();
            const label = String(row.label ?? '').trim();
            const cssClass = String(row.cssClass ?? '').trim();
            const logName = String((row.logName ?? label)).trim();
            const type = String(row.type ?? '').trim().toLowerCase();
            const signal = String(row.signal ?? '').trim();
            const onValue = String(row.onValue ?? '1').trim();
            const offValue = String(row.offValue ?? '0').trim();
            const def = String(row.default ?? '').trim();

            if (!groupKey || !label) return;

            // one column per group
            if (!groups[groupKey]) {
              const wrap = document.createElement('div');
              wrap.className = 'button-group';
              wrap.dataset.groupKey = groupKey;
              wrap.dataset.originalOrder = String(groupOriginalOrder++);
              groups[groupKey] = wrap;
              buttonGroups.appendChild(wrap);

              if (!(groupKey in groupUsageCounts)) {
                groupUsageCounts[groupKey] = 0;
              }
            }

            // ─────────────────────────────────────────────
            // 2-STATE TOGGLE
            // ─────────────────────────────────────────────
            if (type === 'toggle' && signal) {
              const isOn =
                def === '1' || def.toLowerCase() === 'true' || def.toLowerCase() === 'on';

              toggleState[signal] = isOn ? onValue : offValue;
              toggleDefs.push({ signal, onValue, offValue, label, kind: 'binary' });

              const btn = document.createElement('button');
              btn.type = 'button';
              btn.className = `toggleButton bigButton ${cssClass}`.trim();
              btn.setAttribute('role', 'switch');
              btn.setAttribute('aria-checked', String(isOn));

              const text = document.createElement('span');
              const track = document.createElement('span');
              const thumb = document.createElement('span');
              track.className = 'track';
              thumb.className = 'thumb';
              track.appendChild(thumb);
              btn.append(text, track);

              const render = () => {
                const on = btn.getAttribute('aria-checked') === 'true';
                const current = on ? onValue : offValue;
                text.textContent = `${label}: ${current}`;
              };

              const flip = () => {
                const on = btn.getAttribute('aria-checked') === 'true';
                btn.setAttribute('aria-checked', String(!on));
                toggleState[signal] = !on ? onValue : offValue;
                if (toggleState[signal] === onValue) setToggleDistanceEnabled();
                render();
              };

              render();
              btn.addEventListener('click', flip);
              btn.addEventListener('keydown', e => {
                if (e.key === ' ' || e.key === 'Enter') {
                  e.preventDefault();
                  flip();
                }
              });

              groups[groupKey].appendChild(btn);
              return;
            }

            // ─────────────────────────────────────────────
            // 3-STATE TOGGLE
            // ─────────────────────────────────────────────
            if ((type === 'toggle3' || type === 'tri-toggle' || type === 'tristate') && signal) {
              const states = ['Not tested', 'No', 'Yes'];

              let defaultIndex = 0;
              const d = def.toLowerCase();
              if (d === 'no' || d === '0') defaultIndex = 1;
              if (d === 'yes' || d === '1' || d === 'true') defaultIndex = 2;

              let stateIndex = defaultIndex;
              toggleState[signal] = states[stateIndex];

              toggleDefs.push({
                signal,
                label,
                kind: 'tri',
                states
              });

              const btn = document.createElement('button');
              btn.type = 'button';
              btn.className = `toggleButton bigButton ${cssClass}`.trim();
              btn.setAttribute('role', 'button');

              btn.dataset.toggleKind = 'tri';
              btn.dataset.signal = signal;
              btn.dataset.order = String(triToggleSerial++);

              const text = document.createElement('span');
              btn.appendChild(text);

              const render = () => {
                const state = states[stateIndex];
                const note = toggleNotes[signal];
                text.textContent = note
                  ? `${label}: ${state} 📝`
                  : `${label}: ${state}`;

                if (state === 'Yes') {
                  btn.style.backgroundColor = '#2e7d32';
                } else if (state === 'No') {
                  btn.style.backgroundColor = '#8b0000';
                } else {
                  btn.style.backgroundColor = '#2a2a2a';
                }
              };

              function openNotePrompt() {
                const prev = toggleNotes[signal] || '';
                const next = prompt(`Custom annotation for "${label}":`, prev);
                if (next === null) return;
                const trimmed = next.trim();
                if (trimmed) {
                  toggleNotes[signal] = trimmed;
                } else {
                  delete toggleNotes[signal];
                }
                render();
              }

              let longPressTimer = null;
              let longPressTriggered = false;

              if (!isTouchDevice) {
                btn.addEventListener('contextmenu', e => {
                  e.preventDefault();
                  e.stopPropagation();
                  openNotePrompt();
                });
              }

              function startLongPress(e) {
                if (e.type === 'touchstart') {
                  longPressTriggered = false;
                  longPressTimer = setTimeout(() => {
                    longPressTriggered = true;
                    openNotePrompt();
                  }, 600);
                }
              }

              function cancelLongPress() {
                if (longPressTimer) {
                  clearTimeout(longPressTimer);
                  longPressTimer = null;
                }
              }

              btn.addEventListener('touchstart', startLongPress, { passive: true });
              btn.addEventListener('touchend', cancelLongPress);
              btn.addEventListener('touchmove', cancelLongPress);
              btn.addEventListener('touchcancel', cancelLongPress);

              const cycle = () => {
                const prevIndex = stateIndex;

                stateIndex = (stateIndex + 1) % states.length;
                toggleState[signal] = states[stateIndex];

                if (toggleState[signal] === 'Yes') setToggleDistanceEnabled();

                if (stateIndex !== defaultIndex || prevIndex !== defaultIndex) {
                  triToggleTouched[signal] = true;
                }

                render();
              };

              render();

              btn.addEventListener('click', () => {
                if (longPressTriggered) {
                  longPressTriggered = false;
                  return;
                }
                cycle();
              });

              btn.addEventListener('keydown', e => {
                if (e.key === ' ' || e.key === 'Enter') {
                  e.preventDefault();
                  cycle();
                }
              });

              groups[groupKey].appendChild(btn);
              return;
            }

            // ─────────────────────────────────────────────
            // Normal press-to-log buttons (including grey headers)
            // ─────────────────────────────────────────────
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `bigButton ${cssClass}`.trim();
            btn.dataset.baseLabel = label;

            const isHeaderLike =
              cssClass.includes('greyButton') &&
              !type &&
              !signal &&
              label === groupKey;

            if (isHeaderLike) {
              btn.classList.add('group-header');
              btn.dataset.baseLabel = label;
              btn.textContent = `${label} (${groupUsageCounts[groupKey] || 0})`;
              btn.disabled = true;
              groups[groupKey].appendChild(btn);
              return;
            }

            const isRed = btn.classList.contains('redButton');
            const usageTracked = isSortableKpiButton(btn);

            btn.dataset.groupKey = groupKey;
            btn.dataset.logName = logName;

            if (usageTracked) {
              btn.dataset.usageSortable = '1';
              btn.dataset.originalOrder = String(buttonOriginalOrder++);

              const key = getButtonCountKey(groupKey, logName);
              if (!(key in buttonUsageCounts)) {
                buttonUsageCounts[key] = 0;
              }

              btn.textContent = `${label} (${buttonUsageCounts[key] || 0})`;
            } else {
              btn.textContent = label;
            }

            btn.addEventListener('click', () => {
              logButton(logName, isRed);

              if (usageTracked) {
                registerKpiUsage(groupKey, logName);
              }
            });

            groups[groupKey].appendChild(btn);
          });

          updateKpiUsageLabels();
          sortKpiGroups();
          updateStatsTable(); // refresh stats so "Button setups used" updates immediately
        })
        .catch(err => console.error('Error building buttons:', err));
    }

