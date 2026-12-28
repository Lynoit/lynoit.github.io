function buildOverviewHeatmap(files){
  const byDay = new Map(); // 'YYYY-MM-DD' -> totalIssues (only sessions ≥1 km and issues > 0)
  const withDates = files
    .map(f => ({ f, m: f.match(/(\d{4}-\d{2}-\d{2})/) }))
    .filter(x => x.m)
    .map(x => ({ filename: x.f, dayStr: x.m[1] }));

  return Promise.all(
    withDates.map(x =>
      ensureSummary(x.filename).then(s => ({ ...x, ...s }))
    )
  ).then(rows => {
rows.forEach(r => {
  // ✅ activity = number of tests, not issue count
  if (r.mileageKm == null || r.mileageKm < MIN_KM_FOR_OVERVIEW) return;
  const prev = byDay.get(r.dayStr) || 0;
  byDay.set(r.dayStr, prev + 1);
});

    const days = Array.from(byDay.keys()).sort();
    const host = document.getElementById('heatmap-host');
    if (days.length === 0){
      host.innerHTML = '<div style="color:#666;">No eligible sessions (≥ 1 km and &gt; 0 issues) to show yet.</div>';
      return;
    }

    const minDate = toDateOnly(days[0]);
    const maxDate = toDateOnly(days[days.length-1]);

    const start = new Date(minDate);
    const day = start.getDay(); // 0 Sun … 6 Sat
    const offsetToMonday = (day === 0 ? 6 : day - 1);
    start.setDate(start.getDate() - offsetToMonday);
    start.setHours(0,0,0,0);

    const end = new Date(maxDate);
    const endDay = end.getDay();
    const addToSunday = (7 - endDay) % 7;
    end.setDate(end.getDate() + addToSunday);
    end.setHours(0,0,0,0);

    const dense = [];
    let cur = new Date(start);
    while (cur <= end) {
      const ymd = cur.toISOString().slice(0,10);
      dense.push({ date: new Date(cur), count: byDay.get(ymd) || 0 });
      cur.setDate(cur.getDate() + 1);
    }

    renderHeatmap(dense);
  });
}

   function renderHeatmap(denseDays){
  const host = document.getElementById('heatmap-host');
  if (!host) return;              // ← user navigated away; do nothing

  host.innerHTML = '';

  const cell = 12, gap = 3, rows = 7;
  const weeks = Math.ceil(denseDays.length / 7);
  const width  = weeks * (cell + gap) + 40;
  const height = rows  * (cell + gap) + 20;

  const colors = ['#eaeef2','#c6e48b','#7bc96f','#239a3b','#196127'];
  const level = v => (v === 0) ? 0 : (v < 5 ? 1 : (v < 10 ? 2 : (v < 20 ? 3 : 4)));

  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('width', width);
  svg.setAttribute('height', height);
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('preserveAspectRatio', 'xMinYMin meet');

  const months = document.createElementNS(NS, 'g'); months.setAttribute('class','heatmap-months');
  let lastMonth = -1;
  const weeksCount = weeks;
  for (let w = 0; w < weeksCount; w++) {
    const idx = w * 7;
    if (idx >= denseDays.length) break;
    const d = denseDays[idx].date;
    const m = d.getMonth();
    if (m !== lastMonth) {
      lastMonth = m;
      const t = document.createElementNS(NS,'text');
      t.textContent = d.toLocaleString(undefined,{month:'short'});
      t.setAttribute('x', 40 + w*(cell+gap));
      t.setAttribute('y', 10);
      months.appendChild(t);
    }
  }
  svg.appendChild(months);

  const dow = document.createElementNS(NS,'g'); dow.setAttribute('class','heatmap-dow');
  [['Mon',0],['Wed',2],['Fri',4]].forEach(([name,row])=>{
    const t=document.createElementNS(NS,'text');
    t.textContent=name; t.setAttribute('x',0); t.setAttribute('y',24+row*(cell+gap));
    dow.appendChild(t);
  });
  svg.appendChild(dow);

  const cellsG = document.createElementNS(NS,'g');
  for (let i = 0; i < denseDays.length; i++) {
    const d = denseDays[i];
    const w = Math.floor(i / 7);
    const r = i % 7;
    const rect = document.createElementNS(NS,'rect');
    rect.setAttribute('x', 40 + w*(cell+gap));
    rect.setAttribute('y', 16 + r*(cell+gap));
    rect.setAttribute('width', cell);
    rect.setAttribute('height', cell);
    rect.setAttribute('rx', 2); rect.setAttribute('ry', 2);
    rect.setAttribute('fill', colors[level(d.count)]);
    rect.setAttribute('stroke', '#ccd3d9');
    rect.setAttribute('stroke-width', '1');
    cellsG.appendChild(rect);
  }
  svg.appendChild(cellsG);

  host.appendChild(svg);

  const legend = document.createElement('div');
  legend.className = 'legend';
  legend.innerHTML = `Less
    <span class="box" style="background:${colors[0]}"></span>
    <span class="box" style="background:${colors[1]}"></span>
    <span class="box" style="background:${colors[2]}"></span>
    <span class="box" style="background:${colors[3]}"></span>
    <span class="box" style="background:${colors[4]}"></span>
    More`;
  host.appendChild(legend);
}

    // ---------- Countries × Month (4 bins/month) ----------
    function buildCountryMonthChart(files){
  const withDates = files
    .map(f => ({ f, m: f.match(/(\d{4}-\d{2}-\d{2})/) }))
    .filter(x => x.m)
    .map(x => ({ filename: x.f, dayStr: x.m[1] }));

  const cleanTitleCase = (s) => {
    const t = String(s || '').trim()
      .replace(/\(.*?\)/g, '')        // drop bracket comments e.g. "Sweden (SE)"
      .replace(/\s+/g, ' ');
    return t.replace(/\b\w/g, c => c.toUpperCase());
  };

return Promise.all(
  withDates.map(x =>
    ensureSummary(x.filename)
      .then(s => ({...x, ...s}))
      .then(r => {
        if (r.mileageKm == null || r.mileageKm < MIN_KM_FOR_OVERVIEW) return null;
        return fetchCountriesForFile(r.filename).then(countries => ({...r, countries}));
      })
  )
).then(rows => {
    const valid = rows.filter(Boolean).filter(r => Array.isArray(r.countries) && r.countries.length > 0);
    const host = document.getElementById('country-host');
    if (!host) return;

    if (!valid.length){
      host.innerHTML = '<div style="color:#666;">No country data found in the “Country” table.</div>';
      return;
    }

    const counts = new Map(); // `${ym}|${wb}|${country}` -> n
    const monthsSet = new Set();
    const countriesSet = new Set();

    valid.forEach(r => {
      const ym  = r.dayStr.slice(0,7);
      const day = parseInt(r.dayStr.slice(8,10), 10);
      const wb  = Math.min(4, Math.max(1, Math.ceil(day/7))); // 1..4
      monthsSet.add(ym);

      // 🔹 Normalize each country:
      const normed = r.countries
        .map(c => canonicalEU(c) || cleanTitleCase(c)) // EU → English; others → cleaned title case
        .filter(Boolean);

      const uniq = Array.from(new Set(normed));
      uniq.forEach(country => {
        countriesSet.add(country);
        const key = `${ym}|${wb}|${country}`;
        counts.set(key, (counts.get(key)||0) + 1);
      });
    });

    const months = Array.from(monthsSet).sort();
    const countries = Array.from(countriesSet).sort((a,b) => {
      const totalA = months.reduce((s, m) => s + [1,2,3,4].reduce((t,w)=> t + (counts.get(`${m}|${w}|${a}`)||0), 0), 0);
      const totalB = months.reduce((s, m) => s + [1,2,3,4].reduce((t,w)=> t + (counts.get(`${m}|${w}|${b}`)||0), 0), 0);
      if (totalB !== totalA) return totalB - totalA;
      return a.localeCompare(b);
    });

    renderCountryMonthHeatmap({ months, countries, counts });
  });
}

    function renderCountryMonthHeatmap({months, countries, counts}){
  const host = document.getElementById('country-host');
  if (!host) return;              // ← added

  host.innerHTML = '';

      const cell = 14, gap = 4;
      const leftLabelsW = 110;
      const topLabelsH  = 18;

      const subColsPerMonth = 4;
      const totalCols = months.length * subColsPerMonth;

      const width  = leftLabelsW + totalCols * (cell + gap) + 8;
      const height = topLabelsH  + countries.length * (cell + gap) + 8;

      const colors = ['#eaeef2','#c6e48b','#7bc96f','#239a3b','#196127'];
      const maxVal = Math.max(1, ...months.flatMap(m => countries.flatMap(c => [1,2,3,4].map(w => counts.get(`${m}|${w}|${c}`)||0))));
      const bucket = v => {
        if (v === 0) return 0;
        const f = v / maxVal;
        return (f < .2) ? 1 : (f < .4) ? 2 : (f < .7) ? 3 : 4;
      };

      const NS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('width', width);
      svg.setAttribute('height', height);
      svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
      svg.setAttribute('preserveAspectRatio', 'xMinYMin meet');

      // Month labels
      const gMonths = document.createElementNS(NS, 'g');
      for (let m = 0; m < months.length; m++){
        const d = new Date(`${months[m]}-01`);
        const label = d.toLocaleString(undefined, { month: 'short' });
        const x = leftLabelsW + (m * subColsPerMonth) * (cell + gap);
        const t = document.createElementNS(NS,'text');
        t.textContent = label;
        t.setAttribute('x', x);
        t.setAttribute('y', 10);
        t.setAttribute('font-size','12');
        t.setAttribute('fill','#333');
        gMonths.appendChild(t);
      }
      svg.appendChild(gMonths);

      // Country labels (rows)
      const gCountries = document.createElementNS(NS, 'g');
      for (let r = 0; r < countries.length; r++){
        const t = document.createElementNS(NS,'text');
        t.textContent = countries[r];
        t.setAttribute('x', 4);
        t.setAttribute('y', topLabelsH + r*(cell+gap) + cell - 2);
        t.setAttribute('font-size','12');
        t.setAttribute('fill','#333');
        gCountries.appendChild(t);
      }
      svg.appendChild(gCountries);

      // Cells
      const gCells = document.createElementNS(NS, 'g');
      for (let r = 0; r < countries.length; r++){
        const country = countries[r];
        for (let m = 0; m < months.length; m++){
          for (let w = 1; w <= 4; w++){
            const val = counts.get(`${months[m]}|${w}|${country}`) || 0;
            const colIndex = m * 4 + (w - 1);
            const rect = document.createElementNS(NS,'rect');
            rect.setAttribute('x', leftLabelsW + colIndex*(cell+gap));
            rect.setAttribute('y', topLabelsH  + r*(cell+gap));
            rect.setAttribute('width', cell);
            rect.setAttribute('height', cell);
            rect.setAttribute('rx', 2); rect.setAttribute('ry', 2);
            rect.setAttribute('fill', colors[bucket(val)]);
            rect.setAttribute('stroke', '#ccd3d9');
            rect.setAttribute('stroke-width', '1');
            rect.setAttribute('data-val', String(val));
            gCells.appendChild(rect);
          }
        }
      }
      svg.appendChild(gCells);

      host.appendChild(svg);

      const legend = document.createElement('div');
      legend.className = 'legend';
      legend.innerHTML = `Fewer
        <span class="box" style="background:${colors[0]}"></span>
        <span class="box" style="background:${colors[1]}"></span>
        <span class="box" style="background:${colors[2]}"></span>
        <span class="box" style="background:${colors[3]}"></span>
        <span class="box" style="background:${colors[4]}"></span>
        More`;
      host.appendChild(legend);
    }

    // ---------- Temperature × Month (4 bins/month) ----------
    function buildTempMonthChart(files){
      const withDates = files
        .map(f => ({ f, m: f.match(/(\d{4}-\d{2}-\d{2})/) }))
        .filter(x => x.m)
        .map(x => ({ filename: x.f, dayStr: x.m[1] }));

return Promise.all(
  withDates.map(x =>
    ensureSummary(x.filename).then(s => ({ ...x, ...s }))
  )
).then(rows => {
        const valid = rows.filter(r =>
          r && r.mileageKm != null && r.mileageKm >= MIN_KM_FOR_OVERVIEW &&
          r.issueCount > 0 && r.meanTempC != null && !isNaN(r.meanTempC)
        );

        const host = document.getElementById('temp-host');
        if (!host) return;
        if (!valid.length){
          host.innerHTML = '<div style="color:#666;">No temperature data found in Issue/Issues table.</div>';
          return;
        }

        const counts = new Map(); // `${ym}|${wb}|${tempInt}` -> n
        const monthsSet = new Set();
        const tempsSet = new Set();

        valid.forEach(r => {
          const ym  = r.dayStr.slice(0,7);
          const day = parseInt(r.dayStr.slice(8,10), 10);
          const wb  = Math.min(4, Math.max(1, Math.ceil(day/7)));
          monthsSet.add(ym);

          const tempInt = Math.round(r.meanTempC);
          tempsSet.add(tempInt);
          const key = `${ym}|${wb}|${tempInt}`;
          counts.set(key, (counts.get(key)||0) + 1);
        });

        const months = Array.from(monthsSet).sort();
        const temps  = Array.from(tempsSet).sort((a,b)=>b-a); // highest first (y-axis reversed)
        renderTempMonthHeatmap({ months, temps, counts });
      });
    }

    function renderTempMonthHeatmap({months, temps, counts}){
  const host = document.getElementById('temp-host');
  if (!host) return;              // ← added

  host.innerHTML = '';

      const cell = 14, gap = 4;
      const leftLabelsW = 54;  // numbers
      const topLabelsH  = 18;

      const subColsPerMonth = 4;
      const totalCols = months.length * subColsPerMonth;

      const width  = leftLabelsW + totalCols * (cell + gap) + 8;
      const height = topLabelsH  + temps.length * (cell + gap) + 8;

      const colors = ['#eaeef2','#c6e48b','#7bc96f','#239a3b','#196127'];
      const maxVal = Math.max(1, ...months.flatMap(m => temps.flatMap(t => [1,2,3,4].map(w => counts.get(`${m}|${w}|${t}`)||0))));
      const bucket = v => {
        if (v === 0) return 0;
        const f = v / maxVal;
        return (f < .2) ? 1 : (f < .4) ? 2 : (f < .7) ? 3 : 4;
      };

      const NS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('width', width);
      svg.setAttribute('height', height);
      svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
      svg.setAttribute('preserveAspectRatio', 'xMinYMin meet');

      // Month labels
      const gMonths = document.createElementNS(NS, 'g');
      for (let m = 0; m < months.length; m++){
        const d = new Date(`${months[m]}-01`);
        const label = d.toLocaleString(undefined, { month: 'short' });
        const x = leftLabelsW + (m * subColsPerMonth) * (cell + gap);
        const t = document.createElementNS(NS,'text');
        t.textContent = label;
        t.setAttribute('x', x);
        t.setAttribute('y', 10);
        t.setAttribute('font-size','12');
        t.setAttribute('fill','#333');
        gMonths.appendChild(t);
      }
      svg.appendChild(gMonths);

      // Temperature labels (rows)
      const gTemps = document.createElementNS(NS, 'g');
      for (let r = 0; r < temps.length; r++){
        const t = document.createElementNS(NS,'text');
        t.textContent = `${temps[r]}°`;
        t.setAttribute('x', 4);
        t.setAttribute('y', topLabelsH + r*(cell+gap) + cell - 2);
        t.setAttribute('font-size','12');
        t.setAttribute('fill','#333');
        gTemps.appendChild(t);
      }
      svg.appendChild(gTemps);

      // Cells
      const gCells = document.createElementNS(NS, 'g');
      for (let r = 0; r < temps.length; r++){
        const tempVal = temps[r];
        for (let m = 0; m < months.length; m++){
          for (let w = 1; w <= 4; w++){
            const val = counts.get(`${months[m]}|${w}|${tempVal}`) || 0;
            const colIndex = m * 4 + (w - 1);
            const rect = document.createElementNS(NS,'rect');
            rect.setAttribute('x', leftLabelsW + colIndex*(cell+gap));
            rect.setAttribute('y', topLabelsH  + r*(cell+gap));
            rect.setAttribute('width', cell);
            rect.setAttribute('height', cell);
            rect.setAttribute('rx', 2); rect.setAttribute('ry', 2);
            rect.setAttribute('fill', colors[bucket(val)]);
            rect.setAttribute('stroke', '#ccd3d9');
            rect.setAttribute('stroke-width', '1');
            rect.setAttribute('data-val', String(val));
            gCells.appendChild(rect);
          }
        }
      }
      svg.appendChild(gCells);

      host.appendChild(svg);

      const legend = document.createElement('div');
      legend.className = 'legend';
      legend.innerHTML = `Fewer
        <span class="box" style="background:${colors[0]}"></span>
        <span class="box" style="background:${colors[1]}"></span>
        <span class="box" style="background:${colors[2]}"></span>
        <span class="box" style="background:${colors[3]}"></span>
        <span class="box" style="background:${colors[4]}"></span>
        More`;
      host.appendChild(legend);
    }

    // ---------- Weather × Month (4 bins/month) ----------
    function buildWeatherMonthChart(files){
  const withDates = files
    .map(f => ({ f, m: f.match(/(\d{4}-\d{2}-\d{2})/) }))
    .filter(x => x.m)
    .map(x => ({ filename: x.f, dayStr: x.m[1] }));

  // Treat these as placeholders → ignore in chart
  const isPlaceholderWx = (w) => {
    if (!w) return true;
    const s = String(w).trim();
    return s === '' || /^weather$/i.test(s) || /^conditions?$/i.test(s) || /^n\/?a$/i.test(s) || /^unknown$/i.test(s);
  };

return Promise.all(
  withDates.map(x =>
    ensureSummary(x.filename).then(s => ({ ...x, ...s }))
  )
).then(rows => {
    const valid = rows.filter(r =>
      r && r.mileageKm != null && r.mileageKm >= MIN_KM_FOR_OVERVIEW &&
      r.issueCount > 0 && r.weatherAgg
    );

    const host = document.getElementById('weather-host');
    if (!host) return;

    const counts = new Map(); // `${ym}|${wb}|${wx}` -> n
    const monthsSet = new Set();
    const wxSet = new Set();

    valid.forEach(r => {
      const wx = String(r.weatherAgg).trim();
      if (isPlaceholderWx(wx)) return; // 🔹 skip "Weather" etc.

      const ym  = r.dayStr.slice(0,7);
      const day = parseInt(r.dayStr.slice(8,10), 10);
      const wb  = Math.min(4, Math.max(1, Math.ceil(day/7)));
      monthsSet.add(ym);
      wxSet.add(wx);

      const key = `${ym}|${wb}|${wx}`;
      counts.set(key, (counts.get(key)||0) + 1);
    });

    const months = Array.from(monthsSet).sort();
    const wxs = Array.from(wxSet).sort((a,b) => {
      const totalA = months.reduce((s, m) => s + [1,2,3,4].reduce((t,w)=> t + (counts.get(`${m}|${w}|${a}`)||0), 0), 0);
      const totalB = months.reduce((s, m) => s + [1,2,3,4].reduce((t,w)=> t + (counts.get(`${m}|${w}|${b}`)||0), 0), 0);
      if (totalB !== totalA) return totalB - totalA;
      return a.localeCompare(b);
    });

    if (!wxs.length){
      host.innerHTML = '<div style="color:#666;">No weather data found (placeholders ignored).</div>';
      return;
    }

    renderWeatherMonthHeatmap({ months, wxs, counts });
  });
}

    function renderWeatherMonthHeatmap({months, wxs, counts}){
  const host = document.getElementById('weather-host');
  if (!host) return;              // ← added

  host.innerHTML = '';

      const cell = 14, gap = 4;
      const leftLabelsW = 90;
      const topLabelsH  = 18;

      const subColsPerMonth = 4;
      const totalCols = months.length * subColsPerMonth;

      const width  = leftLabelsW + totalCols * (cell + gap) + 8;
      const height = topLabelsH  + wxs.length * (cell + gap) + 8;

      const colors = ['#eaeef2','#c6e48b','#7bc96f','#239a3b','#196127'];
      const maxVal = Math.max(1, ...months.flatMap(m => wxs.flatMap(w => [1,2,3,4].map(bin => counts.get(`${m}|${bin}|${w}`)||0))));
      const bucket = v => {
        if (v === 0) return 0;
        const f = v / maxVal;
        return (f < .2) ? 1 : (f < .4) ? 2 : (f < .7) ? 3 : 4;
      };

      const NS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('width', width);
      svg.setAttribute('height', height);
      svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
      svg.setAttribute('preserveAspectRatio', 'xMinYMin meet');

      // Month labels
      const gMonths = document.createElementNS(NS, 'g');
      for (let m = 0; m < months.length; m++){
        const d = new Date(`${months[m]}-01`);
        const label = d.toLocaleString(undefined, { month: 'short' });
        const x = leftLabelsW + (m * subColsPerMonth) * (cell + gap);
        const t = document.createElementNS(NS,'text');
        t.textContent = label;
        t.setAttribute('x', x);
        t.setAttribute('y', 10);
        t.setAttribute('font-size','12');
        t.setAttribute('fill','#333');
        gMonths.appendChild(t);
      }
      svg.appendChild(gMonths);

      // Weather labels (rows)
      const gWx = document.createElementNS(NS, 'g');
      for (let r = 0; r < wxs.length; r++){
        const t = document.createElementNS(NS,'text');
        t.textContent = wxs[r];
        t.setAttribute('x', 4);
        t.setAttribute('y', topLabelsH + r*(cell+gap) + cell - 2);
        t.setAttribute('font-size','12');
        t.setAttribute('fill','#333');
        gWx.appendChild(t);
      }
      svg.appendChild(gWx);

      // Cells
      const gCells = document.createElementNS(NS, 'g');
      for (let r = 0; r < wxs.length; r++){
        const wx = wxs[r];
        for (let m = 0; m < months.length; m++){
          for (let w = 1; w <= 4; w++){
            const val = counts.get(`${months[m]}|${w}|${wx}`) || 0;
            const colIndex = m * 4 + (w - 1);
            const rect = document.createElementNS(NS,'rect');
            rect.setAttribute('x', leftLabelsW + colIndex*(cell+gap));
            rect.setAttribute('y', topLabelsH  + r*(cell+gap));
            rect.setAttribute('width', cell);
            rect.setAttribute('height', cell);
            rect.setAttribute('rx', 2); rect.setAttribute('ry', 2);
            rect.setAttribute('fill', colors[bucket(val)]);
            rect.setAttribute('stroke', '#ccd3d9');
            rect.setAttribute('stroke-width', '1');
            rect.setAttribute('data-val', String(val));
            gCells.appendChild(rect);
          }
        }
      }
      svg.appendChild(gCells);

      host.appendChild(svg);

      const legend = document.createElement('div');
      legend.className = 'legend';
      legend.innerHTML = `Fewer
        <span class="box" style="background:${colors[0]}"></span>
        <span class="box" style="background:${colors[1]}"></span>
        <span class="box" style="background:${colors[2]}"></span>
        <span class="box" style="background:${colors[3]}"></span>
        <span class="box" style="background:${colors[4]}"></span>
        More`;
      host.appendChild(legend);
    }

    // ---------- EU Mileage Map (NEW) ----------
