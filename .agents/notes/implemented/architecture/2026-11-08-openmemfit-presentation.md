# Agent Note: OpenMemfit presentation and bundled capabilities

Status: implemented, first preview

English | [中文](2026-11-08-openmemfit-presentation.zh.md)

## Product boundary

Beta is the first OpenMemfit preview. Its display name is **OpenMemfit Beta**,
with application ID `com.megavector.openmemfit.desktop.beta`; Next mirrors the
shared implementation as OpenMemfit Next. Each uses an independent default
home, leaving existing DSH Profiles and other OpenMemfit applications alone.
Stable compatibility mode continues to use the official client unchanged.
The native-QA fix is delivered as Beta 2.0.22-beta.2 so it is distinguishable from
the first preview.
The pinned `deepseek-harness` submodule is unchanged.

## Shipped presentation

- Neutral light/dark surfaces, OpenMemfit brand slots and native icons. The
  homepage uses a compact OpenMemfit mark and a provider-neutral task prompt.
  Its explicit slot priority shadows the bundled extension's own hero mark.
- New-task navigation, pinned automation and plugin marketplace, project/chat
  navigation and footer settings from the pinned Codex UI extension.
- Full-window settings grouped as Basic settings, Agent capabilities, and Data
  and statistics. Appearance exposes theme and separate interface, conversation,
  code and terminal font sizes. Existing Harness Token information remains.
- Installation-owned Codex UI, Skills Manager 1.2.35 and Archive Manager 1.2.8
  bundles are selected once in a fresh Profile. A versioned migration adds those
  selections to first-preview Profiles after a configuration backup. The official
  manager owns subsequent enable/disable choices, including live reload and
  restart persistence. Enabled bundles resolve from the installation; startup
  does not download executable plugins or copy them from the developer's home.

`dsh-plugin-desktop/src/openmemfit-profile.ts` owns shared Host composition.
Each Desktop variant owns its client module so different Cordis release families
resolve their own types. Beta and Next are checked by the variant verifier.
Presentation uses public slots and theme services over the published official
frontend, rather than replacing its built assets.

## Artifact ownership

`vendor/openmemfit/codex-ui.provenance.json` records the source commit, original
source archive, product patch, packaged version, archive checksum and hashes of
every published file. `yarn openmemfit:ui:check` checks those bytes and all three
Desktop dependency pins. The source archive is an independent snapshot of
`MichengAI/dsh-codex-ui` commit `54c9b676a45718b63f0aa6d1b62bd230bd07b2bb`;
the original Apache-2.0 license and notices remain in the shipped package.

To revise it, extract the source archive outside the repository, apply
`patches/openmemfit-codex-ui.patch`, install that source's locked pnpm dependencies
and run its `build` script. Package only its declared `files` plus package.json,
set a new OpenMemfit artifact version, and regenerate the artifact and provenance
together with all Desktop dependency pins and `yarn.lock`. Do not replace the
artifact with mutable files from a user's Profile. Builds consume the committed
artifact; source-rebuild byte equivalence is not a release gate yet.

The preview updater is explicitly disabled. It neither polls nor installs DSH
vendor releases. A future OpenMemfit release service must be configured before
automatic updates are enabled.

## Verification and remaining work

The first preview passed the complete root headless gate, Stable/Beta typechecks, Beta Host/frontend
smokes, both primary-runtime architecture smokes, icon-resource checks and the
Beta/Next mirror check. Browser and packaged-application verification are separate
from those checks; the delivery record must distinguish them.

Native macOS QA of the packaged 2.0.22-beta.2 application passed in a temporary
home. It opened automation, Desktop settings, Skills inventory and Archive
Manager; verified the version and disabled vendor updater; and retained dark
theme, 16px interface text and 13px code text through full quit/relaunch and the
preview upgrade. The three shipped plugin switches were on. Disabling Archive
Manager immediately removed its settings entry, remained off after relaunch,
and enabling it restored the entry. Existing user accounts and chats were not
modified. This checked native UI and plugin lifecycle, not authenticated model
execution or the parity work listed below.

This is not a declaration of complete ZCode feature parity. Git branch/worktree
controls, remote SSH/WSL/Docker environments, cross-device data synchronization,
usage dashboards and additional memory/IM integrations still require dedicated
design and functional validation. Existing DSH capabilities remain available;
unimplemented capabilities must not receive placeholder settings that imply they
work. The next batches should implement those workflows, add only reviewed and
version-pinned plugins, then exercise a clean installed application before a
signed OpenMemfit release.
