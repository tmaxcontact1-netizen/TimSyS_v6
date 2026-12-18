# TPT integration — 18 December 2026

Source: `tmaxcontact1-netizen/tptv1`, commit `e478f1b383cc3568a009fd6de9a9e71284b40a6b`. Integrated in the isolated `integrate-tpt-20261218` worktree based on TimSyS main `4545ad0`. This document describes source integration, not an installed or published release.

## Ownership and compatibility

TPT is an additional launcher workspace at `/app/tpt`, with its own native window title, pop-out, Back, Return to launcher, File and AI integration controls. Principal’Ed remains available. Its replacement is a later migration.

`apps/tpt` contains frontend templates and a transport bridge. It contains no server, solver runtime, database or background process. The old browser MiniSAT execution has been removed from app source.

`platform/services/school-planning` owns allocations, staffing/student planning, rooms, timetable rules and both engines, rotations, cover, duties, leave, observation workflows, attachments, schedules and notification receipts. The imported domain modules run against TimSyS-owned storage and identity adapters; no Google Apps Script deployment or Google storage account is required. Legacy setup-only and private nested functions are not public API operations.

Both `tpt` and `principaled` can consume the pinned shared contract at `/api/timsys/v1/apps/{appId}/shared/school-planning/1.0.0`. The existing service host advertises this contract. Its dedicated RPC transport permits bounded solver execution and validated uploads beyond the generic service host’s short-operation limits. The catalogue exposes 120 implemented public entrypoints, including native form operations.

JWT identity, app scope and `school-planning:read` are mandatory. Edit/manage permissions are enforced centrally, with record membership and staff self-service checks retained. Trusted account emails come from existing TimSyS user/staff links. Conflicting linked emails fail closed. Old Google-domain checks do not confer native authority.

## Storage and recovery

The existing platform database receives three additive tables: school workspaces, command receipts and audit. Existing app tables and external data paths are unchanged. The school workspace is shared across authorized apps, not chosen by a caller. Settings, sheet-like records, attachments and forms persist centrally. Mutations use optimistic workspace revisions and an atomic save/receipt/audit transaction. Failed commands and stale writes cannot overwrite a newer workspace. Attachment IDs and content survive restart; uploads retain signature/type checks and replay/conflict protection. DOCX parts have bounded decompression and CRC checks without filesystem extraction.

The upstream handoff contains source planning seeds, **not a live school-data export**. Existing Google Drive observations, cover workbook records and saved drafts are not silently imported or replaced. Import/export and profile mapping need the actual supplied school records before replacing Principal’Ed or retiring the old deployment.

TimSyS supervises weekly duty triggers at most every 60 seconds while its platform is running. Saved registration and per-date receipts survive restart; the platform processes a due Thursday schedule after a restart on that day. It does not invent a missed prior-week run or depend on an in-memory counter. This is platform supervision, not an independent Windows service.

Invitations enter a durable TimSyS notification queue. Delivery requires the existing central SMTP configuration plus `FRONTEND_URL` for usable school links. No external messages were sent during verification. A notification claimed before an ambiguous shutdown is retained for review and is not silently resent. The UI describes queued invitations rather than claiming confirmed email delivery.

## Solvers and build

MiniSAT executes the supplied licensed WebAssembly centrally in a TimSyS worker. OR-Tools CP-SAT executes through a bounded child-process JSON transport with version `9.15.6755`, without opening a solver HTTP listener. Both engines have independent test assertions for legal placements, teacher/group/room collisions, nine fixed meetings in each semester and both rotation swaps, plus infeasible cases.

The controlled fixture is **not** the full real-school acceptance case. The upstream staging action requires saved **P08 Caps Review drafts in S1 and S2**, absent from the repository. Real school-scale feasibility, caps and workload acceptance remain pending those records. Both solvers passed controlled fixtures using the portable runtime; 93 native and school-planning regression tests passed with no failures or skips.

Build the frontend with `node platform/scripts/build-tpt.cjs`, then the usual launcher Vite build. The launcher build and Windows artifact entrypoint both include TPT assets. Build the portable Python runtime with `platform/scripts/prepare-school-solver-runtime.cjs`, supplying absolute paths for a Windows Python distribution, a site-packages directory installed from the locked solver requirements, and a new output directory. The isolated verified runtime is about hundreds of MB, not a copy of app data.

Full Windows staging verifies and copies `TIMSYS_SOLVER_RUNTIME_ROOT` (or `apps/launcher/.cache/tpt-python`) under the platform service bundle. Missing or incompatible solver dependencies stop staging. The verified portable runtime is 209.8 MiB. The runtime stays with its owning platform update. Production Python and MiniSAT licences are retained. No production data belongs in that bundle. Distribute the new launcher UI and platform service together in a compatible release; an old platform cannot serve TPT. Full installer packaging and live-profile activation have not been performed.

## Verification

Main integration and installer preparation also harden startup selection: the packaged bootstrap and native update manager apply the full installer baseline before selecting downloaded code. Older downloaded platform, launcher and app bundles remain on disk as history but cannot override a newer full installation. Later compatible updates remain selectable. Regression fixtures verify preserved saved work, unchanged update-state bytes and bootstrap selection. No installed profile is reset or copied.

The compatible cohort retains the three already-installed Dress’Ed updates for saved outfits, planners, mannequin previews, garment viewing and collections. Only those scoped commits are carried forward; the older branch’s Research’Ed code is not merged over main. Main’s Back/history navigation and purple styling are retained when resolving frontend conflicts. The existing collections migration remains present under TimSyS ownership.

Migration continuity checks compare source with installed **code files**, not user databases. All 165 common migration files match the deployed bytes, including their historical mixtures of LF and CRLF. Git attributes freeze those bytes so another checkout cannot change a recorded migration checksum. No SQL statement or installed migration ledger is rewritten.

- Controlled MiniSAT and pinned portable CP-SAT success and infeasibility tests.
- Native persistence, command replay/conflict, rollback, restart, read/edit permissions and central account identity checks.
- Observation creation, attachment bytes, upload replay/conflict and native leave-form submission checks.
- Durable notification and schedule supervision checks; no live mail or validation started.
- Full platform boot on a new synthetic SQLite database, authenticated shared app contracts, unauthenticated denial, all ten TPT main navigation sections, native form and standalone observation UI in a headless browser, with no browser exceptions or failed TPT RPCs.
- Launcher production build, unchanged Dress’Ed and Research’Ed backend production builds, backend ownership and central layout audits, and native lifecycle/AI/window/update regressions.

Installed apps, installed databases, images, credentials and Q35 tasks/runtimes were not activated or modified. The stale Q35 state file is evidence only; actual processes, task state, protected ports and recent incidents are checked independently. No commit, push, publication or installation is part of this integration.
