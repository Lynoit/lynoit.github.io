// Copy to config/local.js and fill in authorized values before deployment.
// This file goes to the browser. Do not treat browser config as server-side security.
// Never commit config/local.js or a configured dist directory.
window.ANNOTATOR_LOCAL_CONFIG = {
  blobAccount: "baxlynannotator",
  sessionBlobContainer: "csv",
  // Full SAS URL for the new container.
  annotatorSasUrl: "https://baxlynannotator.blob.core.windows.net/?sv=2026-02-06&ss=bfqt&srt=sco&sp=rwdlacupiytfx&se=2029-12-29T19:10:02Z&st=2026-12-29T10:55:02Z&spr=https&sig=5%2BF8JF8ig2%2FBIpiT4TLbsdcORIXPIxYMvOms32H%2FXAE%3D",
  // Query string only, without the leading question mark.
  viewerSasToken: "sv=2026-02-06&ss=bfqt&srt=sco&sp=rwdlacupiytfx&se=2029-12-29T19:10:02Z&st=2026-12-29T10:55:02Z&spr=https&sig=5%2BF8JF8ig2%2FBIpiT4TLbsdcORIXPIxYMvOms32H%2FXAE%3D",
  driveMatch: { maxGapMinutes: 3, maxSeparationMeters: 300, minSharedKilometers: 3 },
  speechKey: "",
  speechRegion: "northeurope",
  hereApiKey: "",
  weatherApiKey: "",
  // Use null until configured; blank strings are not valid credentials.
  viewerPassword: "workpackage",
  deleteUsername: null,
  deletePassword: null
};
