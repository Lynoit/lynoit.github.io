import {readFile} from "node:fs/promises";
import {resolve,dirname,join} from "node:path";
import {fileURLToPath} from "node:url";
import vm from "node:vm";
import assert from "node:assert/strict";
const root=resolve(dirname(fileURLToPath(import.meta.url)),"..");
async function runFunctions(file,start,end,initial={}){
  const source=await readFile(join(root,file),"utf8");
  const index=source.indexOf(start),stop=source.indexOf(end,index+1);
  assert(index>=0&&stop>index,"Function boundaries");
  const context=vm.createContext({...initial});
  vm.runInContext(source.slice(index,stop),context);
  return context;
}
// These are snapshot tests of existing behavior, including known limitations.
// They guard structural moves; a future intentional logic change should update them.
const road=await runFunctions("src/apps/annotator/main/05-road-classification.js",
  "function normalizeHereFc(","function triggerRoadTypeChangeWarning(",{
    currentHereRoadType:"",currentOsmRoadTypeRaw:"unknown",
    latestHereSpeedForRoadCategory:null,latestOsmSpeedForRoadCategory:null
  });
const cases=[
  ["FC1 controlled-access","residential",30,30,"Highway"],
  ["FC3","primary",50,80,"City"],
  ["FC1","trunk",80,80,"Highway"],
  ["FC3","trunk",80,80,"Highway"],
  ["FC2","primary",80,80,"Country"],
  ["FC5","unknown",null,null,"City"],
  ["","motorway",null,null,"Highway"],
  ["","unknown",null,70,"Country"],
  ["","unknown",null,null,"Unknown"]
];
for(const [here,osm,hs,os,expected] of cases){
  Object.assign(road,{currentHereRoadType:here,currentOsmRoadTypeRaw:osm,
    latestHereSpeedForRoadCategory:hs,latestOsmSpeedForRoadCategory:os});
  assert.equal(road.classifyRoadCategory(),expected);
}
const score=await runFunctions("src/apps/reports/main/12-kpi-scoring.js",
  "function scoreFromRate(","const SCORE_LABEL");
for(const [rate,expected] of [[100,1],[50,2],[20,3],[10,4],[5,5],[2,6],[1.5,7],[0.5,8],[0,9]]){
  assert.equal(score.scoreFromRate(rate),expected);
}
const status=await runFunctions("src/apps/devices/main/08-latest-device-status.js",
  "function getEffectiveSeenTime(","function formatAge(");
for(const [ms,expected] of [[5*60e3,"Active"],[30*60e3,"Recent"],[25*3600e3,"Offline"]]){
  assert.equal(status.getDeviceStatus({coordinateTimestamp:Date.now()-ms}).label,expected);
}
assert.equal(status.getDeviceStatus({}).label,"No GPS");
console.log("PASS: existing road classification, KPI score and device freshness rules preserved (22 cases).");

const geo = await runFunctions("src/apps/reports/main/03-workbook-cache-and-helpers.js",
  "function haversine(", "function setTitleLoading(");
const drive = await runFunctions("src/apps/reports/main/19-shared-drive.js",
  "function validDriveTrace(", "async function showSharedDrive(", { haversine: geo.haversine });
const baseTime = Date.UTC(2026, 0, 1);
const master = { version: 1, role: "Master", deviceId: "tablet-a", points: Array.from({ length: 42 },
  (_, i) => [baseTime + i * 10_000, i * 0.0009, 0, i * 100]) };
const slave = { version: 1, role: "Slave", deviceId: "tablet-b", points: master.points.map(
  ([time, lat, lon, meters]) => [time + 90_000, lat, lon + 0.001, meters]) };
