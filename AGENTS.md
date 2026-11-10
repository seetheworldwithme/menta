# Menta repository rules

This repository owns the desktop product around an unmodified DeepSeek Harness checkout.

## Prerequisites and setup

- Use Node.js `^22.19.0` or `>=24.0.0` and the root Yarn `4.18.0` release through Corepack.
- Initialize the pinned upstream checkout with `git submodule update --init --recursive`.
- Install root dependencies with `corepack yarn install --immutable`.

## Build, run, and verify

- Start the desktop development workflow with `corepack yarn dev`.
- Build the desktop package with `corepack yarn build`.
- Root build, dev/start, and packaging commands refresh `dshmarket` from npm `latest` for Menta Beta via `corepack yarn market:prepare`. Commit its exact dependency versions, Desktop compatibility patch, and lockfile together. `corepack yarn market:check` verifies freshness without writes; offline lookups or incompatible patches fail rather than silently retaining an old market. Installed apps do not hot-update executable plugins on launch.
- Before each release, run `corepack yarn aa:prepare-release` to build the latest official Agents Anywhere `main` for Menta Beta. Commit the resulting artifact, provenance, manifests, and lockfile before packaging. Signed macOS releases and root Windows distribution commands verify freshness and installed versions; `DSH_AA_SOURCE_REF=pinned` is no longer supported.
- Run unit tests with `corepack yarn test`.
- Run type checking with `corepack yarn typecheck`.
- Run the complete headless gate with `corepack yarn check`.
- `dsh-plugin-desktop-beta/` is the only desktop product. Root dev/start, build and packaging commands target Beta; `:beta` aliases remain available. Stable and Next have no independent application or build entry points.
- Develop and validate desktop features in Beta. `dsh-plugin-desktop/` is a private source workspace for native components and packaging helpers imported by Beta; do not restore its retired UI, bootstrap or package exports.
- Run `corepack yarn check:desktop` to verify the single-product boundary and `corepack yarn test:stable-shared` when changing shared modules. There is no Beta/Next mirroring requirement. Keep the full Beta checks enabled in CI.
- `upstream.json` records Beta's runtime and the legacy runtime provenance needed by shared modules. Keep runtime upgrades separate from behavior changes.
- Run upstream operations through the root scripts, such as `corepack yarn upstream:build`.

- `deepseek-harness/` is a pinned upstream Git submodule. Never edit files inside it from a desktop feature branch.
- `dsh-plugin-desktop-beta/` owns the Cordis Host and Client faces, Electron bootstrap, packaging, and release tests.
- `menta-web/` owns the server B/S gateway, isolated container lifecycle and DSH Web team Host bundle. Use `web:check`, `web:image` and `web:verify`; keep its user environments, network relays and quota-backed data separate from the desktop and team-admin service. Never give a task container Docker control or the trusted storage initializer privileges.
- `menta-plugin-exploration/` owns the native TypeScript exploration plugin. It uses DSH Agent, tool, approval and storage contracts, targets the recorded Beta runtime family, and must not embed ARTEX's Go runtime or add traffic recording. Its Client follows the existing ZCode/DSH theme and slots; do not apply an unrelated admin dashboard design system.
- `dsh-community-fabric/` owns the community interoperability RFC. Until schemas and a reviewed reference adapter exist, it remains a private documentation scaffold and must not declare loadable DSH or package entry points.
- `dsh-community-market/` owns the community-market shell. Until its runtime is implemented, it remains a private documentation scaffold and must not declare loadable DSH or package entry points.
- The outer repository and all owned packages use the root Yarn release with `nodeLinker: node-modules`.
- The upstream submodule keeps its own pnpm workspace. Run upstream commands through the root `upstream:*` scripts, whose Yarn portable-shell commands enter the submodule before invoking Corepack.
- Compatibility mode must run the upstream default client without overrides. Advanced presentation belongs to desktop-owned client plugins and may replace documented slots or services through profile composition.
- Keep graphical application launch explicit. Builds, typechecks, unit tests, and Loader smokes must remain headless-safe.
- Commit before major changes of direction and keep the submodule pin update separate from desktop behavior changes.
- Preserve the package-manager split described in the [owning Agent Note](.agents/notes/implemented/process/2026-08-15-pinned-upstream-and-isolated-yarn-workspace.md). Its historical channel layout is superseded by the single-Beta rules above.
