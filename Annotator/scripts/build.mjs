import { readFile, writeFile, mkdir, cp, rm, access } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "dist");
const manifest = JSON.parse(await readFile(join(root,"project.json"),"utf8"));
await rm(out,{recursive:true,force:true});
await mkdir(out,{recursive:true});
async function copy(source,target) {
  const dest=join(out,target);
  await mkdir(dirname(dest),{recursive:true});
  await cp(join(root,source),dest,{recursive:true});
}
await copy("config", "config");
try { await access(join(root,"config/local.js")); }
catch { await copy("config/local.example.js","config/local.js"); }
await copy("assets","assets");
await copy("src/shared/settings.js","shared/settings.js");
for(const file of ["index.html","portal.css","portal.js"]) await copy("src/portal/"+file,file);
for(const app of manifest.apps) {
  await copy(app.page,app.outputPage);
  for(const entry of app.assets) await copy(entry.source,entry.output);
  const fragments = await Promise.all(app.main.map(file=>readFile(join(root,file),"utf8")));
  const dest=join(out,"apps",app.name,"main.js");
  await mkdir(dirname(dest),{recursive:true});
  await writeFile(dest,fragments.join(""),"utf8");
  console.log(`Built ${app.name}: ${app.main.length} ordered source fragments`);
}
console.log("Static project built in dist/.");
