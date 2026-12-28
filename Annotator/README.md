# Annotator Ecosystem

**Version 0.1.0 — structural migration (28 December 2026)**

One web project, three existing applications, one set of test configurations.
No application framework, npm dependencies or backend added in this phase.

## Start

The archive already contains a static build in `dist/`.

1. Unzip the complete project.
2. Open it as one folder in Codex or your code editor.
3. At the project root, copy `config/local.example.js` to `config/local.js` and set your authorized deployment values (see below).
4. Build and verify:
   ```sh
   npm run build
   npm run check
   ```
5. Serve the built folder:
   ```sh
   npm start
   ```
   Browse to **http://localhost:8080/**. On Windows, if `python3` is unavailable, use `py -m http.server 8080 --directory dist`. Node.js 18+ and Python 3 are sufficient; no npm install is required.

For production, deploy **the contents of dist/** to the intended HTTPS static web host. In-car browser hardware APIs require a compatible secure origin and permissions. CDN, HERE, OSM, weather and cloud requests still depend on network availability and origin policy.

## Project structure

```text
Annotator_Project/
├── src/
│   ├── apps/
│   │   ├── annotator/   # In-car app: HTML, CSS, launch, feedback, 22 logic fragments
│   │   ├── devices/     # Fleet/device tracking: HTML, CSS, 10 logic fragments
│   │   └── reports/     # Test analysis: HTML, CSS, 18 logic fragments
│   ├── portal/           # New common entry page
│   └── shared/           # Shared deployment configuration
├── config/              # KPI catalogue, metadata questions, deployment settings
├── assets/              # Original logos/icons, when supplied
├── scripts/             # Build and static checks
├── docs/                # Architecture and migration notes
├── project.json         # Explicit ordered source-file manifest
├── package.json         # Build / check / start commands
├── AGENTS.md            # Instructions for future Codex work
└── dist/                # Generated static website; do not edit directly
```

Source fragments are **not independent ES modules** yet. The builder concatenates
each app's fragments in their original order into a single classic JavaScript
bundle. This preserves declaration hoisting, global scope, inline handlers and
startup timing as closely as possible during the migration. When changing a
function, edit its source fragment and rebuild, not its generated bundle.

## Configuration and security

The source contained credentials. They are **not copied into this project**.
Set values in your own untracked `config/local.js` before connecting to live data.
The original SAS tokens were due to expire on 30/31 December 2026; obtain fresh,
authorized, least-privilege tokens. Do not copy obsolete credentials blindly.

This is still a static browser application. Values in the deployed local.js are
visible to users of the site. The original viewer password/delete credential
checks remain client-side and are not security boundaries. A real authenticated
backend/short-lived upload grants are a separate future work item. Do not commit
local.js or a configured dist directory. Never deploy privileged tokens/passwords
to public hosts.

**The first build is deliberately unconfigured.** The home page tells you if
cloud credentials are absent. Reports Viewer requires configuration on
non-trusted hosts; the writer and Devices cannot access protected Azure data
until appropriate values are supplied.

## Included and missing inputs

The five supplied files are the only source inputs. Exact CSV bytes for
Metaqueries.csv and KPI_buttons.csv are included and shared by the applications.
The other test-mode CSVs, device mapping, speech corrections, optional report
section text and original graphics were not supplied. Add them at the locations
listed in docs/MIGRATION.md. Do not invent replacements for missing test definitions.

The new Road Test app and external AI/NUC/backend implementations were not
provided, so they are not recreated. Existing external links remain, except for
navigation between modules now within this project.

## Next steps

After this structural baseline is reviewed, implement functionality changes one
at a time (storage/recovery, timestamps, KPI correctness, common data model,
internal server integration, etc.). See docs/ARCHITECTURE.md for module ownership.
