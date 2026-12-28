# Menta repository rules

This repository owns the desktop product around an unmodified DeepSeek Harness checkout.

## Prerequisites and setup

- Use Node.js `^22.19.0` or `>=24.0.0` and the root Yarn `4.18.0` release through Corepack.
- Initialize the pinned upstream checkout with `git submodule update --init --recursive`.
- Install root dependencies with `corepack yarn install --immutable`.

## Build, run, and verify

- Start the desktop development workflow with `corepack yarn dev`.
- Build the desktop package with `corepack yarn build`.
- Root build, dev/start, and packaging commands refresh `dshmarket` from npm `latest` for LocalBuddy via `corepack yarn market:prepare`. Commit its exact dependency versions, Desktop compatibility patch, and lockfile together. `corepack yarn market:check` verifies freshness without writes; offline lookups or incompatible patches fail rather than silently retaining an old market. Installed apps do not hot-update executable plugins on launch.
- Before each release, run `corepack yarn aa:prepare-release` to build the latest official Agents Anywhere `main` for LocalBuddy. Commit the resulting artifact, provenance, manifests, and lockfile before packaging. Signed macOS releases and root Windows distribution commands verify freshness and installed versions; `DSH_AA_SOURCE_REF=pinned` is no longer supported.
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
- `menta-plugin-exploration/` owns the native TypeScript exploration plugin. The desktop Beta package no longer depends on it or enables it by default; older desktop Profiles have it removed once during migration. `menta-web/` still references it for the server-hosted profile. It uses DSH Agent, tool, approval and storage contracts, targets the recorded Beta runtime family, and must not embed ARTEX's Go runtime or add traffic recording. Its Client follows the existing ZCode/DSH theme and slots; do not apply an unrelated admin dashboard design system.
- `dsh-community-fabric/` owns the community interoperability RFC. Until schemas and a reviewed reference adapter exist, it remains a private documentation scaffold and must not declare loadable DSH or package entry points.
- `dsh-community-market/` owns the community-market shell. Until its runtime is implemented, it remains a private documentation scaffold and must not declare loadable DSH or package entry points.
- The outer repository and all owned packages use the root Yarn release with `nodeLinker: node-modules`.
- The upstream submodule keeps its own pnpm workspace. Run upstream commands through the root `upstream:*` scripts, whose Yarn portable-shell commands enter the submodule before invoking Corepack.
- Compatibility mode must run the upstream default client without overrides. Advanced presentation belongs to desktop-owned client plugins and may replace documented slots or services through profile composition.
- Keep graphical application launch explicit. Builds, typechecks, unit tests, and Loader smokes must remain headless-safe.
- Commit before major changes of direction and keep the submodule pin update separate from desktop behavior changes.
- Preserve the package-manager split described in the [owning Agent Note](.agents/notes/implemented/process/2026-08-15-pinned-upstream-and-isolated-yarn-workspace.md). Its historical channel layout is superseded by the single-Beta rules above.

## 随包资源：预装技能与内置语音模型（2026-12-28）

- `dsh-plugin-desktop-beta/assets/seed-skills/` 的 68 个技能随包分发，Host 启动时播种到 `<home>/skills`：只补缺失，`<home>/bundled-skills-seeded.json` 记录已处理名单，不覆盖用户修改、不复活用户删除的技能。
- 语音模型（SenseVoice int8 + tokens + Silero VAD，共约 240MB）随包放入 `<resources>/runtime/<arch>/sensevoice-models/`，Host 启动时通过 runtime patch 指给 `speech-to-text-sensevoice` 的 `modelDirectory`/`vadModelPath`，跳过首用下载。注意 vendor include 的 patch `config` 是整体替换，运行时 patch 必须连同 bundle 设置的 `dataRoot` 一起带上。
- 权威来源：锁文件 `dsh-plugin-desktop-beta/scripts/sensevoice-models.json` 指向自有仓库 release `sensevoice-models-2024-07-17`（私有，下载需 `GITHUB_TOKEN`，Windows 工作流已注入）；`assets/sensevoice-models/` 是 gitignore 的本地副本，齐全时打包脚本优先取用，Linux 构建机靠 rsync 的 `assets/` 带过去。升级模型时重新上传 release 资产并更新锁文件的 URL/SHA256/字节数。
- 运行时树校验要求每个 CPU 目录带齐 seed-skills 与 sensevoice-models，旧缓存会强制重新 prepare。语音在 Windows x64、Linux arm64（glibc ≥ 2.30）与 Linux x64 可用：上游 `sherpa-onnx-linux-x64@1.13.8` 桥接壳要求 GLIBC 2.32，Linux x64 打包时由 `prepare-bundled-tools.ts` 的 `patchSherpaLinuxNode` 换成 `scripts/node-bin/sherpa-onnx-linux-x64/` 里按同版本源码重编的壳（符号上限 2.14，见其 README），不替换则 Kylin V10 x86 无语音。

