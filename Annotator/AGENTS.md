# Annotator Ecosystem — Codex working instructions

- Preserve the existing browser-only workflow unless the user approves an architectural change.
- Treat src/, config/ (non-secret), assets/, scripts/ and project.json as source of truth. Never edit dist directly.
- The numbered fragments in src/apps/*/main are ordered source slices, not independently loaded modules. Check project.json for ordering. Preserve order and classic global scope until an intentional module migration is requested.
- Keep shared config in src/shared/settings.js and config/local.example.js. Never commit, print or expose actual credentials, config/local.js, or production artifacts containing them.
- Use the user-provided test definitions. Do not invent missing ADAS test modes, thresholds or mapping data.
- Prefer small, targeted changes; keep backward compatibility with existing XLSX/JSON reports and the retained entry URLs unless the user authorizes a change.
- Do not use production fleet services for tests without explicit authorization. Use local fixtures and mocked responses.
- After every change run npm run build and npm run check; add relevant regression checks for behavioral changes.
- Update docs/MIGRATION.md or docs/ARCHITECTURE.md if paths, formats or integration contracts change.
