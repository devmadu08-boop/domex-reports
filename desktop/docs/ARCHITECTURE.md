# Architecture and existing-project analysis

## Existing system preserved

| Area | Existing implementation | Desktop decision |
| --- | --- | --- |
| Frontend | React, Vite, Tailwind/custom CSS, path-based tab navigation | Compile the same components into packaged local assets; native chrome is conditional |
| Courier/operation/history | Branch-scoped reportStorage JSON; calculations in App/forms/shared helpers | Preserve data shapes, stable row IDs, calculations and report markup |
| Delivered/reschedule/petty cash/audit/receipt | Existing converters, reconciliation helpers, report templates and CSS | Preserve modules and formats; use existing browser capture/jsPDF; add native receipt printing |
| Auth | Legacy branch accounts, Firebase anonymous transport, Google popup/approval records and roles | Preserve users/approvals; server-verify desktop password sign-in; browser Google handoff; encrypted Firebase local persistence |
| Authoritative reports | Firebase Realtime Database `reportSystems/domexDailyCourier_<branch>`, global users/approvals, versions/weekly backups | Keep paths and records; three-way transaction only for desktop report uploads |
| Meter & Fuel | VPS `backend/data/meter-workspace/meter.sqlite`, revisions, accounts/history | Keep VPS database and version checks; local recovery drafts only |
| WhatsApp | VPS Baileys accounts, durable JSON queue/config, saved groups/sessions | Keep remote account headers, endpoints, queue and scheduler; never bundle session folders |
| Automation | VPS Playwright DOMEX automation, regional dispatch, meter monitor, 20:00 courier scheduler | Keep on VPS; desktop needs no local browser-bot/backend process |
| Integrations | Firebase, DOMEX endpoints, OpenRouter dispatch parsing, WhatsApp | Preserve configured integrations and errors; internet-dependent features remain explicit |

The route inventory covers 71 declarations including the new desktop session routes. Existing routes remain in place. No business database migration, report reformat or meter recalculation is performed.

## Desktop process boundary

`application.cjs` owns window lifecycle, tray/startup, Windows encryption, file dialogs/printing, update verification and a small authenticated-origin IPC interface. `preload.cjs` exposes named methods rather than Node or arbitrary IPC. The renderer is sandboxed, has no Node integration, and loads `domex://app/dashboard/` from `frontend/` inside app.asar. The protocol rejects traversal/other hosts and forwards only `/api/` to the fixed VPS HTTPS origin. There is no production Vite server, iframe, remote frontend document or separately installed Node runtime.

The local encrypted JSON cache adapts the existing Storage contract. SQLite is unnecessary for this cache because the domain records and recovery queue are already JSON; retaining the shared storage interface avoids a parallel authoritative database and extra native dependencies. Root cache schema version 1 is checked; newer schemas fail closed rather than being overwritten.

## Synchronization

A per-branch acknowledged baseline is compared with current local saved data and current remote data. Firebase transactions perform the merge atomically. A held subscription plus a fresh read prevents the transaction SDK's initial uncached null value from being mistaken for a server deletion. Stable IDs merge independent row additions; same fields and delete/edit races require review. Firebase's omission of empty/null values is normalized. Report timestamps merge as metadata, preserving explicit numeric zero business values.

Encrypted queue metadata rebuilds the latest local snapshot; retries do not duplicate row IDs. Acknowledged local values advance the known baseline even when a newer edit or unsaved form defers remote reconciliation. Remote values are applied when the editor accepts them. Drafts are saved separately and are not silently uploaded as finished reports. Restore pauses cloud writes and background automation snapshot uploads until a user decision.

## Desktop sign-in service

`backend/desktop/sessionRoutes.js` adds a rate-limited credential verifier. Branch accounts are read from the existing Firebase users collection. The existing administrator credential is provisioned in `/etc/domex/desktop-auth.json` (or a configured private file/environment), outside Git and the installer. The desktop artifact does not contain the legacy default administrator password.

Google starts a random, short-lived one-use request bound to a SHA-256 PKCE challenge. The existing web host performs Google popup sign-in in the user's normal browser. The VPS verifies the Firebase ID token against Google's published certificates, issuer/audience/expiry/provider, and matches the Google subject before accepting credentials. Only the native verifier can poll the result; tokens never appear in URLs or logs. Requests expire after three minutes. Existing Google approval/role logic then runs unchanged.

## Security boundary and remaining legacy risks

The existing website's branch-account mechanism and Firebase access rules were deliberately not replaced as part of desktop packaging. Legacy web account records include password fields and the old website has a built-in default administrator credential. Existing backend account-selection headers are also a legacy trust boundary. Windows encryption and the desktop sign-in route do **not** turn those existing services into a new end-to-end authorization system. Restrict/secure the existing server and Firebase rules and plan a coordinated authentication migration before treating the overall legacy deployment as security-hardened. Historical public releases/source containing default credentials cannot be made secret retroactively.

No Authenticode certificate was supplied. Release-manifest signatures authenticate updates to the pinned key but do not create a Windows-trusted publisher certificate. Private release signing keys must remain on a protected release computer. Encrypted backups require the same Windows DPAPI identity; use existing portable business exports/cloud backups for cross-machine recovery.