const matchOptions = { maxGapMs: 180_000, maxSeparationMeters: 300, minSharedMeters: 3000 };
const compareDrive = (first, second) => drive.isSharedDrive(first, second, matchOptions);
assert.equal(compareDrive(master, slave), true, "Same drive with clock skew and different lanes");
assert.equal(compareDrive(slave, master), true, "Same result from the Slave report");
assert.equal(compareDrive(master, { ...slave, deviceId: master.deviceId }), false, "Same device");
assert.equal(compareDrive(master, { ...slave, role: master.role }), false, "Same role");
assert.equal(compareDrive(master, { ...slave, points: slave.points.slice(0, 20) }), false, "Insufficient shared distance");
assert.equal(compareDrive(master, { ...slave, points: slave.points.map(([t, lat, , m]) => [t, lat, 0.005, m]) }), false, "Too far away");
assert.equal(compareDrive(master, { ...slave, points: slave.points.map(([t, ...fix]) => [t + 3600_000, ...fix]) }), false, "Different time");
assert.equal(compareDrive(master, { ...slave, points: slave.points.map(([t]) => [t, 0, 0, 0]) }), false, "Stationary device");
assert.equal(compareDrive(master, { ...slave, points: [slave.points[0], slave.points.at(-1)] }), false, "Long hole in GPS coverage");
assert.equal(compareDrive(master, {}), false, "Legacy report without trace");

const masterEntry = { name: "master_drive.json", role: "Master", start: baseTime, end: master.points.at(-1)[0] };
const slaveEntry = { name: "slave_drive.json", role: "Slave", start: slave.points[0][0], end: slave.points.at(-1)[0] };
const traceByName = new Map([[masterEntry.name, master], [slaveEntry.name, slave]]);
const pairedStatus = { isConnected: true, appendChild(link) { this.link = link; } };
let openedFile;
const driveViewer = await readFile(join(root, "src/apps/reports/main/19-shared-drive.js"), "utf8");
const viewer = vm.createContext({
  BASE_URL: "https://testaccount.blob.core.windows.net/new-sessions", SAS_TOKEN: "fixture",
  haversine: geo.haversine, window: { AnnotatorConfig: { driveMatch: matchOptions } },
  driveIndex: new Map([["master.xlsx", masterEntry], ["slave.xlsx", slaveEntry]]),
  blobMeta: new Map([["master.xlsx", baseTime], ["slave.xlsx", baseTime]]),
  fetch: async url => {
    const trace = traceByName.get(new URL(url).pathname.split("/").at(-1));
    return { ok: Boolean(trace), json: async () => trace };
  },
  document: { createElement: () => ({ addEventListener(event, callback) { this[event] = callback; } }) },
  loadFile: filename => { openedFile = filename; }, console
});
vm.runInContext(driveViewer, viewer);
await viewer.showSharedDrive("master.xlsx", pairedStatus);
assert.match(pairedStatus.textContent, /Master \(tablet-a\) and Slave \(tablet-b\) recorded the same drive/);
assert.equal(pairedStatus.link.href, "#session=slave.xlsx");
pairedStatus.link.click({ preventDefault() {} });
assert.equal(openedFile, "slave.xlsx");

const settings = await readFile(join(root, "src/shared/settings.js"), "utf8");
function parseSettings(config) {
  const window = { ANNOTATOR_LOCAL_CONFIG: config };
  vm.runInNewContext(settings, { window, URL });
  return window.AnnotatorConfig;
}
const azure = { blobAccount: "testaccount", sessionBlobContainer: "new-sessions" };
const endpoint = "https://testaccount.blob.core.windows.net/new-sessions";
assert.equal(parseSettings({ ...azure, annotatorSasUrl: `${endpoint}?fixture` }).writerSasToken, "fixture");
assert.equal(parseSettings({ ...azure, annotatorSasUrl: `${endpoint}/?fixture` }).blobBaseUrl, endpoint);
assert.equal(parseSettings({ ...azure, annotatorSasUrl: "https://testaccount.blob.core.windows.net/old?fixture" }).writerSasToken, "");
assert.equal(parseSettings({ ...azure, annotatorSasUrl: "https://elsewhere.example/new-sessions?fixture" }).writerSasToken, "");
assert.equal(parseSettings({ blobContainer: "old" }).blobBaseUrl, "", "Require a deliberate storage cutover");

