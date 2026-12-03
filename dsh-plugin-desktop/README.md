# Menta shared desktop modules

[中文](README.zh.md) · English

This private workspace retains source modules, native UI components and
packaging helpers imported by [LocalBuddy](../dsh-plugin-desktop-beta/README.md).
The historical directory name is retained to preserve imports. It has no
standalone Stable UI, Electron entry, plugin exports, build or release command.

Develop product behavior in Beta. Changes to shared modules must pass Beta's
checks and `corepack yarn test:stable-shared`. This test selector follows Beta's
imports and includes the existing tests for reachable shared code.

Use the root `dev`, `build`, `package:dir` and `dist:*` commands; they target Beta.
Historical design notes in `docs/` describe the retired implementation and do
not reinstate a second product or a mirroring requirement. Existing user data
and installed applications are not removed by this source cleanup.
