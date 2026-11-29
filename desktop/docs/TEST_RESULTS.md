# Validation record — 29 November 2026

## Completed checks

- Desktop unit/security/export suite: **14 passed, 0 failed** (`npm run desktop:test`).
- Backend/shared regression suite: **91 passed, 0 failed** (`node --test tests/*.test.js`, workspace temporary directory).
- Source, packaged and NSIS-installed application end-to-end checks passed with synthetic records in isolated Windows profiles: bundled `domex://app` assets; disabled renderer Node; offline courier create/edit and operation calculations; Ctrl+S; minimize/maximize/restore/close; settings; real PDF, PNG, CSV and XLSX output; native print invocation and PDF rendering; encrypted backup/restore review and discard; saved reports and unfinished drafts after restart; rejection of untrusted IPC.
- Real Windows DPAPI storage verified; synthetic report names do not appear as plaintext in the encrypted file.
- Legacy-origin migration passed with an isolated profile: local document only, successful encrypted commit before original local-storage cleanup.
- Live Firebase test passed on one uniquely named disposable branch: independent additions, stable IDs, deferred acknowledgement race, blocked same-field conflicts and explicit conflict resolution. Synthetic server data was removed in `finally`; production business branches were not edited.
- Electron 45.5.0 Windows x64 runtime verified against the official SHA-256 checksum. Electron Builder 26.18.0 generated the NSIS installer with the legacy-app migration guard.
- Production desktop dependency audit: **0 vulnerabilities** at validation time.

- NSIS installation into a custom directory passed. A private **1.0.0 → 1.0.1** upgrade fixture preserved the saved report objects exactly. Silent uninstall removed the application and retained the encrypted fixture profile. The 1.0.1 fixture is excluded from publication; the delivered version is 1.0.0.

- VPS deployment completed from commit `291e6f11994ba0dd563b21ba61916061640326f0`. The live server repeated all **91** regression tests, built the normal web frontend, passed health checks and preserved its pre-existing modified package lockfile. Saved WhatsApp groups matched across all four configuration files. Live desktop administrator verification, authoritative branch-account lookup/invalid-password rejection, and the public update manifest signature/installer hash/size passed.
- All **8** existing meter rider records exactly matched the consistent pre-deployment SQLite backup; both databases were compared read-only.
- A clean Chrome session verified the live website login fields and Google desktop handoff page without JavaScript errors; no real login or report submission was performed in that browser.
- Rollback backup: `/var/backups/domex-report-bot/standalone-20261129T003513Z`; deployed web release: `/var/www/domex-ui-releases/standalone-20261129T003513Z`.

## Practical limits

Native file/print dialogs are intercepted by the automated tests to write to isolated output paths. Print rendering and invocation are verified; a physical printer and paper output were not exercised. Real Google account sign-in/approval requires an interactive user; the one-use PKCE protocol is covered by server fixtures. No production report was submitted or WhatsApp message sent by these tests.

No Authenticode certificate is available. The public installer is unsigned. The separate Ed25519 release-manifest signature and SHA-512 check protect the in-app update path but do not supply a Windows-trusted publisher identity. Legacy web/Firebase authorization boundaries remain as described in ARCHITECTURE.md. DPAPI backups require the same Windows identity.

Local test artifacts are under ignored `tmp/standalone-e2e/` and `tmp/standalone-validation/`; private profiles and keys are excluded from Git and release source archives.