function buildEUMileageMap(files){
  const withDates = files
    .map(f => ({ f, m: f.match(/(\d{4}-\d{2}-\d{2})/) }))
    .filter(x => x.m)
    .map(x => ({ filename: x.f, dayStr: x.m[1] }));

return Promise.all(withDates.map(x =>
  ensureSummary(x.filename)
    .then(s => ({...x, ...s}))
    .then(r => {
      if (r.mileageKm == null || r.mileageKm < MIN_KM_FOR_OVERVIEW || !(r.issueCount > 0)) return null;
      return fetchCountriesForFile(r.filename).then(countries => ({...r, countries}));
    })
)).then(async rows => {
    const valid = rows.filter(Boolean);
    const agg = new Map();           // country -> total mileage (km)
    const issuePoints = [];          // all issue coordinates across valid sessions

    // Gather mileage + issue coordinates
    for (const r of valid){
      const euCountries = Array.isArray(r.countries)
        ? r.countries.map(canonicalEU).filter(Boolean)
        : [];
      if (euCountries.length){
        const share = r.mileageKm / euCountries.length;
        euCountries.forEach(cty => agg.set(cty, (agg.get(cty)||0) + share));
      }

      // Pull issue points from the workbook (fast scan)
      try{
        const { wb } = await loadWorkbook(r.filename);
        const pts = extractIssueCoordsFast(wb);
        if (pts && pts.length) issuePoints.push(...pts);
      }catch(e){ /* ignore */ }
    }

    renderEUMileageMap(agg, issuePoints);
  });
}

