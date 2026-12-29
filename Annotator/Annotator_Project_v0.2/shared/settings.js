// Shared deployment settings. The legacy apps still consume classic globals
// in their original bundle order; no test algorithms are implemented here.
(function () {
  const local = window.ANNOTATOR_LOCAL_CONFIG || {};
  const account = local.blobAccount || "annotationcsv";
  const container = local.sessionBlobContainer || "";
  const blobBaseUrl = /^[a-z0-9]{3,24}$/.test(account) &&
    /^(?!.*--)[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(container)
    ? `https://${account}.blob.core.windows.net/${container}` : "";
  let writerToken = "";
  if (blobBaseUrl && local.annotatorSasUrl) {
    try {
      const url = new URL(local.annotatorSasUrl);
      const endpoint = url.origin + url.pathname.replace(/\/$/, "");
      if (endpoint === blobBaseUrl || endpoint === `https://${account}.blob.core.windows.net`) {
        writerToken = url.search.slice(1);
      }
    } catch { }
  }
  const toCredential = value => typeof value === "string" && value.trim() ? value : null;
  const positiveOr = (value, fallback) => Number.isFinite(value) && value > 0 ? value : fallback;
  window.AnnotatorConfig = Object.freeze({
    blobAccount: account,
    blobContainer: container,
    blobBaseUrl,
    writerSasToken: writerToken,
    viewerSasToken: String(local.viewerSasToken || "").replace(/^\?/, ""),
    driveMatch: Object.freeze({
      maxGapMs: positiveOr(local.driveMatch?.maxGapMinutes, 3) * 60_000,
      maxSeparationMeters: positiveOr(local.driveMatch?.maxSeparationMeters, 300),
      minSharedMeters: positiveOr(local.driveMatch?.minSharedKilometers, 3) * 1000
    }),
    speechKey: local.speechKey || "",
    speechRegion: local.speechRegion || "northeurope",
    hereApiKey: local.hereApiKey || "",
    weatherApiKey: local.weatherApiKey || "",
    viewerPassword: toCredential(local.viewerPassword),
    deleteUsername: toCredential(local.deleteUsername),
    deletePassword: toCredential(local.deletePassword),
    hasWriterCredentials: Boolean(writerToken),
    hasViewerCredentials: Boolean(local.viewerSasToken)
  });
})();