let captureOptions;
let trackStops = 0;
class TestRecorder extends EventTarget {
  state = "inactive";
  mimeType = "video/webm";
  start() { this.state = "recording"; }
  stop() {
    this.state = "inactive";
    this.dispatchEvent(Object.assign(new Event("dataavailable"), { data: new Blob(["video bytes"]) }));
    this.dispatchEvent(new Event("stop"));
  }
}
const track = Object.assign(new EventTarget(), {
  getSettings: () => ({ frameRate: 5 }),
  stop: () => trackStops++
});
const videoUi = {};
const video = await runFunctions("src/apps/annotator/main/13-map-and-camera.js",
  "let sessionVideo =", "async function uploadSessionVideo(", {
    wantsSessionVideo: false, sessionEnded: false, Blob, MediaRecorder: TestRecorder,
    markDirty() {}, document: { getElementById: () => videoUi }, console,
    navigator: { mediaDevices: { getUserMedia: async options => {
      captureOptions = options;
      return { getTracks: () => [track], getVideoTracks: () => [track] };
    } } }
  });
await video.startSessionVideo();
assert.equal(captureOptions, undefined, "Opt-out does not open the camera");
video.wantsSessionVideo = true;
await video.startSessionVideo();
assert.equal(captureOptions.audio, false);
assert.equal(captureOptions.video.frameRate.exact, 5);
assert.equal(videoUi.textContent, "Recording video (5 fps)");
assert.equal(await (await video.finishSessionVideo()).text(), "video bytes");
assert.equal(trackStops, 1, "Final chunk is read and camera is closed");
console.log("PASS: shared-drive matching, Azure container selection and optional 5 fps video lifecycle verified using fixtures.");

const manifest = JSON.parse(await readFile(join(root, "project.json"), "utf8"));
const annotatorFiles = manifest.apps.find(app => app.name === "annotator").main;
const annotatorBundle = (await Promise.all(annotatorFiles.map(file => readFile(join(root, file), "utf8")))).join("");

