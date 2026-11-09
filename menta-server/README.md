# Menta team service

[中文运行与管理手册](README.zh.md)

A separately deployed Node.js + SQLite backend and Chinese administration UI for Menta Desktop. One deployment owns one organization. Groups represent departments or projects. Enterprise identity is independent of the official DeepSeek account.

## Run

Use the repository's Corepack Yarn 4.18.0 and Node.js ^22.19.0 or >=24.0.0.

1. Run corepack yarn install --immutable at the repository root.
2. Copy .env.example to .env inside menta-server.
3. Supply a 32-byte hexadecimal MENTA_MASTER_KEY, administrator username and a password of at least 12 characters.
4. Run corepack yarn team:build and corepack yarn team:start.

The default local URL is http://127.0.0.1:4317. Bootstrap runs only against an empty user table. There are no default credentials. Remove MENTA_ADMIN_PASSWORD from the environment file after bootstrap. The server and frontend developer commands are team:dev and yarn workspace menta-server admin:dev; when using Vite on port 4318, set MENTA_PUBLIC_URL to that origin.

## Capabilities

- Users, groups, owner/admin/auditor/member roles, suspension, forced password changes, resets and login revocation
- Versioned team plugin artifacts with package identity, bundle declaration, path and SHA-256 checks
- Shared Markdown Skills, remote Streamable HTTP MCP endpoints and OpenAI-compatible text/tool streaming models
- Explicit user/group allow and deny grants, with deny precedence
- Organization/group/user policies for custom models, personal plugins, session collection, memory collection and retention
- Administrative audit logs, immutable/idempotent session event ingestion, grouped session timelines, memory snapshots and JSON exports

Model and MCP secrets stay encrypted in the server. Each resource request checks the authenticated user's current permissions. MCP sessions are scoped to the desktop login, resource and upstream session. Provider error bodies are not forwarded.

The desktop team adapter is present in Beta and Next and in Stable's extended/advanced modes; compatibility mode keeps the upstream presentation. Set MENTA_SERVER_URL to fix the team server address. Signed-out users can use their own model API keys, local features and personal plugins without contacting the team server. Team plugins, Skills, MCP and shared models require an authorized login. Policies apply while signed in; logout or expired credentials restore personal use, stop new session/memory collection and withdraw team resources. Network failure does not bypass policies for a still-active login. Personal plugins previously disabled by team policy can be re-enabled manually after logout.

Enrollment remembers the server address per Profile after logout; the legacy MENTA_TEAM_REQUIRED=1 flag only preserves this address-binding marker and no longer gates personal use. Private credentials stay in .menta-team/account.json and never reach the Renderer. To change the bound service, stop Desktop, back up that file, revoke the old server session, then remove the file and any fixed launch address. The interface displays collection policies and pending uploads. Sessions are renewed by signing in again after their absolute expiry.

Shared models use OpenAI Chat Completions, including text, reasoning deltas and tool calls. Image/audio input and the Responses API are not declared. Skills currently distribute one Markdown body; package supporting assets as a team plugin. MCP uses remote HTTP; the backend does not execute distributed stdio commands.

## Operations and trust

SQLite uses WAL, foreign keys and versioned migrations. The database includes plugin blobs. Run corepack yarn team:backup /absolute/path/backup.sqlite; restore while stopped, with the original master key. A key mismatch prevents startup. Keep key material separately from backups.

Browser authentication uses HttpOnly/SameSite cookies plus per-session CSRF protection. Desktop bearer sessions are revocable and stored as hashes on the server. Passwords use salted scrypt; provider secrets use AES-256-GCM with resource-bound authentication. Remote deployments require an HTTPS public origin. Restrict outbound destinations with MENTA_UPSTREAM_ORIGINS; enable internal HTTP upstreams only deliberately.

Session collection starts after team sign-in while the policy is enabled; pre-enrollment sessions are not automatically backfilled.

The private desktop upload outbox is bounded to 64 MiB and preserves account/server/device attribution. Collection policies are visible and rechecked before upload. Common credential patterns are redacted; this is not comprehensive DLP. Uploaded content expires by policy; administrative logs are retained independently. Hash-linked audit entries detect modification and gaps, but cannot prevent an administrator with database write access from rebuilding the chain. External signed/WORM anchoring is required for that guarantee.

Menta is an extensible application running on member devices. Host-level policy and server-side authorization do not replace OS-level anti-tampering, device management, network egress controls or application signing. A local administrator can modify the application or execute another client. Already downloaded content and already started upstream requests cannot be recalled.

SQLite supports a single writing instance. PostgreSQL is a future migration target, not an implemented driver: preserve UUIDs, timestamps, foreign keys, master key and audit sequence/hash values; replace the synchronous SQLite executor/transactions, PRAGMA and backup path; map BLOB to BYTEA and rerun concurrency, authorization and restoration tests.

## Build and verify

corepack yarn team:check runs TypeScript, HTTP/SQLite integration tests and the production frontend build. Desktop integration tests live in the supported variants' tests/team.spec.ts. After building, the Beta and Next verify:team scripts exercise the real upstream Host, plugin installation/unload, shared models/Skills, policies and session uploads. Existing desktop-variant and root headless gates remain applicable.

Build the container from the repository root with docker build -f menta-server/Dockerfile -t menta-team . Persist /data, supply a secret environment file, set MENTA_HOST=0.0.0.0, MENTA_DB=/data/menta.sqlite and an HTTPS MENTA_PUBLIC_URL, and place it behind a TLS reverse proxy. /healthz reports process readiness, not upstream model health.

The administration UI uses Menta's neutral surfaces, aligned tables, a 4px spacing scale, visible keyboard focus, restrained accent color and real audit timelines. Design workflow credit: **unslop by Damir Sokolovsky ([@heydamir](https://x.com/heydamir)), CC BY 4.0**. No generated imagery is used.

## Username migration

Version 3 migrates existing email identities to case-insensitive usernames without changing user IDs, password hashes, sessions, grants or resource configuration. It uses the former local part, normalizes unsupported characters, and adds a numeric suffix for collisions; administrators can review and edit usernames in User management. Login, member forms and API responses no longer collect or expose email. Historical audit entries remain unchanged to preserve the audit chain. New deployments use MENTA_ADMIN_USERNAME. Usernames are 3–32 ASCII letters, digits, dots, underscores or hyphens, starting with a letter or digit.
