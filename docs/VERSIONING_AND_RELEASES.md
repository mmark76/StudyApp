# StudyApp versioning and releases

Adopts the reviewed principles of Markellos Ecosystem AI Agents Lab. StudyApp keeps its source repository private. It builds reviewed application artifacts there and exposes only the verified Windows setup, portable Windows ZIP and their SHA-256 files through the public release-only repository.

## Version identity

- The root `VERSION` file is the explicit release version (`MAJOR.MINOR.PATCH`).
- `package.json` and `package-lock.json` must agree with `VERSION`. CI verifies this.
- The existing visible footer build identity `vX.Y.Z_YYYYMMDD_HHMM_SHA` remains unchanged, distinguishing individual builds from formal releases.
- Initial baseline: `1.0.0`, matching the existing StudyApp v1 release. Earlier archived checkpoints are retained. Do not retroactively claim a new GitHub Release exists.
- Increment MAJOR for incompatible changes, MINOR for compatible features, PATCH for fixes. Branch/PR work does not imply an immediate bump or public release.

## Two distinct publication paths

**Continuous deployment:** successful exact-main CI or successful public release mirroring refreshes the bilingual download page from the public release-only feed. The static landing is hosted from the `gh-pages` branch of `mmark76/StudyApp-Releases`, with the custom domain `studyapp.markellosecosystem.com`. The source repository remains private and does not run its own GitHub Pages deployment. The workflow renders and validates exactly six static files (English, Greek, fallback, retired Web worker, CNAME, and .nojekyll), then uses the scoped public token to write only the public `gh-pages` branch without force. Public main stays README-only and release tags/assets remain untouched. No private release URL is used for unauthenticated downloads.

**Formal releases:** owner-approved manual workflow against a reviewed `main` commit. It requires a matching version, matching tag absent, the reviewed commit still at `main`, completed successful main CI, then builds a source-matched distributable ZIP, checks SHA-256, creates an immutable `vX.Y.Z` tag and GitHub Release asset with checksum. Release archives never include users' browser IndexedDB data. The workflow cannot initiate a new release from an unreviewed feature branch.

Release publication is separate from static download landing deployment; successful release mirroring can refresh only the download page, never publish an application build. Existing releases and assets must not be overwritten.

## Human approval and gates

1. Agree a release scope and intended version. Keep a change log for the scope.
2. Develop on a separate branch, run focused tests, open and review a PR.
3. Run `npm run check:version`, `npm run typecheck`, `npm test`, `npm run test:e2e`, `npm run build`.
4. After authorized merge and successful exact-SHA main CI, verify deployment/build and approve the formal versioned release.
5. Update the three version files together in a reviewed PR **when actually preparing a release**. Do not bump a version only to distinguish a code build.
6. Manually dispatch the release workflow for the reviewed main commit. Verify tag, ZIP, checksum and clean repository state. Record release completion.

Use separate future approval for production deployment or publication changes. Avoid rewriting published tags/history.

## Private source and public Windows downloads

- Keep `mmark76/StudyApp` private. `mmark76/StudyApp-Releases` stays public and its main branch contains only a distribution README, not a source checkout.
- In the owner's GitHub account, create a fine-grained personal access token limited to the public distribution repository **only**, with repository Contents read/write (Metadata read is automatic). Add it as the Actions repository secret `STUDYAPP_PUBLIC_RELEASE_TOKEN` in the **private** source repository. Never place the credential in the public repo, the app, the installation package, or logs. Review/revoke/rotate it when necessary.
- The owner dispatches the reviewed private release workflow as usual. The separate `Publish public StudyApp downloads` workflow runs after a successful Windows release, verifies the exact tag and private push CI, installer build job, the four exact Windows assets and their recorded SHA-256 digests, and independently checks the ZIP for runtime-only contents. The private development repository, its auto-generated source archives, PWA ZIP, release notes, commits/history, credentials and tests are never mirrored.
- The mirror creates a public draft on the README-only public main commit, transfers and verifies only the installer EXE, portable Windows ZIP and their checksums, and promotes it to the latest stable release. Existing tags/releases/drafts are never overwritten; failed drafts require operator review/cleanup before retry. Manual dispatch accepts an exact previously reviewed private tag, never an arbitrary URL or a branch. Old releases that lack a verified installer or include development files cannot be mirrored.
- The current desktop updater and landing use only the public feed, exact asset names and URLs. The companion independently checks the exact checksum before extracting an update. A one-time manual installation is necessary for users whose older app points to the now-private release feed; preserve personal files and old installation data.
- The public project's generated source archive contains only its README. Distribution packages necessarily include runtime files, including minified browser JavaScript and Python companion modules, which can be inspected. This does not expose private source history or promise absolute code secrecy.