async function exerciseGpsStartup(role, secure = true) {
  const elements = new Map();
  function element(id) {
    if (!elements.has(id)) elements.set(id, {
      textContent: "", value: "", hidden: true, style: {}, dataset: {}, addEventListener() {}, setAttribute() {},
      querySelectorAll: () => [],
      classList: { add() {}, remove() {} }
    });
    return elements.get(id);
  }
  let onFix;
  let onGpsError;
  let onRefreshFix;
  let onRefreshError;
  let refreshRequests = 0;
  let gpsTick;
  let fixtureNow = baseTime;
  let clearedWatch;
  let openedAudio = false;
  const uploads = [];
  const gpsErrors = [];
  const pending = new Promise(() => {});
  class FixtureDate extends Date {
    constructor(...args) { super(...(args.length ? args : [fixtureNow])); }
    static now() { return fixtureNow; }
  }
  const fixture = {
    Date: FixtureDate,
    isSecureContext: secure,
    AnnotatorConfig: {},
    addEventListener() {},
    navigator: { geolocation: {
      watchPosition(fix, error) { onFix = fix; onGpsError = error; return 42; },
      getCurrentPosition(fix, error, options) {
        assert.equal(options.maximumAge, 0, "Recovery requests a fresh location");
        onRefreshFix = fix;
        onRefreshError = error;
        refreshRequests++;
      },
      clearWatch(id) { clearedWatch = id; }
    } },
    document: {
      body: element("body"), getElementById: element, querySelector: element,
      querySelectorAll: () => [], addEventListener() {}
    },
    crypto: { getRandomValues: bytes => bytes.fill(1) },
    console: { log() {}, warn(message, error) { if (message === "GPS display update failed:") gpsErrors.push(String(error)); }, error() {} },
    setTimeout() {}, setInterval(fn, ms) { if (ms === 2_000) gpsTick = fn; }, clearInterval() {}
  };
  fixture.window = fixture;
  const app = vm.createContext(fixture);
  vm.runInContext(annotatorBundle, app);
  Object.assign(app, {
    getBatteryStatusText: () => pending,
    ensureMotionAccess: () => pending,
    initAccelMonitorUi() {},
    loadCorrections: async () => {},
    buildButtons() {},
    measureAzureClockOffset() {},
    runCloudUploads: async () => {},
    updateDayPhase() {},
    shouldLookupOsm: () => false,
    shouldLookupHere: () => false,
    showEndSessionOverlay() {}, updateEndSessionUi() {}, setEndStep() {},
    // Audio hooks must not run in Slave mode, even if a browser leaves them pending.
    stopVoiceControl: () => { openedAudio = true; return pending; },
    stopContinuousAudioRecording: () => { openedAudio = true; return pending; },
    createAudioZipBlob: () => { openedAudio = true; return pending; },
    uploadMinimalJsonToAzure: async () => { uploads.push("json"); },
    uploadWorkbookToAzure: async () => { uploads.push("xlsx"); },
    uploadDriveTrace: async () => { uploads.push("gps"); return true; }
  });
  vm.runInContext(`sessionRole = ${JSON.stringify(role)}; startApp();`, app);
  if (!secure) {
    assert.equal(onFix, undefined);
    assert.match(element("gpsStatus").textContent, /requires HTTPS/);
    return;
  }
  assert.equal(typeof onFix, "function", `${role} watches GPS with optional work pending`);
  assert.match(element("mapStatus").textContent, /Map unavailable/, "Leaflet is missing from this fixture");
  onGpsError({ code: 1 });
  assert.match(element("gpsStatus").textContent, /permission denied/);
  fixtureNow += 10_000;
  gpsTick();
  assert.equal(refreshRequests, 0, "Do not retry after permission was denied");
  const firstTime = fixtureNow;
  element("dayPhase").textContent = "Phase: Day";
  element("weatherIcon").alt = "Clear";
  onFix({ timestamp: firstTime, coords: { latitude: 57.7, longitude: 11.9, accuracy: 10 } });
  assert.match(element("gpsStatus").textContent, /GPS active/);
  assert.match(element("location").innerHTML, /57\.7/);
  assert.equal(vm.runInContext("samplingTable[0].gpsTimestampMs", app), firstTime);
  fixtureNow += 4_000;
  const walkFix = { timestamp: fixtureNow, coords: { latitude: 57.70008, longitude: 11.9, accuracy: 10 } };
  onFix(walkFix);
  assert.deepEqual(gpsErrors, []);
  assert.match(element("speed").textContent, /Speed: [1-9]/, `${role} shows speed after movement`);
  assert.match(element("totalDistance").textContent, /8 m/, `${role} shows walking distance`);
  assert.equal(vm.runInContext("positions.length", app), 2, `${role} updates the route`);
  assert.ok(vm.runInContext("weatherDistances.Clear > 0 && phaseDistances.Day > 0", app));
  vm.runInContext("lastTableUpdate = 0", app);
  await app.maybeUpdateTables();
  assert.match(element("weatherTable").innerHTML, /Clear/);
  assert.match(element("phaseTable").innerHTML, /Day/);
  fixtureNow += 10_000;
  onFix(walkFix);
  gpsTick();
  assert.match(element("gpsStatus").textContent, /No recent GPS position/);
  assert.match(element("gpsFixDetails").textContent, /10 s ago/);
  assert.equal(refreshRequests, 1, `${role} requests a fresh fix when the watch stops advancing`);
  gpsTick();
  assert.equal(refreshRequests, 1, "Only one recovery request can be pending");
  onRefreshFix({ timestamp: fixtureNow, coords: { latitude: 57.7002, longitude: 11.9, accuracy: 10 } });
  assert.match(element("gpsStatus").textContent, /GPS active/);
  assert.match(element("totalDistance").textContent, /22 m/);
  assert.match(element("gpsFixDetails").textContent, /0 s ago/);
  onFix(walkFix);
  assert.equal(vm.runInContext("positions.length", app), 3, "Reject an older fix arriving after recovery");
  fixtureNow += 10_000;
  gpsTick();
  onRefreshError({ code: 3 });
  gpsTick();
  assert.match(element("gpsStatus").textContent, /GPS timed out/, "Keep a timeout visible between attempts");
  if (role === "Slave") {
    assert.equal(element("uploadNowButton").disabled, false, "Slave can upload after its first fix");
    await app.stopTesting();
    assert.equal(openedAudio, false);
    assert.equal(clearedWatch, 42);
    assert.deepEqual(uploads, ["json", "xlsx", "gps"]);
  }
}
await exerciseGpsStartup("Master");
await exerciseGpsStartup("Slave");
await exerciseGpsStartup("Slave", false);
console.log("PASS: Master and Slave GPS startup, walking distance, stale watch recovery, and Slave shutdown/upload with a mocked browser.");
