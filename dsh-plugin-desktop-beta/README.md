# OpenMemfit Beta

This package owns the Beta desktop product in the outer Yarn workspace. Its
product version is declared in `package.json`; `upstream.json` selects its
published DSH runtime family independently from Stable and Next.

The application composes the official DSH Web frontend with the OpenMemfit
presentation, bundled Codex UI, native desktop controls and Profile-managed
capabilities. It uses the standard Host/Client plugin graph. Desktop behavior
stays outside the pinned, unmodified `deepseek-harness/` submodule.

## Development

Use the root Node and Yarn versions documented in [AGENTS.md](../AGENTS.md).
From the repository root:

```sh
corepack yarn install --immutable
corepack yarn workspace dsh-plugin-desktop-beta build
corepack yarn workspace dsh-plugin-desktop-beta typecheck
corepack yarn workspace dsh-plugin-desktop-beta test
corepack yarn check:desktop-variants
```

`corepack yarn check` runs the complete headless gate. Explicitly use
`corepack yarn dev:beta` to launch the graphical application. Builds, checks
and Loader smokes must not open a window. Root development and release commands
apply the recorded Market and Agents Anywhere preparation policy.

Beta uses `~/.openmemfit-desktop-beta` by default, with Profiles, sessions and
credentials owned by that data directory. The in-app data-directory selection
and `DSH_DESKTOP_NEXT_HOME` can choose a different location. Recovery and safe
mode preserve the original Profile and remain reachable independently of its
plugin graph.

## Implementation references

- [Shared desktop shell](../dsh-desktop-next/README.md): Host transport, Profiles,
  recovery, native settings, package layout and release verification.
- [OpenMemfit implementation and validation](../.agents/notes/implemented/architecture/2026-11-08-openmemfit-presentation.md):
  the presentation, browser integration, project creation and measured package changes.
- [Native exploration plugin](../dsh-plugin-artex/README.md): task planning,
  bounded Workers, evidence, approvals and the ZCode-style workbench.
- [Stable plugin contract](../dsh-plugin-desktop/docs/plugin-services.md):
  the service contract of the separate Stable desktop implementation.

Shared Beta/Next changes must pass `check:desktop-variants`. Keep runtime-family
API differences in the declared upstream-family adapters. Signed release and
platform acceptance requirements remain part of the owning packaging scripts.
