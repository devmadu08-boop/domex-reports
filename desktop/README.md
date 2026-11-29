# DOMEX Daily Report System — Windows desktop

This is the standalone **1.0.0** Windows product. It replaces the remote-URL wrapper architecture with locally bundled React/Vite production assets, Electron and an Electron Builder x64 NSIS installer. The existing website remains supported by the shared frontend.

## Build and run

Prerequisites on the **build computer only**: Node.js 22.12+ and npm. Windows 10/11 x64 is the target. End-user computers need none of Node.js, npm, Python, .NET, WebView2, VS Code or Codex.

    npm ci
    npm ci --prefix desktop/electron
    npm run desktop:dev
    npm run desktop:build

`desktop:dev` builds the local production renderer and opens Electron; it does not start a Vite development server. `desktop:build` bundles the renderer, then runs Electron Builder/NSIS. A verified unpacked runtime may be cached at `desktop/runtime/electron`; otherwise Builder downloads the configured version.

Output: `desktop/release/standalone/DOMEX-Daily-Report-Setup.exe`.

## Install and use

Close the older **DOMEX Workspace** before installing. The wizard supports a custom writable installation folder and creates Desktop/Start Menu shortcuts and an uninstaller. The product is **DOMEX Daily Report System**; its initial version is 1.0.0. The configured publisher is DOMEX Report System. Data lives outside the installation folder and uninstall does not remove it.

Sign in using existing branch credentials. First verification requires the VPS. A previously verified branch can sign in offline for seven days. Google sign-in opens the regular system browser, uses the existing Google/Firebase integration and account approvals, then returns through a one-use PKCE-protected handoff. It does not ask Google to authenticate inside an embedded browser.

The app has a branded splash, custom title bar, native minimize/maximize/restore/close, tray menu, optional close-to-tray/startup, native printing/save/open dialogs, export notifications and persistent window bounds. Desktop settings are available with Ctrl+comma. Ctrl+1/2/3/4 opens Dashboard/Courier/Operations/Reports; Ctrl+S saves the active courier/operation form; Ctrl+P opens native printing.

## Data, offline work and recovery

- Reports/settings/history/names keep their existing Firebase paths. Meter & Fuel keeps its existing VPS SQLite database. WhatsApp, queue processing and scheduled reports stay on the VPS. No second authoritative report database is introduced.
- Supported offline work: cached branch sign-in, courier/operation creation/editing, cached history, PDF/PNG/CSV/XLSX generation and printing. Unsaved courier/operation forms are recovered per branch/date. Meter drafts are retained; server saves, WhatsApp, new sign-ins, cloud backups and external queries require connectivity.
- Local and session storage are backed by a Windows DPAPI-encrypted cache. Firebase refresh tokens and meter sessions therefore use encrypted storage. The cache is bound to the Windows account/machine. Existing JSON export/cloud backups remain the portable recovery options.
- Daily encrypted safety copies are saved before mutations. Desktop settings provides native backup/restore dialogs. Restore preserves a pre-restore copy and pauses automatic cloud/automation snapshot uploads until the user explicitly resumes/reviews or discards the restored cache.
- A three-way Firebase transaction merges different changes and stable row IDs. Same-field/delete-versus-edit conflicts remain queued for explicit review. Pending changes survive restart; a newer local edit is not confused with an acknowledgement of the previous write. Server snapshots are not sent to automated WhatsApp reporting while desktop reconciliation is pending.
- Legacy HTTPS-origin local storage is migrated through a **bundled empty document** under the old origin, without downloading/executing the website. Plaintext local storage is cleared only after the encrypted commit succeeds. Other legacy profile files are preserved. Close the legacy app before migration so the Chromium profile is not in use.

## Security and updates

Renderer Node integration is disabled; context isolation, sandboxing, a CSP and main-frame/origin/input checks protect the small IPC surface. `domex://app/` resolves only packaged files; `/api/` is proxied to the fixed HTTPS VPS endpoint. External navigation cannot load arbitrary content into the privileged main window.

The desktop build omits the legacy built-in administrator password and verifies branch credentials at the new server endpoint. Offline verification uses PBKDF2 and an encrypted seven-day lease. Existing web authentication/database rules are retained for compatibility; this work is not a migration of the legacy website's authorization model. See `docs/ARCHITECTURE.md` for the remaining trust boundary.

**No Authenticode certificate was supplied. The installer is unsigned**, so Windows may show an unknown publisher. The publisher metadata is not a verified certificate identity. Supply an authorized certificate through Electron Builder's signing environment/configuration when available; do not place certificate passwords in the repository.

Automatic update checks run at startup and every six hours and can be disabled. Release metadata must have an Ed25519 signature matching `electron/release-public-key.pem`. The fixed HTTPS origin/path, version, installer size and SHA-512 are checked; the installer is checked again immediately before execution. Downloads/install are explicit user actions, with a safety backup before install. Invalid/unsigned/downgrade metadata fails closed.

## Release

    npm run desktop:build
    node desktop/scripts/signRelease.mjs

Keep `desktop/private/release-signing-private.pem` private and back it up securely; it is ignored by Git and excluded from installers. `DOMEX_RELEASE_KEY` can point to a protected signing key on a release machine. The signer checks the public/private key match. Upload the installer under `/downloads/desktop/releases/<version>/DOMEX-Daily-Report-Setup.exe` and upload the signed `stable.json` to `/downloads/desktop/releases/stable.json` only after artifact verification. Never upload the private key.

Increment `desktop/electron/package.json` for later releases. Preserve the app ID, pinned key and user-data path. Certificate signing and manifest signing are separate operations. Never publish test upgrade fixtures.

## Tests

    npm run desktop:test
    node --test tests/*.test.js
    node tests/desktopApplication.e2e.mjs
    node tests/desktopMigration.e2e.mjs

`desktopApplication.e2e.mjs` uses synthetic offline data and an isolated Windows profile. Set `DOMEX_DESKTOP_TEST_EXECUTABLE` to test a packaged/installed executable. It verifies report creation/editing, calculations, window controls, PDF/PNG/CSV/XLSX files, native print calls/PDF rendering, encrypted backup/restore review, restart/draft recovery and off-origin IPC denial.

`desktopCloud.live.mjs` is an **explicit live connectivity test**, not part of the normal unit suite. It creates one uniquely named disposable test branch, exercises the actual Firebase transaction path and removes only that test branch. It never targets business branches. Use only against an authorized deployment.

See `docs/TEST_RESULTS.md` for recorded results and practical limits.
