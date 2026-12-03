# LocalBuddy

[中文](README.zh.md) · English

LocalBuddy is the only desktop product in this Yarn workspace. It composes the
published DeepSeek Harness Web frontend with LocalBuddy presentation, Codex UI,
native desktop controls, Profiles, embedded browser and exploration workbench.
The pinned `deepseek-harness/` submodule remains unmodified.

## Development

Use the root Node and Yarn versions in [AGENTS.md](../AGENTS.md):

```sh
corepack yarn install --immutable
corepack yarn build
corepack yarn typecheck
corepack yarn test
corepack yarn check:desktop
corepack yarn check
```

Explicitly run `corepack yarn dev` (or its `dev:beta` alias) to open the app.
Builds and checks remain headless. Root development and release commands apply
the recorded Market and Agents Anywhere preparation policy. Packaging entry
points are `package:dir`, `dist:mac`, `dist:win` and `dist:linux`.

The default data directory is `~/.menta-desktop-beta`. In-app selection and
`MENTA_BETA_HOME` can override it. Profiles, sessions and credentials remain
owned by that directory. Recovery and safe mode preserve the original Profile.
Removing the retired product entries does not migrate or delete user data.

## Ownership

- `src/` owns the product Host, Client, Electron shell and team model picker.
- `scripts/` owns runtime preparation, packaging and release verification.
- [Shared modules](../dsh-plugin-desktop/README.md) provide native components
  and packaging helpers. They have no independent application entry.
- [Exploration](../menta-plugin-exploration/README.md) owns task planning,
  execution, evidence, approvals and reports.
- [Team service](../menta-server/README.md) owns team resources and model proxies.

There is no Stable/Next mirroring requirement. Validate changes with the full
Beta checks and the shared-module tests. Signed releases and platform acceptance
still follow the owning packaging scripts.
