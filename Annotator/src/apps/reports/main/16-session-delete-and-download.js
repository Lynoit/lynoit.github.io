function createModal(innerHtml) {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `<div class="modal-dialog">${innerHtml}</div>`;
  document.body.appendChild(overlay);
  return overlay;
}

function showDeleteAuthDialog(filename, filesToDelete) {
  const overlay = createModal(`
    <h3>Delete session</h3>
    <p>Enter admin credentials to delete this session.</p>
    <label>Username</label>
    <input type="text" name="username" autocomplete="off">
    <label>Password</label>
    <input type="password" name="password" autocomplete="off">
    <div class="modal-buttons">
      <button type="button" class="secondary-button cancel-btn">Cancel</button>
      <button type="button" class="danger-button auth-ok-btn">Continue</button>
    </div>
    <p class="modal-error" style="display:none;"></p>
  `);

  const dialog    = overlay.querySelector('.modal-dialog');
  const userInput = dialog.querySelector('input[name="username"]');
  const passInput = dialog.querySelector('input[name="password"]');
  const cancelBtn = dialog.querySelector('.cancel-btn');
  const okBtn     = dialog.querySelector('.auth-ok-btn');
  const errEl     = dialog.querySelector('.modal-error');

  cancelBtn.addEventListener('click', () => {
    document.body.removeChild(overlay);
  });

  okBtn.addEventListener('click', () => {
    const u = (userInput.value || '').trim();
    const p = passInput.value || '';

    if (u === window.AnnotatorConfig.deleteUsername && p === window.AnnotatorConfig.deletePassword) {
      document.body.removeChild(overlay);
      showDeleteConfirmDialog(filename, filesToDelete);
    } else {
      errEl.textContent = 'Invalid username or password.';
      errEl.style.display = 'block';
    }
  });

  userInput.focus();
}

function showDeleteConfirmDialog(filename, filesToDelete) {
  const listHtml = filesToDelete
    .map(f => `<li>${escapeHtml(f)}</li>`)
    .join('');

  const overlay = createModal(`
    <h3>Confirm deletion</h3>
    <p>The following files will be permanently deleted from Azure:</p>
    <ul>${listHtml}</ul>
    <div class="modal-buttons">
      <button type="button" class="secondary-button cancel-btn">Cancel</button>
      <button type="button" class="danger-button confirm-delete-btn">Yes, OK to delete</button>
    </div>
    <p class="modal-error modal-status" style="display:none;"></p>
  `);

  const dialog    = overlay.querySelector('.modal-dialog');
  const cancelBtn = dialog.querySelector('.cancel-btn');
  const confirmBtn = dialog.querySelector('.confirm-delete-btn');
  const statusEl   = dialog.querySelector('.modal-status');

  cancelBtn.addEventListener('click', () => {
    document.body.removeChild(overlay);
  });

  confirmBtn.addEventListener('click', () => {
    confirmBtn.disabled = true;
    cancelBtn.disabled  = true;
    statusEl.style.display = 'block';
    statusEl.textContent   = 'Deleting...';

    const deleteOne = (blobName) =>
      fetch(`${BASE_URL}/${blobName}?${SAS_TOKEN}`, { method: 'DELETE' })
        .then(res => {
          // treat 404 as "already gone", not an error
          if (!res.ok && res.status !== 404) {
            throw new Error(`Failed to delete ${blobName} (HTTP ${res.status})`);
          }
        });

    Promise.all(filesToDelete.map(deleteOne))
      .then(() => {
        statusEl.textContent = 'Session deleted. Reloading...';
        setTimeout(() => {
          document.body.removeChild(overlay);
          // Reload to refresh blob list + sidebar
          location.reload();
        }, 800);
      })
      .catch(err => {
        console.error(err);
        statusEl.textContent = 'Delete failed: ' + err.message;
        confirmBtn.disabled = false;
        cancelBtn.disabled  = false;
      });
  });
}

