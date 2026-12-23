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

**Formal releases:** the owner's approval of a reviewed version-bump PR authorizes its automatic release when that exact merge commit passes main push CI. The automatic workflow accepts only successful same-repository CI main push metadata, an exact current main SHA, a strict version increase over the merge commit's first parent, a corresponding merged same-repository PR targeting main, and absent tag and release/draft. Ordinary commits, stale CI, duplicate versions and direct unreviewed pushes do not publish. The existing manual Run workflow remains available for an already reviewed exact main commit if the automatic path was skipped or interrupted. Both paths retain the successful exact-main CI, source-matched ZIP, Windows setup, SHA-256, immutable vX.Y.Z tag and reviewed artifact checks. Release archives never include users' browser IndexedDB data; no feature-branch or fork CI can automatically initiate publication.

Release publication is separate from static download landing deployment; successful release mirroring can refresh only the download page, never publish an application build. Existing releases and assets must not be overwritten.

## Human approval and gates

1. Agree a release scope and intended version. Keep a change log for the scope.
2. Develop on a separate branch, run focused tests, open and review a PR.
3. Run `npm run check:version`, `npm run typecheck`, `npm test`, `npm run test:e2e`, `npm run build`.
4. Update the three version files together in a reviewed PR **when actually preparing a release**. Do not bump a version only to distinguish a code build. Approval to merge this versioned PR includes approval to publish that exact version after the checks pass; ordinary code PRs do not imply release approval.
5. After authorized merge and successful exact-SHA main push CI, the release gate starts the verified workflow automatically if eligible. Avoid advancing main while the release builds: a changed main fails closed in the packaging/publish gates. If necessary, manually run the existing reviewed release workflow from main after reviewing the exact commit and successful CI. Never overwrite an existing tag or draft.
6. Verify the private tag, artifacts, public stable download assets, checksums and Pages refresh. Record release completion.

Use separate future approval for changes to this publication policy. A merged versioned PR is the release approval only for that version. Avoid rewriting published tags/history.

## Private source and public Windows downloads

- Keep `mmark76/StudyApp` private. `mmark76/StudyApp-Releases` stays public and its main branch contains only a distribution README, not a source checkout.
- In the owner's GitHub account, create a fine-grained personal access token limited to the public distribution repository **only**, with repository Contents read/write (Metadata read is automatic). Add it as the Actions repository secret `STUDYAPP_PUBLIC_RELEASE_TOKEN` in the **private** source repository. Never place the credential in the public repo, the app, the installation package, or logs. Review/revoke/rotate it when necessary.
- The reviewed private release workflow can run automatically after exact main CI or manually as fallback. The separate `Publish public StudyApp downloads` workflow accepts only a successful release run with actual successful package, Windows installer and publish jobs; a successful automatic no-op skips promotion without accessing the public token. It verifies the exact tag and private push CI, installer build job, the four exact Windows assets and their recorded SHA-256 digests, and independently checks the ZIP for runtime-only contents. The private development repository, its auto-generated source archives, PWA ZIP, release notes, commits/history, credentials and tests are never mirrored.
- The mirror creates a public draft on the README-only public main commit, transfers and verifies only the installer EXE, portable Windows ZIP and their checksums, and promotes it to the latest stable release. Existing tags/releases/drafts are never overwritten; failed drafts require operator review/cleanup before retry. Manual dispatch accepts an exact previously reviewed private tag from a real automatic or manual release, never an arbitrary URL or a branch. If a newer successful no-op exists, the retry identifies the real publishing run. Old releases that lack a verified installer or include development files cannot be mirrored.
- The current desktop updater and landing use only the public feed, exact asset names and URLs. The companion independently checks the exact checksum before extracting an update. A one-time manual installation is necessary for users whose older app points to the now-private release feed; preserve personal files and old installation data.
- The public project's generated source archive contains only its README. Distribution packages necessarily include runtime files, including minified browser JavaScript and Python companion modules, which can be inspected. This does not expose private source history or promise absolute code secrecy.

The workflow_run chain is CI → reviewed private release → public Windows downloads → static Pages. Pages refreshes after a successful actual public promotion (successful no-op mirror runs skip its rendering and token step). The Pages workflow can also refresh from ordinary successful main CI, using only an already published public release. The automatic release gate introducing this policy does not itself bump a version or backfill an existing version; the manual fallback handles an existing unreleased reviewed main if needed.
