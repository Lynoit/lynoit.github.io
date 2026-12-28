
function validDriveTrace(trace) {
  if (trace?.version !== 1 || typeof trace.deviceId !== 'string' || !trace.deviceId.trim() ||
      !['Master', 'Slave'].includes(trace.role) || !Array.isArray(trace.points) || trace.points.length < 2) return false;
  let time = -Infinity;
  let distance = 0;
  for (const point of trace.points) {
    if (!Array.isArray(point) || point.length !== 4 || !point.every(Number.isFinite)) return false;
    const [ts, lat, lon, meters] = point;
    if (ts <= time || Math.abs(lat) > 90 || Math.abs(lon) > 180 || meters < distance) return false;
    time = ts;
    distance = meters;
  }
  return true;
}

function registeredDriveDevice(id) {
  return !['device not registered', 'device id unavailable'].includes(id.trim().toLowerCase());
}

function isSharedDrive(first, second, { maxGapMs, maxSeparationMeters, minSharedMeters }) {
  if (!validDriveTrace(first) || !validDriveTrace(second) || first.role === second.role ||
      !registeredDriveDevice(first.deviceId) || !registeredDriveDevice(second.deviceId) ||
      first.deviceId.trim().toLowerCase() === second.deviceId.trim().toLowerCase()) return false;

  // Always compare in the same direction, regardless of which report is open.
  const [master, slave] = first.role === 'Master' ? [first.points, second.points] : [second.points, first.points];
  let nextSlave = 0;
  let previousMaster;
  let previousSlave;
  let sharedMeters = 0;

  for (const point of master) {
    while (nextSlave < slave.length && slave[nextSlave][0] < point[0] - maxGapMs) nextSlave++;
    let bestIndex = -1;
    let bestDistance = Infinity;
    for (let i = nextSlave; i < slave.length && slave[i][0] <= point[0] + maxGapMs; i++) {
      const separation = haversine(point[1], point[2], slave[i][1], slave[i][2]);
      if (separation <= maxSeparationMeters && separation < bestDistance) {
        bestIndex = i;
        bestDistance = separation;
      }
    }
    if (bestIndex < 0) continue;

    const peer = slave[bestIndex];
    nextSlave = bestIndex + 1;
    if (previousMaster && point[0] - previousMaster[0] <= maxGapMs && peer[0] - previousSlave[0] <= maxGapMs) {
      sharedMeters += Math.min(
        point[3] - previousMaster[3], peer[3] - previousSlave[3],
        haversine(point[1], point[2], previousMaster[1], previousMaster[2]),
        haversine(peer[1], peer[2], previousSlave[1], previousSlave[2])
      );
      if (sharedMeters >= minSharedMeters) return true;
    } else {
      sharedMeters = 0;
    }
    previousMaster = point;
    previousSlave = peer;
  }
  return false;
}

async function showSharedDrive(filename, status) {
  const current = driveIndex.get(filename);
  if (!current) return;
  status.hidden = false;
  const options = window.AnnotatorConfig.driveMatch;
  const candidates = Array.from(driveIndex).filter(([candidate, other]) =>
    candidate !== filename && blobMeta.has(candidate) && other.role !== current.role &&
    other.start <= current.end + options.maxGapMs && current.start <= other.end + options.maxGapMs);
  status.textContent = `${current.role} session. Checking for a shared drive…`;

  async function loadTrace(entry) {
    const res = await fetch(`${BASE_URL}/${encodeURIComponent(entry.name)}?${SAS_TOKEN}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`GPS trace unavailable: HTTP ${res.status}`);
    const trace = await res.json();
    if (!validDriveTrace(trace) || trace.role !== entry.role) throw new Error('Invalid GPS trace');
    return trace;
  }

  try {
    const trace = candidates.length ? await loadTrace(current) : null;
    if (trace && !registeredDriveDevice(trace.deviceId)) {
      status.textContent = `${current.role} session. Register a distinct device ID for shared-drive detection.`;
      return;
    }
    let incomplete = false;
    for (const [candidate, entry] of candidates) {
      if (!status.isConnected) return;
      try {
        const peer = await loadTrace(entry);
        if (!isSharedDrive(trace, peer, options)) continue;
        const master = trace.role === 'Master' ? trace : peer;
        const slave = trace.role === 'Slave' ? trace : peer;
        status.textContent = `Master (${master.deviceId}) and Slave (${slave.deviceId}) recorded the same drive. `;
        const link = document.createElement('a');
        link.href = `#session=${encodeURIComponent(candidate)}`;
        link.textContent = `Open ${peer.role} session`;
        link.addEventListener('click', event => {
          if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          loadFile(candidate);
        });
        status.appendChild(link);
        return;
      } catch (error) {
        console.warn('Could not compare a GPS trace:', error);
        incomplete = true;
      }
    }
    status.textContent = incomplete ? `${current.role} session. Shared-drive check incomplete.`
      : `${current.role} session. No matching session found.`;
  } catch (error) {
    console.warn('Shared drive check failed:', error);
    status.textContent = `${current.role} session. Shared-drive check unavailable.`;
  }
}
