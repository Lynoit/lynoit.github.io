import {readFile,readdir,access} from "node:fs/promises";
import {dirname,join,resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {spawnSync} from "node:child_process";
import assert from "node:assert/strict";
const root=resolve(dirname(fileURLToPath(import.meta.url)),".."),dist=join(root,"dist");
const manifest=JSON.parse(await readFile(join(root,"project.json"),"utf8"));
async function walk(dir){
  const files=[];
  for(const entry of await readdir(dir,{withFileTypes:true})){
    if(entry.isDirectory()) files.push(...await walk(join(dir,entry.name)));
    else files.push(join(dir,entry.name));
  }
  return files;
}
let js=0;
for(const file of await walk(dist)){
  if(file.endsWith(".js")){
    const result=spawnSync(process.execPath,["--check",file],{encoding:"utf8"});
    assert.equal(result.status,0,result.stderr);
    js++;
  }
}
for(const app of manifest.apps){
  const expected=(await Promise.all(app.main.map(f=>readFile(join(root,f),"utf8")))).join("");
  assert.equal(await readFile(join(dist,"apps",app.name,"main.js"),"utf8"),expected,"Bundle ordering");
}
let html=0;
for(const file of await walk(dist)){
  if(!file.endsWith(".html")) continue;
  const contents=await readFile(file,"utf8");
  for(const match of contents.matchAll(/<(?:script|link)\b[^>]+(?:src|href)=["']([^"']+)["']/gi)){
    const rel=match[1];
    if(/^(https?:|\/\/|data:)/.test(rel)||rel.startsWith("assets/")) continue;
    await access(join(dirname(file),rel));
  }
  html++;
}
for(const file of ["Metaqueries.csv","KPI_buttons.csv"]){
  const source=await readFile(join(root,"config",file));
  assert.deepEqual(await readFile(join(dist,"config",file)),source);
}
const logoPath = "assets/AnnotatorLogo.png";
assert.deepEqual(await readFile(join(dist, logoPath)), await readFile(join(root, logoPath)));
const devicesPage = await readFile(join(dist, "Annotator_devices.html"), "utf8");
const reportsMain = await readFile(join(dist, "apps/reports/main.js"), "utf8");
assert.ok(devicesPage.includes(`src="${logoPath}"`), "Devices page logo path");
assert.ok(reportsMain.includes(`logoImg.src = '${logoPath}'`), "Reports sidebar logo path");
console.log(`PASS: ${js} generated JS files parsed, ${html} HTML entry pages checked, ordered bundles, supplied CSVs and logo verified.`);
