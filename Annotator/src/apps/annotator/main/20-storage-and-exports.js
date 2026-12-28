

    function annotatorBlobUrl(name) {
      const { blobBaseUrl, writerSasToken } = window.AnnotatorConfig;
      if (!blobBaseUrl || !writerSasToken) throw new Error('Azure upload requires an authorized session container SAS.');
      return `${blobBaseUrl}/${encodeURIComponent(name)}?${writerSasToken}`;
    }

    async function measureAzureClockOffset() {
      try {
        const { blobBaseUrl, viewerSasToken, writerSasToken } = window.AnnotatorConfig;
        const token = viewerSasToken || writerSasToken;
        if (!blobBaseUrl || !token) return;
        const url = `${blobBaseUrl}?restype=container&comp=list&maxresults=1&${token}`;

        const t0 = Date.now();
        const resp = await fetch(url, {
          method: 'GET',
          cache: 'no-store'
        });

        const t1 = Date.now();

        if (!resp.ok) {
          throw new Error(`HTTP ${resp.status} ${resp.statusText}`);
        }

        const dateHeader =
          resp.headers.get('Date') ||
          resp.headers.get('date');

        if (!dateHeader) {
          throw new Error('No Date header from Azure');
        }

        const serverMs = Date.parse(dateHeader);
        const clientAtMidpoint = (t0 + t1) / 2;
        azureClockOffsetMs = clientAtMidpoint - serverMs;

        console.log(
          '[ClockOffset] Azure Date =', dateHeader,
          'offsetMs =', azureClockOffsetMs
        );

        updateStatsTable(); // so "Clock offset vs Azure" row updates
      } catch (err) {
        console.error('measureAzureClockOffset failed:', err);
        // leave azureClockOffsetMs as-is (null or previous value)
      }
    }

    function saveBlobLocally(blob, filename) {
      try {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.style.display = 'none';

        document.body.appendChild(a);
        a.click();

        setTimeout(() => {
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
        }, 0);
      } catch (e) {
        console.error('Failed to trigger local download:', e);
      }
    }

    async function uploadCSVtoAzure(tableId) {
      // 1. Grab the table and convert to CSV
      const table = document.getElementById(tableId);
      const csv = tableToCSV(table);

      // 2. Build a timestamped blob name
      const ts = formatAppStartTimestamp();          // e.g. "2025-05-19_084215"
      const blobName = `${tableId}-${ts}.csv`;             // e.g. "statsTable-2025-05-19_084215.csv"


      // 5. Perform the upload
      const resp = await fetch(annotatorBlobUrl(blobName), {
        method: 'PUT',
        headers: {
          'x-ms-blob-type': 'BlockBlob',
          'Content-Type': 'text/csv'
        },
        body: csv
      });

      if (!resp.ok) {
        throw new Error(`Upload failed: ${resp.status} ${resp.statusText}`);
      }

      console.log(`✔ Uploaded ${blobName}`);
    }

    async function uploadDriveTrace() {
      const points = [];
      for (const { gpsTimestampMs, lat, lon, distance } of samplingTable) {
        if (!Number.isFinite(gpsTimestampMs) || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        if (points.length && gpsTimestampMs <= points.at(-1)[0]) continue;
        points.push([gpsTimestampMs, lat, lon, Number(distance) * 1000]);
      }
      if (!points.length) return false;
      const name = `${reportBaseName}_drive.json`;
      const body = JSON.stringify({ version: 1, role: sessionRole, deviceId: getPersistentDeviceId(), points });
      const response = await fetch(annotatorBlobUrl(name), {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'x-ms-blob-type': 'BlockBlob',
          'x-ms-meta-role': sessionRole,
          'x-ms-meta-startms': String(points[0][0]),
          'x-ms-meta-endms': String(points.at(-1)[0])
        },
        body
      });
      if (!response.ok) throw new Error(`Drive trace upload failed: ${response.status}`);
      return true;
    }

    function buildMinimalReportJson() {
      const testDetails = Object.entries(window.metaAnswers || {}).map(
        ([question, answer]) => ({
          question,
          answer
        })
      );

      const issues = logTable.map((row, i) => ({
        no: i + 1,
        issue: row.issue ?? '',
        date: row.date ?? '',
        time: row.time ?? '',
        phase: row.phase ?? '',
        temp: row.temp ?? '',
        weather: row.condition ?? '',
        lat: row.lat ?? '',
        lon: row.lon ?? '',
        distanceKm: row.dist ?? '',
        speedKmh: row.speed ?? '',
        road: row.roadType ?? '',
        comment: row.comment ?? '',
        isRed: !!row.isRed,
        country: row.country ?? ''
      }));

      return {
        schemaVersion: 1,
        reportBaseName,
        createdAt: new Date().toISOString(),
        source: 'Annotator',
        sheets: {
          'Test details': testDetails,
          'Issues': issues
        }
      };
    }

    async function uploadMinimalJsonToAzure() {
      const payload = buildMinimalReportJson();

      const jsonText = JSON.stringify(payload);
      const blob = new Blob([jsonText], {
        type: 'application/json'
      });

      const blobName = `${reportBaseName}_SMtrig.json`;


      try {
        if (!navigator.onLine) {
          throw new Error('Offline - skipping JSON cloud upload');
        }

        const resp = await fetch(annotatorBlobUrl(blobName), {
          method: 'PUT',
          headers: {
            'x-ms-blob-type': 'BlockBlob',
            'Content-Type': 'application/json'
          },
          body: blob
        });

        if (!resp.ok) {
          throw new Error(`JSON upload failed: ${resp.status} ${resp.statusText}`);
        }

        console.log(`✔ Uploaded minimal JSON: ${blobName}`);
      } catch (err) {
        console.error('Cloud JSON upload failed, saving locally instead:', err);
        saveBlobLocally(blob, blobName);
        throw err;
      }
    }

    async function uploadWorkbookToAzure() {
      const wb = XLSX.utils.book_new();

      workbookTables.forEach(({ id, name }) => {
        if (id === 'toggleDistanceTable' && !toggleDistanceEnabled) return;

        const tblEl = document.getElementById(id);
        if (!tblEl) {
          console.warn(`Table #${id} not found—skipping sheet "${name}"`);
          return;
        }

        let ws;

        if (id === 'logTable') {
          const rows = [[
            'No.',
            'Issue',
            'Date',
            'Time',
            'Phase',
            'Temp',
            'Weather',
            'Lat',
            'Lon',
            'Distance (km)',
            'Speed (km/h)',
            'Road',
            'Comment'
          ]];

          logTable.forEach((row, i) => {
            rows.push([
              i + 1,
              row.issue ?? '—',
              row.date ?? '—',
              row.time ?? '—',
              row.phase ?? '—',
              row.temp ?? '—',
              row.condition ?? '—',
              row.lat ?? '—',
              row.lon ?? '—',
              row.dist ?? '—',
              row.speed ?? '—',
              row.roadType ?? '—',
              row.comment ?? ''
            ]);
          });

          ws = XLSX.utils.aoa_to_sheet(rows);
        } else {
          ws = XLSX.utils.table_to_sheet(tblEl);
        }

        if (['Road types', 'Country', 'Weather', 'Phase'].includes(name)) {
          applyExcelPercentFormat(ws, 2);
        }

        XLSX.utils.book_append_sheet(wb, ws, name);
      });

      const samplingHeader = [
        "No", "Timestamp", "Latitude", "Longitude",
        "Distance (km)", "Speed (km/h)",
        "OSM Speed Limit (km/h)",
        "HERE Speed Limit (km/h)",
        "OSM Road type",
        "HERE Road type",
        "Fused Road type",
        "Country", "Issue"
      ];
      toggleDefs.forEach(def => samplingHeader.push(def.signal));

      const samplingAoA = [samplingHeader];

      samplingTable.forEach(entry => {
        const row = [
          entry.no,
          entry.timestamp,
          entry.lat,
          entry.lon,
          entry.distance,
          entry.speed,
          entry.legalSpeed,
          entry.hereLegalSpeed,
          entry.roadType || '',
          entry.hereRoadType || '',
          entry.fusedRoadType || '',
          entry.country || '',
          entry.issue || ''
        ];

        toggleDefs.forEach(def => {
          const valFromEntry = entry.toggles?.[def.signal];
          if (def.kind === 'tri') {
            const fallback = def.states?.[0] || 'Not tested';
            row.push(valFromEntry ?? fallback);
          } else {
            row.push(valFromEntry ?? def.offValue);
          }
        });

        samplingAoA.push(row);
      });

      const wsSampling = XLSX.utils.aoa_to_sheet(samplingAoA);
      XLSX.utils.book_append_sheet(wb, wsSampling, "Sampling");

      const triDefs = toggleDefs.filter(def => def.kind === 'tri');
      const changedTriDefs = triDefs.filter(def => triToggleTouched[def.signal]);

      if (changedTriDefs.length > 0) {
        const benchmarkAoA = [
          ["Label", "Signal", "Type", "Current value", "Comment"]
        ];

        changedTriDefs.forEach(def => {
          const value = toggleState[def.signal];
          const note = (toggleNotes[def.signal] || '').trim();

          benchmarkAoA.push([
            def.label || def.signal,
            def.signal,
            "3-state",
            value,
            note
          ]);
        });

        const wsBenchmark = XLSX.utils.aoa_to_sheet(benchmarkAoA);
        XLSX.utils.book_append_sheet(wb, wsBenchmark, "Benchmark");
      } else {
        console.log('No tri-state buttons pressed – skipping Benchmark sheet.');
      }

      const wbout = XLSX.write(wb, {
        bookType: 'xlsx',
        type: 'array'
      });

      const blob = new Blob([wbout], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      });

      const blobName = `${reportBaseName}.xlsx`;


      try {
        if (!navigator.onLine) {
          throw new Error('Offline – skipping cloud upload');
        }

        const resp = await fetch(annotatorBlobUrl(blobName), {
          method: 'PUT',
          headers: {
            'x-ms-blob-type': 'BlockBlob',
            'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          },
          body: blob
        });

        if (!resp.ok) {
          throw new Error(`Workbook upload failed: ${resp.status} ${resp.statusText}`);
        }

        console.log(`✔ Uploaded workbook: ${blobName}`);
        lastXlsxUploadMs = Date.now();
        updateUploadAgo();
      } catch (err) {
        console.error('Cloud workbook upload failed, saving locally instead:', err);
        saveBlobLocally(blob, blobName);
        throw err;
      }
    }

    async function exportMainContentToAzure() {
      const mainEl = document.getElementById('mainContent');
      const htmlDoc = `
    <!DOCTYPE html><html lang="en"><head>
      <meta charset="UTF-8"/>
      <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
      <title>Annotation Report</title>
      <style>
        /* your critical styles */
        body { font-family: Arial,sans-serif; margin:0; padding:0; }
        #mainContent { padding:20px; }
      </style>
    </head><body>
      ${mainEl.outerHTML}
    </body></html>`.trim();

      const blob = new Blob([htmlDoc], { type: 'text/html' });
      const blobName = `${reportBaseName}.html`;  // same base, different extension


      const resp = await fetch(annotatorBlobUrl(blobName), {
        method: 'PUT',
        headers: {
          'x-ms-blob-type': 'BlockBlob',
          'Content-Type': 'text/html'
        },
        body: blob
      });

      if (!resp.ok) {
        throw new Error(`HTML export failed: ${resp.status} ${resp.statusText}`);
      }
      console.log(`✔ Uploaded HTML report: ${blobName}`);
    }

    async function exportPDFToAzure() {
      // 0) Locate the live map and its parent wrapper
      const map2El = document.getElementById('map2');
      if (!map2El) {
        console.warn('exportPDFToAzure: #map2 not found, skipping PDF export.');
        return;
      }
      const wrapper = map2El.parentElement;
      const reportName = `${reportBaseName}.pdf`;

      // 1) Ensure there’s a hidden snapshot container alongside #map2
      let snapEl = wrapper.querySelector('#map2-snapshot');
      if (!snapEl) {
        snapEl = document.createElement('div');
        snapEl.id = 'map2-snapshot';
        snapEl.style.display = 'none';
        snapEl.style.width = map2El.style.width || '100%';
        snapEl.style.height = map2El.style.height || 'auto';
        wrapper.appendChild(snapEl);
      }

      // 2) Render the live map into the hidden container
      await new Promise(resolve => {
        leafletImage(map2, (err, canvas) => {
          if (!err && canvas) {
            const imgUrl = canvas.toDataURL('image/png');
            snapEl.innerHTML = `
          <img
            src="${imgUrl}"
            alt="Street View Snapshot"
            style="width:100%; height:auto; object-fit:cover;"
          >
        `;
          }
          resolve();
        });
      });

      // 3) Swap visibility: hide live map, show snapshot
      map2El.style.display = 'none';
      snapEl.style.display = 'block';

      // 4) Expand mainContent for HTML→PDF
      const mainEl = document.getElementById('mainContent');
      const origHeight = mainEl.style.height;
      const origOverflow = mainEl.style.overflow;
      mainEl.style.height = 'auto';
      mainEl.style.overflow = 'visible';

      try {
        // 5) Generate the PDF blob with html2pdf
        const opt = {
          margin: 0.2,
          filename: reportName,
          image: { type: 'jpeg', quality: 0.98 },
          html2canvas: { scale: 1.5, useCORS: true },
          jsPDF: {
            unit: 'in',
            format: 'a4',
            orientation: 'landscape'
          }
        };
        const pdfBlob = await html2pdf().set(opt).from(mainEl).outputPdf('blob');

        // 6) Upload to Azure
        const blobName = reportName;

        const resp = await fetch(annotatorBlobUrl(blobName), {
          method: 'PUT',
          headers: {
            'x-ms-blob-type': 'BlockBlob',
            'Content-Type': 'application/pdf'
          },
          body: pdfBlob
        });

        if (!resp.ok) {
          throw new Error(`PDF upload failed: ${resp.status} ${resp.statusText}`);
        }
        console.log(`✔ Uploaded PDF report: ${blobName}`);
      } finally {
        // 7) Restore everything: mainContent style, swap map back
        mainEl.style.height = origHeight;
        mainEl.style.overflow = origOverflow;
        snapEl.style.display = 'none';
        map2El.style.display = 'block';
      }
    }

    // 1) List the IDs you want to include, in order
    const SECTIONS_TO_EXPORT = [
      'metaContainer',         // Test details
      'statsContainer',        // Statistics
      'logTableContainer',     // Issue list
      'countContainer',        // KPI Calculation
      'mapContainer',          // Route view
      'streetsContainer',      // Road Types
      'countryContainer',      // Countries
      'weatherContainer',      // Weather
      'phaseContainer'        // Phase
    ];

    let sectionTexts = {};
    async function loadSectionTexts() {
      try {
        const resp = await fetch('config/sectionTexts.json');
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        sectionTexts = await resp.json();
      } catch (err) {
        console.warn('Could not load section-text mapping:', err);
        sectionTexts = {};
      }
    }

    async function exportCustomSectionsToAzure() {
      // 0) Load your external section-texts JSON
      await loadSectionTexts();

      // 1) Prep blob name & upload URL
      const blobName = `${reportBaseName}.pdf`;



      // 2) Create off-DOM wrapper sized to A4 width
      const tmp = document.createElement('div');
      tmp.id = 'pdf-custom-clone';
      Object.assign(tmp.style, {
        position: 'relative',
        width: '180mm',      /* tightened from 190mm */
        margin: '0 auto',
        background: '#fff',
        boxSizing: 'border-box',
      });
      document.body.appendChild(tmp);

      // 3) Inject CSS for headings, paragraphs, tables, snapshot-table column widths
      const style = document.createElement('style');
      style.textContent = `
    #pdf-custom-clone h2 {
      font-size: 18px;
      margin: 0.5em 0 0.2em;
    }
    #pdf-custom-clone p {
      font-size: 11px;
      margin: 0 0 8px;
    }
    #pdf-custom-clone table {
      width: 100% !important;
      table-layout: fixed;
      word-wrap: break-word;
      font-size: 9px;
      border-collapse: collapse;
    }
    #pdf-custom-clone th,
    #pdf-custom-clone td {
      padding: 4px;
      border: 1px solid #444;
      vertical-align: top;
    }
    .page-break { page-break-after: always; }
  `;
      tmp.appendChild(style);

      // 4) Clone each section in order, injecting header/text first
      SECTIONS_TO_EXPORT.forEach((id, idx) => {
        // 4a) Insert custom header + text if present
        const info = sectionTexts[id];
        if (info) {
          const h2 = document.createElement('h2');
          h2.textContent = info.header;
          tmp.appendChild(h2);
          const p = document.createElement('p');
          p.textContent = info.text;
          tmp.appendChild(p);
        }

        // 4b) Render charts as images, or clone the DOM section
        if (id === 'chartsContainer') {
          const wrapper = document.createElement('div');
          wrapper.id = 'chartsContainer';

          // Distance vs Time chart
          const distImg = new Image();
          distImg.src = distanceChart.toBase64Image();
          distImg.style.width = '100%';
          wrapper.appendChild(distImg);

          // Page-break between charts
          wrapper.appendChild(Object.assign(document.createElement('div'), { className: 'page-break' }));

          // Speed vs Distance chart
          const speedImg = new Image();
          speedImg.src = speedChart.toBase64Image();
          speedImg.style.width = '100%';
          wrapper.appendChild(speedImg);

          tmp.appendChild(wrapper);
        } else {
          const src = document.getElementById(id);
          if (src) {
            const clone = src.cloneNode(true);
            // Strip out interactive elements
            clone.querySelectorAll('button,input').forEach(n => n.remove());
            tmp.appendChild(clone);
          }
        }

        // 4c) Insert a page-break after each section (except last)
        if (idx < SECTIONS_TO_EXPORT.length - 1) {
          const pbr = document.createElement('div');
          pbr.className = 'page-break';
          tmp.appendChild(pbr);
        }
      });

      // 5) Prepare for html2canvas/pdf
      const htmlEl = document.documentElement;
      const bodyEl = document.body;
      const origHtmlOv = htmlEl.style.overflow;
      const origBodyOv = bodyEl.style.overflow;
      htmlEl.style.overflow = 'visible';
      bodyEl.style.overflow = 'visible';

      // 6) Generate PDF blob
      let pdfBlob;
      try {
        const opt = {
          margin: 5,
          filename: blobName,
          image: { type: 'jpeg', quality: 0.98 },
          html2canvas: { scale: 1, useCORS: true, scrollX: 0, scrollY: 0 },
          jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
        };
        pdfBlob = await html2pdf().set(opt).from(tmp).outputPdf('blob');
      } catch (err) {
        console.error('PDF generation failed:', err);
      } finally {
        htmlEl.style.overflow = origHtmlOv;
        bodyEl.style.overflow = origBodyOv;
        document.body.removeChild(tmp);
      }
      if (!pdfBlob) return;

      // 7) Upload PDF to Azure Blob Storage
      try {
        const resp = await fetch(annotatorBlobUrl(blobName), {
          method: 'PUT',
          headers: {
            'x-ms-blob-type': 'BlockBlob',
            'Content-Type': 'application/pdf'
          },
          body: pdfBlob
        });
        if (!resp.ok) throw new Error(`${resp.status} ${resp.statusText}`);
        console.log(`✔ Uploaded custom PDF as ${blobName}`);
      } catch (err) {
        console.error('Custom PDF upload failed:', err);
      }
    }

