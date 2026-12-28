    async function listAzureBlobs() {
      if (!AZURE_BASE_URL) throw new Error('Configure the Azure session container.');
      const all = [];
      let marker = '';

      do {
        let url = `${AZURE_BASE_URL}?restype=container&comp=list&${SAS_TOKEN}`;
        if (marker) url += `&marker=${encodeURIComponent(marker)}`;

        const res = await fetch(nc(url), { cache: 'no-store' });
        if (!res.ok) throw new Error(`Azure list failed: HTTP ${res.status}`);

        const xml = await res.text();
        const doc = new DOMParser().parseFromString(xml, 'application/xml');

        const parserError = doc.querySelector('parsererror');
        if (parserError) throw new Error('Could not parse Azure blob list XML');

        for (const b of Array.from(doc.getElementsByTagName('Blob'))) {
          const name = b.getElementsByTagName('Name')[0]?.textContent || '';
          const lm = b.getElementsByTagName('Last-Modified')[0]?.textContent || '';
          all.push({
            name,
            lastModifiedMs: Date.parse(lm) || 0,
            source: 'azure'
          });
        }

        marker = doc.getElementsByTagName('NextMarker')[0]?.textContent || '';
      } while (marker);

      return all;
    }

    function getWorkbookUrl(blob) {
      return `${AZURE_BASE_URL}/${encodeURIComponent(blob.name)}?${SAS_TOKEN}`;
    }

    // ==========================================================
    // WORKBOOK EXTRACTION
    // ==========================================================

