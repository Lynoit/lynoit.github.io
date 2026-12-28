// Copy to config/local.js and fill in authorized values before deployment.
// This file goes to the browser. Do not treat browser config as server-side security.
// Never commit config/local.js or a configured dist directory.
window.ANNOTATOR_LOCAL_CONFIG = {
  blobAccount: "annotationcsv",
  sessionBlobContainer: "annotator-sessions",
  // Full SAS URL for the new container.
  annotatorSasUrl: "",
  // Query string only, without the leading question mark.
  viewerSasToken: "",
  driveMatch: { maxGapMinutes: 3, maxSeparationMeters: 300, minSharedKilometers: 3 },
  speechKey: "",
  speechRegion: "northeurope",
  hereApiKey: "",
  weatherApiKey: "",
  // Use null until configured; blank strings are not valid credentials.
  viewerPassword: null,
  deleteUsername: null,
  deletePassword: null
};
