const cfg = window.AnnotatorConfig;
if (!cfg.hasWriterCredentials || !cfg.hasViewerCredentials) {
  const status = document.getElementById("config-status");
  status.textContent = "Cloud credentials are not configured. Set config/local.js before connecting to live data.";
  status.hidden = false;
}
const device = new URLSearchParams(location.search).get("device");
if (device) {
  document.getElementById("open-annotator").href =
    "Annotator.html?" + new URLSearchParams({ device });
}