## Windows packaging: extract-zip workaround (2026-12-03)

- Reproduced on Windows with Node 24.16.0: runtime preparation stops while `extract-zip@2.0.1` extracts the bundled Node archive's `LICENSE`, then reports `Detected unsettled top-level await` and exits with code 13. The cached archives passed their pinned SHA-256 checks; reinstalling dependencies or downloading them again did not resolve this extraction failure.
- Use the opt-in, build-only loader `scripts/windows-runtime-zip-compat.mjs` to prepare the runtime with the installed `fflate`. It intercepts only desktop-owned `primary-runtime.ts` ZIP imports, preserves wheel-layout and path checks, and leaves the existing download-hash checks in place. Do not edit the upstream submodule or manually fabricate runtime manifests.
- Run from the repository root in PowerShell. Clash was listening on `127.0.0.1:7890` on this machine; confirm the listening port before using it elsewhere. Proxy variables below affect this terminal and its children only.

```powershell
$env:HTTP_PROXY = 'http://127.0.0.1:7890'
$env:HTTPS_PROXY = $env:HTTP_PROXY
$env:ALL_PROXY = $env:HTTP_PROXY
$env:YARN_HTTP_PROXY = $env:HTTP_PROXY
$env:YARN_HTTPS_PROXY = $env:HTTP_PROXY
$env:ELECTRON_GET_USE_PROXY = '1'
$env:NODE_USE_ENV_PROXY = '1'
corepack yarn install --immutable
if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed' }
$zipLoader = node -p 'require("node:url").pathToFileURL(require("node:path").resolve("scripts/windows-runtime-zip-compat.mjs")).href'
$previousNodeOptions = $env:NODE_OPTIONS
try {
  $env:NODE_OPTIONS = "$previousNodeOptions --import=$zipLoader".Trim()
  corepack yarn workspace dsh-plugin-desktop-beta prepare:runtime
  if ($LASTEXITCODE -ne 0) { throw 'Runtime preparation or smoke test failed' }
} finally {
  $env:NODE_OPTIONS = $previousNodeOptions
}
corepack yarn dist:win
if ($LASTEXITCODE -ne 0) { throw 'Windows packaging failed; inspect the complete log' }
```

- `dist:win` must still run market/AA freshness checks, the Windows build/frontend gate, payload/archive checks, packaged native-module and Host smokes, and the installer verifier. The verified `.desktop-build/runtime` cache is reused; do not set skip-check or reuse-unpacked flags after changing code or icons.
- Verify the workaround with `node --test scripts/windows-runtime-zip-compat.test.mjs` and a native `prepare:runtime` run. The loader is scoped to native Node imports; Vitest's transformed module loader still exercises the original `extract-zip` and its existing large-wheel regression can time out on this host. This workaround does not claim to fix that dependency globally.
- Expected output: `dsh-plugin-desktop-beta/dist/LocalBuddy-<version>-x64-Setup.exe`. The previous `Menta-Beta-...` artifact name disagreed with `verify-win-installer.ts`, causing a final `ENOENT` after successful packaging; Windows artifact names now use `LocalBuddy` in the build configuration. Keep `latest.yml` names and SHA-512 consistent with the final installer.
- Windows ICO DIB frames use **bottom-up BGRA** rows with positive doubled height. The previously committed ICO had vertically reversed small frames although the source PNG was upright. Generate via `corepack yarn icons:export`, run `corepack yarn icons:check`, and commit the ICO and resource record together. Check the 16/32px frames with a native Windows decoder; a 256px PNG preview alone cannot detect this error. Taskbar/window and installer icons use `build/app-icon.ico`; tray images are separate upright PNGs in `assets/tray-icon-*.png`.

## Kylin V10 arm64 Linux packaging (2026-12-09)

- Final delivered artifacts live in `final-artifacts/` at the repository root (gitignored): `final-artifacts/kylin-arm64/` for Kylin, `final-artifacts/windows-x64-installer/` for Windows. Copy the build outputs there and compare SHA-256 with the build machine before hand-off.
- Linux packages must be built on a native Linux host (`package-linux.ts` rejects macOS). Use the local VMware Fusion VM "Ubuntu 64-bit Arm Server 22.04.5": start it headlessly with `vmrun -T fusion start <vmx> nogui`, then SSH as `xuziyue@192.168.195.135` with `~/.ssh/menta_arm_build`. The VM keeps the repo at `~/code/TypeScriptProject/menta` and provides Node through nvm.
- Sync the Mac working tree before building: `rsync -a -R` of `dsh-plugin-desktop-beta/src`, `dsh-plugin-desktop-beta/scripts`, `dsh-plugin-desktop-beta/assets`, `dsh-plugin-desktop-beta/package.json` and `cordis.patch.yml`, excluding `node_modules dist .desktop-build lib out`. Re-run `corepack yarn install --immutable` on the VM after dependency changes — Linux native bindings do not survive a macOS `node_modules` copy — and `fs-ext` needs `make`/`g++`.
- Build on the VM with:

