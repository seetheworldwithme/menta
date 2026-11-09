# Agent Note: OpenMemfit presentation and bundled capabilities

Status: implemented, Beta.7 preview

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

## Beta.3: account launcher and five capabilities

The sidebar footer now says Sign in while signed out. An independent settings button uses the
public settings callback. The official account component still owns sign-in, expiry and sign-out
dialogs. The old UI extension's footer DOM rewrite and simulated account-menu clicks are removed.

Four additional version-pinned plugins are selected by default: browser
`dsh-browser-playwright-codex` 0.7.7, memory `@fooxe/dsh-memory` 0.13.10, MCP
`@guowenzhang/dsh-mcp-manager` 1.7.1 and usage `dsh-usage-guard` 0.1.1. They ship with the
previous three bundles. Migration marker 2 adds only the four new capabilities to marker-1
Profiles, preserving previously disabled bundles. Neither plugins nor browsers download at launch.

Browser settings provide enablement, visible/background operation, snapshot mode, login-state and
cache management. Packaging prepares Chromium using the plugin's locked Playwright Core 1.62.1;
macOS carries arm64 and x64. The generated lower-priority configuration supplies the executable
path; user configuration retains precedence. The browser profile stays inside the application's own
data directory. Arbitrary page JavaScript, CDP and diagnostic tools remain off by default.

Computer control settings provide the native-driver switch, on-demand `/computer-use` mode and
system permissions. The official macOS PTC component also ships, initially disabled. The original
0.2.2-rc.1 source archive lacked native build outputs, so its unchanged Swift sources were built
outside the repository using `xcrun python3 native/build_app.py --arch arm64` and `--arch x86_64`.
The locally ad-hoc-signed applications are retained. The only JavaScript compatibility change
resolves their binaries under `app.asar.unpacked`. The original upstream archive remains unchanged;
the prepared artifact, provenance, file hashes and lockfile are committed together. Root gates
verify both source and prepared archives. Users still grant Accessibility and Screen Recording
through the permissions page.

Memory stores personal and workspace Markdown files with search, create, edit, delete and
workspace-scoped injection. MCP offers stdio/SSE/HTTP configuration, connection probes, tool
inventories and enablement; users supply server definitions. Usage aggregates tokens, requests,
active days, heatmaps, trends and model breakdowns from session logs. Cost uses configurable
estimated prices; budget limits start disabled. Pages use actual plugin endpoints, without static
demonstration data.

`verify:openmemfit-capabilities` runs the official frontend and actual Host in an isolated temporary
home. It covers the login dialog, direct settings launcher, five pages, memory writes/reads, a local
MCP server's tool probe/configuration/disable, usage backfill and computer-control toggles.
`verify:openmemfit-browser` drives the actual plugin and bundled browser through navigation,
reference snapshots, filling and clicking; an independent local HTTP server verifies the resulting
data. Fixtures and screenshots do not establish authenticated real-site or model end-to-end behavior.

`DSH_MAC_SMOKE_OUTPUT` selects a single output directory below dist to preserve a running older
preview and its installer. Beta.3 package/native evidence is recorded separately; the earlier
Beta.2 native acceptance applies only to that version.

## Beta.3 delivery evidence

macOS arm64 preview: `dsh-plugin-desktop-beta/dist/mac-smoke-openmemfit-beta3/OpenMemfit-Beta-2.0.22-beta.3-arm64.dmg`.
Size: 931795314 bytes. SHA-256: `81222158a85626b8d63defa82345d03def5598ece1a3e9be376e7b65944f0588`.
`OpenMemfit-preview-verification.json` is beside it. `mac-arm64/OpenMemfit Beta.app` runs directly
without replacing an installed application. This preview is unsigned and unnotarized.

The complete root gate passed. Beta and Next unit records each show 1245 passed and 9 skipped;
shared Stable tests show 676 passed and 6 skipped. The actual frontend exercised login, settings,
five pages and operations inside a temporary home. Memory and usage survived a fresh Host process.
After browser gates rewrite the configuration, schema defaults still select the installed browser
and this application's profile directory; explicit custom paths retain precedence.

