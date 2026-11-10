# Menta branding

English · [中文](branding.md)

The desktop product is named **Menta**, with the channel names Menta, Menta Beta and Menta Next.

| Channel | System application ID | Linux executable and deb package | Default data directory |
| --- | --- | --- | --- |
| Stable | `com.megavector.menta.desktop` | `menta` | `~/.menta` |
| Beta | `com.megavector.menta.desktop.beta` | `menta-beta` | `~/.menta-desktop-beta` |
| Next | `com.megavector.menta.desktop.next` | `menta-next` | `~/.menta-desktop-next` |

This is a fresh product identity; test data from previous brands is not migrated. Beta and Next accept `MENTA_BETA_HOME` and `MENTA_NEXT_HOME` respectively. A directory chosen in the application still takes precedence over the environment variable.

Branding covers application names, window and page titles, sidebar, onboarding, settings, tray, notifications, recovery, error messages, terminal welcome text, installers and shortcuts, system permission descriptions, exported certificates and diagnostics, user documentation and home screenshots. Icons use the product-owned M monogram. The macOS permission helper is **Menta Computer Use**, with the separate ID `com.megavector.menta.computer-use`.

Desktop-owned runtime patches brand upstream interface copy. Translation templates are converted before parameter interpolation, preserving user input, project names and session titles. The pinned upstream Git submodule is unchanged.

`vendor/menta/` contains the rebuilt UI, arm64/x64 native helpers, and their source, patches and checksum records. npm package names, import paths, IPC identifiers, upstream APIs, license attribution and existing download/update service addresses retain their actual names; they are not product display names. The terminal provides a `menta` command. On Linux, `menta-beta cli …` or `menta-next cli …` invokes the bundled CLI.

Run the following checks:

```sh
corepack yarn check:brand
corepack yarn menta:ui:check
corepack yarn icons:check
corepack yarn check:desktop-variants
corepack yarn verify:brand:ui
corepack yarn check
```

`verify:brand:ui` starts the real Host and a headless browser with disposable data, checking Chinese/English, light/dark themes, home, settings and appearance without model calls. README home images are actual screenshots from this workflow; banners are separate vector branding assets.

Beta and Next ship and enable the exploration workbench by default: package `menta-plugin-exploration`, service `mentaExploration`, panel `menta-exploration`, tool prefix `menta_`, and route `/api/menta-exploration/action`. Existing Menta Profiles receive the bundle once; subsequent plugin-manager choices remain authoritative.

## Product presentation for teams

Menta is an AI agent workspace for teams. Everyday screens use product capability names; plugin sources, licenses and diagnostics retain their actual identities.

- About Menta presents the product and team support path. Theme and input preferences remain in a collapsible section. The UI component’s GitHub, issue tracker, companion-plugin promotion and independent updater are removed. Plugin installation remains on the Plugins page.
- First-run setup uses team configuration instructions and removes community promotion and upstream-branded phone/tablet screenshots. Remote access uses a device-pairing diagram. Preview labels and third-party source descriptions remain.
- Plugin catalog titles no longer link to source repositories. Team administrators guide source configuration, and failed installation checks offer local help instead of upstream public issue trackers. Plugin origins, versions and installation permission notices remain available.
- View diagnostics in the recovery assistant opens local diagnostics without uploading logs. Support instructions direct users to their team administrator or IT support.
- A separate collapsible third-party notice retains attribution and license information. The upstream submodule, runtime identifiers, personal models and team authorization retain their existing boundaries. Compatibility mode continues to use the upstream default interface.

Beta native pages are synchronized to Next; shared settings and recovery components are synchronized to Stable. `verify:brand:ui` also checks Chinese/English product information, expandable preferences and attribution, all six first-run pages, and local recovery diagnostics. The UI source patch can be reapplied to the recorded source snapshot. Its PNG icon is copied from the existing repository asset recorded under provenance `assetOverrides`.
