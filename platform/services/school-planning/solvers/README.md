# Staging Timetable Engines

Both engines use the portal's blank two-semester model. Returned placements go through the portal's existing rules and independent audit. Neither engine saves a timetable.

## MiniSAT

Use MiniSAT source revision `37dc6c67e2af26379d88ce349eb9c4c6160e8543` and Emscripten 4.0.23. With Emscripten active, build and package the worker from the workspace root.

```powershell
& allocation-planner/solver/build-minisat-wasm.ps1 -Source outputs/minisat-upstream -Output outputs/minisat-module.mjs
node allocation-planner/solver/package-minisat.cjs outputs/minisat-module.mjs outputs/minisat-module.wasm outputs/TimetableSolverWorker.html
```

Add `TimetableSolverWorker.html` to the staging Apps Script release. The portal passes the WebAssembly bytes directly to the worker and sends its placements back for audit. The worker payload includes MiniSAT's licence.

## CP-SAT

Deploy this directory's Dockerfile to a school-approved HTTPS host. Configure a strong `TIMETABLE_SOLVER_TOKEN` and enough CPU for the configured `SOLVER_WORKERS` (default 8). Set the staging Apps Script properties `TIMETABLE_STAGING_SOLVER_URL` to the HTTPS `/solve` endpoint and `TIMETABLE_STAGING_SOLVER_TOKEN` to the same token. The portal sends constraint identifiers and available slots, and the service returns option indexes. The service does not persist the request.

## Acceptance Check

In staging, open Timetable Pull for 27/28. Choose Semester 02, Social Studies English and Design/Digital Technology. Run **Build Both Semesters From Blank** for each engine. A pass shows zero gaps, zero clashes, nine meetings per semester, and both swaps. Leave the previews unsaved.