function encodeBlobName(blobName) {
  return String(blobName)
    .split('/')
    .map(encodeURIComponent)
    .join('/');
}

function uniqueSorted(arr) {
  return Array.from(new Set(arr.filter(Boolean)))
    .sort((a, b) => a.localeCompare(b));
}

function getSessionFiles(filename) {
  const baseNoExt = filename.replace(/\.xlsx$/i, '');

  // Canonical expected files for one session.
  // Keep this in sync with filesToDelete.
  const expectedFiles = [
    filename,                            // Excel report
    `${baseNoExt}.json`,                 // parsed summary JSON
    `${baseNoExt}.zip`,                  // issue images
    `${baseNoExt}_2.zip`,                // speed/acceleration plots
    `${baseNoExt}.txt`,                  // generated report text
    `${baseNoExt}_audio.zip`,            // audio file
    `${baseNoExt}_report.md`,            // generated report md
    `${baseNoExt}_report.pdf`,           // generated report pdf
    `${baseNoExt}_route_infographic.png` // route infographic
  ];

  // Also include future/extra files that follow the same session prefix,
  // but avoid accidentally zipping an old generated "session_files" ZIP.
  const discoveredFiles = Array.from(blobMeta.keys())
    .filter(name =>
      (name.startsWith(`${baseNoExt}.`) || name.startsWith(`${baseNoExt}_`)) &&
      !/^_[0-9a-f]{24}[._]/.test(name.slice(baseNoExt.length)) &&
      !/_session_files\.zip$/i.test(name)
    );

  return uniqueSorted([...expectedFiles, ...discoveredFiles]);
}

async function downloadSessionZip(filename, buttonEl) {
  const baseNoExt = filename.replace(/\.xlsx$/i, '');
  const sessionFiles = getSessionFiles(filename);

  const zip = new JSZip();
  const originalText = buttonEl ? buttonEl.textContent : '';
  const missingFiles = [];
  let addedCount = 0;

  try {
    if (buttonEl) {
      buttonEl.disabled = true;
      buttonEl.textContent = `Preparing ZIP 0/${sessionFiles.length}…`;
    }

    for (let i = 0; i < sessionFiles.length; i++) {
      const blobName = sessionFiles[i];

      if (buttonEl) {
        buttonEl.textContent = `Adding ${i + 1}/${sessionFiles.length}…`;
      }

      const url = `${BASE_URL}/${encodeBlobName(blobName)}?${SAS_TOKEN}`;
      const res = await fetch(url, { cache: 'no-store' });

      // Some sessions may not have every optional file yet.
      // Skip missing optional files instead of failing the whole ZIP.
      if (res.status === 404) {
        missingFiles.push(blobName);
        continue;
      }

      if (!res.ok) {
        throw new Error(`Failed to download ${blobName} (HTTP ${res.status})`);
      }

      const data = await res.arrayBuffer();

      // Store only the file name inside the session folder.
      // If blobName ever contains folders, this avoids duplicating paths.
      const shortName = blobName.split('/').pop();
      zip.file(`${baseNoExt}/${shortName}`, data);

      addedCount++;
    }

    if (!addedCount) {
      alert('No downloadable files were found for this session.');
      return;
    }

    if (buttonEl) {
      buttonEl.textContent = 'Creating ZIP…';
    }

    const zipBlob = await zip.generateAsync({ type: 'blob' });
    const zipUrl = URL.createObjectURL(zipBlob);

    const a = document.createElement('a');
    a.href = zipUrl;
    a.download = `${baseNoExt}_session_files.zip`;
    document.body.appendChild(a);
    a.click();
    a.remove();

    URL.revokeObjectURL(zipUrl);

    if (missingFiles.length) {
      console.warn('Missing optional session files:', missingFiles);
    }
  } catch (err) {
    console.error(err);
    alert('Could not create session ZIP:\n' + err.message);
  } finally {
    if (buttonEl) {
      buttonEl.disabled = false;
      buttonEl.textContent = originalText || 'Download all session files';
    }
  }
}
    