```bash
source ~/.nvm/nvm.sh
cd ~/code/TypeScriptProject/menta
export ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
export NO_PROXY=localhost,127.0.0.1,::1
corepack yarn workspace dsh-plugin-desktop-beta dist:linux
```

- Never forward `HTTP_PROXY`/`HTTPS_PROXY` into packaging: the packaged Host smoke talks to a loopback port and a proxy breaks it with a misleading `fetch failed`. Use the npmmirror Electron mirror instead.
- Default targets are AppImage and deb for the host CPU (arm64 on this VM); narrow with `DSH_LINUX_PACKAGE_TARGETS`. A `kill -9` of the build leaves `/tmp/eb-dl-*.lock.lock`, which fails the next run until removed.
- glibc compatibility is the binding constraint: Kylin V10 desktop runs glibc 2.31 and the server edition 2.28. The bundled `secret-tool` is pinned to the bionic suite by `prepare-bundled-tools.ts` because jammy libraries require GLIBC_2.33/2.34 and made the AppImage fail at startup with `GLIBC_2.34 not found`. The packaging-time ceiling check (`DSH_BUNDLED_TOOLS_GLIBC_MAX`, default `2.31`) fails the build locally when any bundled ELF exceeds the target. Bionic keeps libgcrypt/libgpg-error under `/lib`, which the bundler scans alongside `/usr/lib`.
- Verify before delivery: unpack the artifact and scan every ELF's `GLIBC_…`/`GLIBCXX_…` symbol versions (`strings` + `sort -V`); expect a maximum of 2.30 overall with the secret-tool bundle at 2.17. Nothing above 2.31 may ship to Kylin.
- Remote-operation gotchas: `pgrep -f <pattern>` over SSH matches the monitoring command itself — use a bracket pattern such as `dist:[l]inux`; `pkill -f` from a remote one-liner can kill its own session — use exact PIDs; prefer `mirrors.aliyun.com/ubuntu-ports` over the very slow `ports.ubuntu.com`, and check the dpkg lock before apt operations.

## x86_64 Linux packaging via the Mac OrbStack container (2026-12-09)

- Linux packages must be built on a native Linux host, and this Mac has no x86 VM. Use an OrbStack amd64 container (Rosetta, enabled by default): a full build including packaging smokes takes ~40 minutes, several times faster than qemu on the ARM VM. Keep a copy of the sources at `~/menta-x64-build`, then run `dist:linux` inside `docker run --platform linux/amd64 -v ~/menta-x64-build:/work ubuntu:22.04`.
- `rsync --exclude lib` deletes every directory named `lib` at any depth, including the source directory `dsh-plugin-desktop/src/native-ui/lib/` (its `utils.ts` is imported by committed components). Copy that directory back before building; `dsh-plugin-desktop/lib/` (vite output) and the other workspace `lib/` trees are true build outputs.
- The container needs Electron's Linux runtime libraries for the packaged smokes (libgtk-3-0, libnss3, libasound2, libgbm1, libxss1, libxtst6, libxrandr2, libatk1.0-0, libatk-bridge2.0-0, libcups2, libdrm2, libxkbcommon0, libxcomposite1, libxdamage1, libxfixes3, libcairo2, libpango-1.0-0, libnotify4, libsecret-1-0).
- The container has no Secret Service or D-Bus. The desktop no longer encrypts skills or requires `LOCALBUDDY_PROTECTED_SKILLS_KEY` for Host startup; the key module only remains for one-time migration of legacy encrypted skill files on developer machines.
- With the Mac's Clash running in global/TUN mode, foreign sources are fast and domestic mirrors are not: use `archive.ubuntu.com` for apt, `nodejs.org` for the interpreter, the default npm registry for yarn, and `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/` for Electron (its CDN binaries hit 8+ MB/s). Do not forward proxy variables into packaging; `NO_PROXY=localhost,127.0.0.1,::1` stays.
- glibc facts measured on the x64 artifact: the Electron 44 linux-x64 official binaries top out at GLIBC_2.30; the upstream `sherpa-onnx-linux-x64` bridge addon required GLIBC_2.32, which the packaging-time `patchSherpaLinuxNode` swap (rebuilt bridge in `scripts/node-bin/sherpa-onnx-linux-x64/`, ceiling 2.14) removes — SenseVoice now loads on glibc 2.31 Kylin V10 x86. The arm64 builds top out at 2.30.
- Delivered artifacts land in `final-artifacts/linux-x64/` (gitignored); record SHA-256 with the delivery.
