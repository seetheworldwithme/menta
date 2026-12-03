# Menta

Menta is an AI agent desktop workspace for individuals and teams. Built on the DeepSeek Harness runtime and plugin system, it combines a desktop application, an exploration workbench, and a separately deployable team management service.

[中文](README.md) · English

This is the private development repository for [cnrstar/menta](https://github.com/cnrstar/menta). LocalBuddy is the only desktop product entry point. Use packages actually published in this repository's [Releases](https://github.com/cnrstar/menta/releases), or build from source.

## Current capabilities

- **Personal workspace**: agent sessions, projects and working directories, model configuration, tools and plugins. Personal API keys, local features and personal plugins remain available without team sign-in.
- **Desktop integration**: native windows, tray, terminal, Profiles, data-directory selection and recovery. Beta include an embedded browser and browser tools.
- **Exploration workbench**: task-based planning, Worker dispatch, execution sessions, an exploration graph, assets, HTTP evidence, findings, retests and reports, with pause, resume and independent Q&A. Currently bundled with Beta.
- **Team resources**: username/password sign-in to an independent Menta team service, with authorized access to team plugins, Skills, remote MCP and shared models. Team identity is separate from DeepSeek accounts.
- **Team administration**: members, groups, roles, resource grants, model and plugin policies, and policy-controlled session/memory collection, audit queries and exports.

Team policies apply while signed in. Logout or expired credentials restore personal use and withdraw team resources. A temporary service outage does not bypass policies for a still-active login. See the [team service guide](menta-server/README.md) for details.

## Run from source

Install Git and Node.js `^22.19.0` or `>=24.0.0`, and use Yarn `4.18.0` through Corepack. Cloning this private repository requires GitHub access.

```sh
git clone --recurse-submodules https://github.com/cnrstar/menta.git
cd menta
corepack yarn install --immutable
corepack yarn dev:beta
```

For an existing checkout, initialize the pinned upstream submodule first:

```sh
git submodule update --init --recursive
```

The default entry launches LocalBuddy; the `dev:beta` alias remains available:

```sh
corepack yarn dev
```

These commands open the desktop application. Builds, type checks, unit tests and Host / Loader checks remain headless.

Root development, start, build and packaging commands refresh `dshmarket` through `market:prepare`. Development and packaging commands also prepare Agents Anywhere, so network access and the relevant build environment are required. See [package.json](package.json) for the exact scripts.

## Team service

`menta-server/` is an independent Node.js + SQLite service with a Chinese administration interface. One deployment owns one organization; groups can represent departments or projects. Personal use does not require this service.

After installing dependencies at the repository root:

```sh
cp menta-server/.env.example menta-server/.env
# Edit .env with the master key and administrator settings below
corepack yarn team:build
corepack yarn team:start
```

Configure these values before the first start:

- `MENTA_MASTER_KEY`: a 32-byte hexadecimal key, generated with `openssl rand -hex 32`.
- `MENTA_ADMIN_USERNAME`: an administrator username of 3–32 letters, digits, dots, underscores or hyphens, starting with a letter or digit.
- `MENTA_ADMIN_PASSWORD`: an initial password of at least 12 characters. Remove this entry from the environment file after bootstrap.

The default local administration URL is `http://127.0.0.1:4317`. There is no default password. Remote deployments require an HTTPS `MENTA_PUBLIC_URL`.

Connect through the desktop's team account entry, or set `MENTA_SERVER_URL` to fix the server address. Model and MCP credentials stay on the server; the desktop uses authorized proxy endpoints.

Shared models support DeepSeek, Zhipu, Qwen, Kimi and MiniMax presets, API model discovery, and OpenAI Chat Completions / Anthropic Messages text, tool calls and streaming. The client selects a provider before a model. Team MCP uses remote Streamable HTTP, and Skills distribute a single Markdown document. SQLite supports one writing instance; a PostgreSQL driver is not implemented. Deployment, backups, permissions, collection and operational boundaries are covered in the [English guide](menta-server/README.md) and [Chinese guide](menta-server/README.zh.md).

## Repository layout

- [`dsh-plugin-desktop-beta/`](dsh-plugin-desktop-beta/): LocalBuddy, the current entry point for product development and validation.
- [`dsh-plugin-desktop/`](dsh-plugin-desktop/): private shared source, native components and packaging helpers used by Beta, with no standalone product entry.
- [`menta-plugin-exploration/`](menta-plugin-exploration/): the TypeScript exploration workbench, using the host's Agent, tool, approval and storage contracts.
- [`menta-server/`](menta-server/): team identity, resource authorization, model / MCP proxies, policies and audit.
- [`deepseek-harness/`](deepseek-harness/): the pinned upstream Git submodule, kept unchanged on desktop feature branches.
- [`vendor/`](vendor/) and [`patches/`](patches/): pinned runtime artifacts, provenance records and desktop compatibility patches.
- [`dsh-community-fabric/`](dsh-community-fabric/) and [`dsh-community-market/`](dsh-community-market/): community interoperability and market design documents, not a completed standalone plugin marketplace runtime.
- [`docs/`](docs/): user, architecture, plugin and maintenance documentation.

The product display name is **Menta**. Existing `dsh-*` package names, directories and upstream API identifiers remain for dependency and compatibility purposes.

## Verify and build

Run from the repository root:

```sh
corepack yarn typecheck               # Type checking
corepack yarn test                    # Unit and integration tests
corepack yarn check                   # Complete headless gate
corepack yarn check:bilingual-docs     # Bilingual documentation consistency
corepack yarn check:desktop            # Single Beta product boundary
corepack yarn check:exploration        # Exploration workbench checks
corepack yarn team:check               # Team service checks and admin build
corepack yarn build                   # Desktop builds
```

Develop and validate desktop features in Beta. Stable and Next no longer have standalone interfaces or build entries. [upstream.json](upstream.json) records the Beta runtime and historical runtime provenance needed by shared modules; Beta's `package.json` owns the product version.

Packaging entry points include `package:dir:beta`, `dist:mac:beta` and `dist:win:beta`. A source build does not establish platform acceptance, signing or notarization; consult the relevant package README and packaging scripts. Before a release, run `corepack yarn aa:prepare-release` and commit Market / Agents Anywhere versions, artifacts, provenance, compatibility patches and lockfile changes.

Every branch push, or a manual run of `CI` in GitHub Actions, builds an installer on a Windows x64 runner. After the full product checks, activation/renewal tests and Windows packaging verification pass, use the download link in that run's Summary or download `windows-x64-installer-<commit>` from Artifacts. Extract the ZIP and run `LocalBuddy-<version>-x64-Setup.exe`. Artifacts are retained for 14 days, are unsigned, and are not automatically published as GitHub Releases. Pull requests only run build checks and do not upload installers.

CI reuses Electron, runtime and Yarn download caches. Before pushing, run `corepack yarn market:prepare` and `corepack yarn aa:prepare-release`, then commit the generated changes. CI checks the latest Market / Agents Anywhere in read-only mode instead of silently updating executable plugins in the installer. If upstream has changed, prepare again, commit and push. Run `corepack yarn test:windows-ci` locally to verify the workflow policy.

Upstream retains its own pnpm workspace. Run upstream operations through the root `upstream:*` scripts. See [AGENTS.md](AGENTS.md) for the complete development rules.

## Documentation

- [Exploration workbench: tasks, execution boundaries, evidence and reports](menta-plugin-exploration/README.md)
- [Team service: operation, administration and deployment](menta-server/README.md)
- [Beta development](dsh-plugin-desktop-beta/README.md)
- [Architecture](docs/architecture.en.md)
- [Plugin development](docs/plugin-development.en.md)
- [Documentation index](docs/README.en.md)

## Upstream and licenses

Menta builds on [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) and [DeepSeek Harness Desktop](https://github.com/anywhere-labs/deepseek-harness-desktop), retaining their relevant commit history, copyright and licenses. Menta is an independent project and is not affiliated with, partnered with, authorized by or endorsed by DeepSeek.

The repository root retains the [MIT License](LICENSE). The exploration workbench uses [AGPL-3.0-only](menta-plugin-exploration/LICENSE). Other upstream and third-party components retain their own licenses and notices; consult the files in each directory and package.