The packaged archive matches all 29643 prepared files, with 3238 unpacked beside it. The actual
packaged Host activated the seven default bundles and official macOS CUA provider. Python, Node,
pnpm and Office runtime checks passed. A separate smoke imported the browser plugin from
`app.asar`, drove the Chromium under Resources through navigation, snapshot, fill and click, and
verified the submitted data through an independent local HTTP receiver. The DMG was mounted,
checked and detached. Beta/Next production license audits each checked 810 packages; five require
additional notices, which remain in the application files.

This evidence covers the actual headless frontend, Host, native component loading and package.
It does not cover real model execution and changes no system permission grants. The older Beta.2
application directory and installer remain intact.

## Beta.4 settings layout fix

The current settings shell places its title/search beside the navigation list. The extension applied
macOS window-control clearance to the list, leaving the title under the native buttons and adding
blank space below search. Product CSS now places that clearance above the title and removes the
list's duplicate top padding. Fullscreen releases the clearance; narrow-window back navigation
also remains below native controls. The pinned upstream and its default frontend remain unchanged.

Actual-frontend geometry checks now include the macOS platform marker omitted by ordinary Web
smokes: the title clears native controls and the search-to-first-group gap stays within 28px.
Fullscreen and narrow windows also pass. The complete root gate, 366-file variant consistency,
capability smoke and package verification passed. Beta.3 was then exited normally and Beta.4
launched directly against the existing home. Both fixes were visually confirmed in the native
dark window, retaining the account and previous conversation.

Artifact: `dsh-plugin-desktop-beta/dist/mac-smoke-openmemfit-beta4/OpenMemfit-Beta-2.0.22-beta.4-arm64.dmg`.
Size: 931825524 bytes; SHA-256: `2f56d8764b1c151d09959e25c31101075353cf68b3bda61aa0918954cce41805`.
The verification receipt is beside it. Its `.app` runs without replacing an installed app.
This preview remains unsigned and unnotarized.


## Beta.5: named project creation

Project adoption now opens the reference-style Create Project form before invoking the native
folder chooser: project name, the supported local device, a dashed source-folder card, Cancel
and Create Project. The product name remains OpenMemfit. A selected folder is shown and can
be changed; its basename fills an otherwise blank name. Creation requires both fields and
persists the name and directory through the public Workspace APIs. Remote devices and multiple
source folders are not implemented by this form.

The two public directory-flow slots share the Desktop-owned component. Ordinary browsers without
the native bridge retain the official flows. Choosing or cancelling a folder does not register a
project. Existing registrations keep their names; a failed rename removes only the new registration,
never source files. A cleanup failure is reported without implying that rollback succeeded.

The actual frontend/Host smoke checks cancelled and failed chooser replies, retries, named creation,
existing-folder protection, title-conflict rollback, narrow windows, Escape and restart persistence.
The chooser bridge is mocked in that isolated smoke. Native macOS confirmed the actual form and
native chooser opening; native cancellation settlement was not accepted as verification evidence.
Beta and Next each passed 1249 unit cases with 9 skipped, and the complete root gate passed.

Beta.5 artifact: `dsh-plugin-desktop-beta/dist/mac-smoke-openmemfit-beta5/OpenMemfit-Beta-2.0.22-beta.5-arm64.dmg`.
Size: 931884256 bytes; SHA-256: `7c6a4a908c4f62c41dcd6c9d3a36e5c0ebebd653da6867a0bc8f72889f86d10b`.
Its verification receipt and directly runnable application remain alongside it.

## Beta.6: return from tool details

The compact presentation hides the official Chat/Trajectory tab row, while tool-card inspection
still selects Trajectory. A Session-scoped Close details action now occupies the public header
utilities slot whenever that view is selected. It uses the official header's shared store and
navigation callback to select Chat in the same Session and clear a pending inspection request.
It disappears in Chat and becomes an accessible icon on narrow windows. No task is restarted.

`verify:openmemfit-tool-details` opens a recorded tool card through the actual official frontend
and isolated Host, clicks Close details, checks the same task's messages and preserved draft,
continues editing, reopens details and uses Enter to close at 560px width. No model request or
user data is involved. The complete root gate and Beta unit suite passed; Beta and Next each
show 1249 passed and 9 skipped, Stable 676 passed and 6 skipped. The 372-file variant check passed.
Market preparation and official Agents Anywhere main preparation retained their verified pins.

