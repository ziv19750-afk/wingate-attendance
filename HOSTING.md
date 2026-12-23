# Reviewed protected Hosting source

This branch synchronizes source to the already-live protected Wingate attendance site, not a new deployment. Firebase site/project `wingate-attendance`, live release `1798052588071000`, version `89bb0acd5da40250`. The reviewed live index SHA-256 is `1c0327ad96a87295f20713a52f9c89c7df8991d3c047a528cc99834f960cc762`. Only the existing navigation-only release, same-origin Google auth and already-live manifest/icons are synchronized; no changes to Firestore, Functions source/config, coach notifications, medical features or account permissions. No GitHub Actions workflows are added.

## Review locally (no deployment)

Use Node.js and the existing local tests; no real account, data export or secret is needed.

```sh
node check.cjs
node scripts/build-hosting.cjs
node scripts/build-hosting.cjs --verify
```

The builder copies only eight explicitly allowlisted root static files into a fresh ignored `hosting-public/` directory. It refuses an existing output so it cannot silently reuse stale content or overwrite local files. If rebuilding, review and move the previous generated directory aside first. The verify-only Hosting predeploy guard checks exact source hashes and rejects any additional file, symlink, stale artifact, unexpected site/path or mismatched inline CSP. It makes no network calls. The two root/index CSP headers mirror the live config, including the actual inline script hash. If a later approved source change alters inline JS, review and update both CSP hashes before building.

## Production is separate

Opening or reviewing this PR must not deploy anything. Only the owner can separately approve a protected Hosting release after review, synthetic checks and a rollback plan. Never run unscoped `firebase deploy`; the existing Functions configuration is preserved and unrelated. Prefer the existing narrowly scoped Hosting REST version flow when preserving all stored prior file hashes is required. Firebase Hosting generates reserved `/__/firebase/init.js` and `/__/firebase/init.json` responses; these are intentionally not repository source or staged files. Their public response bytes are not the same as the stored hashes in the previously deployed release, so never copy captured dynamic reserved responses into a release. The eight ordinary public assets match the current live source exactly. For strict ten-file REST continuity, reuse the current stored reserved hashes rather than uploading generated responses. The previous live version remains rollback source; verify exact site and current release before any separately authorized publication or rollback.

Do not copy real attendance/medical records, account credentials, export backups, access tokens or service keys into this repository. The existing Firebase browser web configuration is public by design; no new credential is introduced by this synchronization.
