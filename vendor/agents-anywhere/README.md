# Bundled Agents Anywhere

Stable, Beta and Next consume `@agents-anywhere/dsh-bridge-next` as an external
package. The selected source commit, Desktop build version, artifact filename,
SHA-256 and runtime peer ranges are recorded in [provenance.json](provenance.json).
The root resolution, all three package manifests and `yarn.lock` must select that
same artifact. The package includes its Host and Client bundles and the matching
Python Connector sources; an adjacent AA checkout is not needed at runtime.

## Preparing an update

```sh
# Compare the committed pin with the current official main branch without writes.
corepack yarn aa:check
# Build and validate the latest official main, then update the local pin.
corepack yarn aa:prepare-release
```

Release preparation resolves one official `main` commit, builds it in an
isolated temporary checkout, and runs the AA build, typecheck and artifact
checks. It updates the artifact, provenance, Desktop manifests and lockfile
together. Unchanged inputs reuse the checksum-verified artifact. Review and
commit all resulting changes before packaging. Network, build or install
failures stop preparation rather than silently retaining an older release.

Root development and release commands apply this preparation policy. Direct
workspace commands and headless CI validate the installed committed pin.
`DSH_AA_SOURCE_REF=pinned` is no longer supported. The script accepts an explicit
source reference for investigation, but release gates still require the latest
official `main`. `DSH_AA_SOURCE_REPOSITORY` selects an alternative source
repository when needed.

The selected tarball is the runtime input. Unreferenced historical tarballs can
be removed from the current tree; the corresponding Git revision retains the
artifact and its provenance for reproducing an older release. Do not choose an
artifact by directory order or by a version guessed from its filename.

## Runtime ownership

AA is enabled per Profile through the standard bundle selection and uses its
own login, pairing and account storage. Desktop supplies the actual DSH home
and the physical Connector path required outside `app.asar`. Missing or malformed
bundles fail with diagnostics; Safe Mode excludes optional AA capabilities.
Accounts, credentials and device bindings are not copied between Profile layouts.
The older `@agents-anywhere/dsh-bridge` is a separate user-installed package.

Before a release, validate the affected Desktop packages, AA Host/Client loading,
Connector unpacking and onboarding against the matching AA Server/Web. A build
or deterministic fixture alone does not establish real phone or model acceptance.