Native macOS verification launched Beta.6 directly against the existing home after a normal
Beta.5 quit. The previously selected task restored in Trajectory with the new Close details
button. Clicking it returned to that same task's Chat messages and resident composer; the
Trajectory toolbar and product close action disappeared. Existing account and project rows
remained. No user message or model request was sent. The running Beta.6 app is left in Chat.

Beta.6 artifact: `dsh-plugin-desktop-beta/dist/mac-smoke-openmemfit-beta6/OpenMemfit-Beta-2.0.22-beta.6-arm64.dmg`.
Size: 931853437 bytes; SHA-256: `9dd7aa63da85d20afd1460caebf5021652132af6d6ba1baf0c28fef2e089271f`.
The archive, packaged Host, seven default bundles, native CUA driver, primary runtime and mounted
DMG passed verification. The receipt is beside the installer. The preview is unsigned and unnotarized.


## Beta.7: shared Electron browser and smaller payload

The existing Sidebar Browser is now the Agent's browser. A provider registered through the shipped
plugin's public browser service delegates `browser_*` operations over the private Host/Main child
pipe to the same leased, sandboxed webviews shown in the task's right sidebar. No remote debugging
port is opened by the product. Task and workspace ownership are checked separately; tab IDs are
scoped by the sidebar's Session marker because different tasks reuse IDs such as `tab2`.
Both semantic and accessibility snapshots, references, input, history, tabs, screenshots, parked
dialogs and bounded diagnostics use Electron's existing Chromium. Page JavaScript and raw CDP
remain opt-in; credential-field refusal and network/Host isolation remain enforced.

The Desktop settings page uses the original plugin's authenticated state and mutation endpoints,
including its CSRF header. The recorded browser compatibility patch skips only the standalone
Playwright settings contribution when the native bridge is present, so there is one settings entry.
Browser enablement and reading-mode changes were exercised and restored. Opening the browser from
settings returns to the task. Website storage uses persistent partitions hashed by workspace;
ordinary persistent cookies and localStorage survive restart. Clearing site data was verified in
three independent disposable Electron processes. Session cookies still follow website lifetime
rules. Previous Playwright website storage is retained but is not imported into these partitions;
users may need to sign in to websites once. Application accounts, projects and chats are retained.

Beta/Next packaging no longer prepares or copies external Chromium. An explicit arm64 smoke
includes only matching native dependency packages, while signed macOS releases still default to
universal and verify both CPU families. The root pnpm entries delegate to the complete primary-runtime
copy; the physical packaged entry reports 11.28.5. Office, Python, image/voice and computer-control
payloads remain. Inspector resources remain to preserve diagnostics. Stable behavior is unchanged.

Verification passed the complete root gate, full Beta check, both variant typechecks and the
381-file mirror check. Beta and Next each report 1256 passed and 9 skipped. Native Electron checks
cover references, ARIA, trusted input and independent POST, sensitive/stale-reference refusal,
parked dialogs, history, screenshots, tabs, workspace storage and restart/clear behavior.
The final packaged app also completed an authenticated model task on a disposable local form:
first navigation, fill, submit and screenshot all succeeded without retry; the independent server
received `message=electron-shared-verified`, and the same result appeared in the Sidebar Browser.
Its settings page passed enablement, mode changes and return-to-task checks. These controlled
fixtures do not establish arbitrary-site compatibility. UI checks use the existing application
home; test conversations are retained. The final preview is launched directly, without installation.

Final arm64 artifact:
`dsh-plugin-desktop-beta/dist/mac-smoke-openmemfit-beta7-verified/OpenMemfit-Beta-2.0.22-beta.7-arm64.dmg`.
Size: 434239198 bytes; SHA-256:
`14ba322854ffa3e8d3b720662cc39fb2374532e297143bf2ee312d6ba758ae96`.
The application has 1229725620 logical file bytes (1292234752 allocated), versus Beta.6's
2356287812 (2487836672 allocated). DMG reduction is 53.4%; logical app reduction is 47.8%.
The verification receipt is beside the DMG; detailed evidence is under
`dsh-plugin-desktop-beta/.desktop-next/verification/electron-browser/` and `package-size/`.
This preview is unsigned and unnotarized. No signed universal or Windows package was produced.