function renderEUMileageMap(agg, issuePoints = []){
  const hostId = 'eu-mileage-map';
  const container = document.getElementById(hostId);
  if (!container) return;

  container.innerHTML = '';

  const entries = Array.from(agg.entries()).filter(([,km]) => km > 0);
  if (!entries.length && (!issuePoints || !issuePoints.length)){
    container.outerHTML = `<div id="${hostId}" class="eu-mileage-map" style="display:flex;align-items:center;justify-content:center;color:#666;">No EU mileage data available yet.</div>`;
    return;
  }

  const map = L.map(container, { attributionControl:true, zoomControl:true });
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; OpenStreetMap contributors'
  }).addTo(map);

  const vectorRenderer = L.canvas({ padding: 0.5 });
  map.addLayer(vectorRenderer);

  // --- Black trace layer (tiny dots) ---
if (issuePoints && issuePoints.length){
  const MAX_POINTS = 25000;
  const stride = Math.max(1, Math.ceil(issuePoints.length / MAX_POINTS));
  const isOK = (p) => Array.isArray(p) && p.length === 2 &&
    Number.isFinite(p[0]) && Number.isFinite(p[1]) &&
    p[0] >= -90 && p[0] <= 90 && p[1] >= -180 && p[1] <= 180;

  const dots = [];
  for (let i = 0; i < issuePoints.length; i += stride){
    const p = issuePoints[i];
    if (!isOK(p)) continue;
    dots.push(L.circleMarker(p, {
      renderer: vectorRenderer,
      radius: 1.5,
      color: '#000',
      weight: 0,
      fillColor: '#000',
      fillOpacity: 0.45
    }));
  }
  if (dots.length) L.layerGroup(dots).addTo(map);
}

  // --- Country bubbles (same as before) ---
  const latlngs = [];
  const maxKm = entries.length ? Math.max(...entries.map(([,km]) => km)) : 0;
  const minR = 6, maxR = 30;

  entries.forEach(([country, km]) => {
    const [lat, lon] = EU_CENTROIDS[country] || [null, null];
    if (lat == null || lon == null) return;
    latlngs.push([lat, lon]);

    const r = (function(){
      if (maxKm <= 0) return minR;
      const f = Math.sqrt(km / maxKm);
      return Math.round(minR + f * (maxR - minR));
    })();

    const marker = L.circleMarker([lat,lon], {
      radius: r,
      color: '#900',
      weight: 1,
      fillColor: '#d00',
      fillOpacity: 0.7
    }).addTo(map);

    marker.bindTooltip(`${Math.round(km)} km`, {
      permanent: true,
      direction: 'center',
      className: 'eu-mileage-label'
    });
  });

const allBounds = latlngs.slice();

const isOKBound = (p) => Array.isArray(p) && p.length === 2 &&
  Number.isFinite(p[0]) && Number.isFinite(p[1]) &&
  p[0] >= -90 && p[0] <= 90 && p[1] >= -180 && p[1] <= 180;

if (issuePoints && issuePoints.length){
  const MAX_BOUNDS_SAMPLES = 2000;
  const jump = Math.max(1, Math.ceil(issuePoints.length / MAX_BOUNDS_SAMPLES));
  for (let i = 0; i < issuePoints.length; i += jump){
    const p = issuePoints[i];
    if (isOKBound(p)) allBounds.push(p);
  }
}

if (allBounds.length){
  map.fitBounds(allBounds, { padding:[20,20] });
} else {
  map.setView([54,15], 4);
}

requestAnimationFrame(() => map.invalidateSize());
setTimeout(() => map.invalidateSize(), 200);

  map.whenReady(() => map.invalidateSize());
  setTimeout(() => map.invalidateSize(), 100);
}

    // ---------- LATEST ROUTE PREVIEWS (latest 10, ≥1 km, issues > 0) ----------
