function getKpiButtonsMeta(){
  if (window.__KPI_META__) return Promise.resolve(window.__KPI_META__);

  const relUrl   = 'config/KPI_buttons.csv';
  const azureUrl = `${BASE_URL}/KPI_buttons.csv?${SAS_TOKEN}`;

  const parseText = (txt) => {
    const lines = txt.split(/\r?\n/).filter(l => l.trim() !== '');
    if (!lines.length){
      const meta = { totalKpis: 0, groups: new Map(), issueToGroup: new Map() };
      window.__KPI_META__ = meta;
      return meta;
    }

    const headerLine = lines[0];
    const delim = headerLine.includes(';') ? ';' : ',';
    const headers = headerLine.split(delim).map(h => h.trim().toLowerCase());

    const groupIdx = headers.findIndex(h =>
      h === 'group' || /group/.test(h)
    );
    const issueIdx = headers.findIndex(h =>
      h === 'issue' || /issue/.test(h) || /^kpi ?id$/.test(h) || /kpi.*id/.test(h)
    );

    let totalKpis = 0;
    const groups = new Map();
    const issueToGroup = new Map();

    for (let i = 1; i < lines.length; i++){
      const line = lines[i];
      if (!line.trim()) continue;

      // original behaviour: a KPI row contains "redButton" text
      const isKpiRow = line.indexOf('redButton') !== -1;
      if (!isKpiRow) continue;

      const parts = line.split(delim);
      totalKpis++;

      if (groupIdx >= 0){
        const g = (parts[groupIdx] || '').trim();
        if (g){
          groups.set(g, (groups.get(g) || 0) + 1);
        }
      }

      if (groupIdx >= 0 && issueIdx >= 0){
        const g = (parts[groupIdx] || '').trim();
        const issue = (parts[issueIdx] || '').trim();
        if (g && issue){
          issueToGroup.set(issue, g);
        }
      }
    }

    const meta = { totalKpis, groups, issueToGroup };
    window.__KPI_META__ = meta;
    return meta;
  };

  const fetchAndParse = (url) =>
    fetch(nc(url), { cache: 'default' })
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.text();
      })
      .then(parseText);

  return fetchAndParse(relUrl)
    .catch(() => fetchAndParse(azureUrl))
    .catch(() => null);
}

// Count total KPIs from KPI_buttons.csv (cached after first load)
function getTotalKpis(){
  return getKpiButtonsMeta().then(meta => meta ? meta.totalKpis : null);
}

