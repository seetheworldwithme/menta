# Menta Web

A server-hosted B/S product over the pinned DSH **0.2.2-rc.1** Web profile. `menta-web` is both a Cordis Host bundle and an independently operated gateway. `menta-plugin-exploration` supplies the existing native exploration workbench. The upstream checkout is unchanged. Electron-only integrations are not loaded in the server image.

The authenticated UI uses Beta's exact corrected `@michengai/dsh-codex-ui` artifact and its shared Menta presentation code: sidebar, composer, settings, brand, theme, provider/model selector and tool-detail navigation. Skills, archives, memory, MCP and usage panels are shipped in the image. The gateway login page is only the entry to this Menta interface. Native desktop account, window and computer-control bridges are not exposed in a browser.

Users sign in with existing Menta team accounts, change their initial password when required, and open their own persistent environment. DSH owns conversations, tool execution, approvals, uploads, downloads and task state. The team backend remains the authority for accounts, groups, model grants, MCP, skills and audit retention. No second user database or model-provider key is introduced.

## Local use

Requirements: Node 24, root Yarn through Corepack, running Docker Desktop/Engine, and the existing team service. The gateway is headless; opening a browser is explicit.

```sh
corepack yarn install --immutable
corepack yarn web:build
corepack yarn web:image
cp menta-web/deploy/local.env.example menta-web/.env
corepack yarn web:start
```

For the persistent local experience, commit the validated changes and run `corepack yarn web:deploy:local`. It creates a LaunchAgent and separate release, pins the Docker image, backs up the existing team database and launcher, and preserves the old release for rollback. It never modifies team accounts.

Open the LAN-IP URL printed by the installer, or `http://localhost:4320`. User environments use `/u/<opaque-user-id>/` under the same IP and port. No DNS or subdomains are required. The local installer also enables the machine’s LAN IP and loopback aliases. The current team account is used; the Web service does not create default credentials. The team service needs this branch's extra `web.*` audit event types. All other existing backend files and database schemas are unchanged.

`MENTA_SERVER_URL` is the gateway's route to the backend. `MENTA_WEB_RELAY_TEAM_URL` is its route from Docker; on local macOS this is `http://host.docker.internal:4317`. HTTP is permitted only with explicit local-test mode. Production requires HTTPS.

## Isolation and lifecycle

- One task container, internal Docker network and persistent home filesystem per team-server/user ID. Tenant names are generated from immutable IDs, never accepted from request bodies.
- IP/path routing with server-enforced ownership on every request. Separate HttpOnly credentials for the portal and user paths; runtime cookies cannot operate portal APIs, and portal cookies cannot operate runtime APIs. Paths alone are not an origin boundary. A gateway-owned CSP limits runtime browser requests/scripts/forms to its own path and disables popups and Service Workers; browser UI preferences/drafts are stored in each user’s server volume rather than shared origin storage. Login/logout clear origin-wide cache/storage. Executable Client plugins should be administrator-reviewed; this is not a general-purpose hostile HTML hosting service.
- Only the gateway publishes a user-facing endpoint. Worker containers publish no ports. Each trusted relay publishes an authenticated loopback-only ingress; DSH cookies and team bearer credentials are never returned to browsers.
- Workers run as UID 1000, with a read-only root, no Linux capabilities, no privilege escalation, bounded CPU/RAM/PIDs/temp space/logs, and no Docker socket or host directory mount. Workspace, home, config and process namespaces are private. `/tmp` permits execution because DSH's native-loader cache needs executable mappings.
- Workers have no direct external route. A per-user relay forwards public and LAN HTTP and HTTPS/CONNECT on valid destination ports (1–65535), including 10/8, 172.16/12, 192.168/16 and IPv6 unique-local business networks. All DNS results are checked and connections pinned to an approved IP. Loopback, link-local/metadata, multicast and reserved addresses remain blocked, including IPv4-mapped forms. The relay blocks its attached container subnets (including the shared relay bridge); Docker internal-network isolation prevents access to other user workspaces. Platform host addresses and team/portal host aliases are blocked only on management ports (team, portal and Docker API 2375/2376); business applications on other host ports remain reachable. On Docker Desktop, exact host-owned LAN IPs connect through `host.docker.internal` while preserving the original HTTP Host/TLS SNI; this avoids existing Docker bridge routes shadowing the host LAN IP. Other LAN targets still require a working host/Docker route and non-overlapping networks. Tools that do not support an HTTP proxy fail closed. Direct SSH and UDP are consequently unavailable; CONNECT is a TCP tunnel and proxy-aware clients can also use it for other TCP protocols.
- The team relay allows catalog, granted model/MCP/plugin-download routes and audit uploads only. It never forwards admin or account-management routes. Its team and egress listeners bind only to the user's internal network.
- Every proxied HTTP request and WebSocket handshake checks the live team account. Existing streams are checked every 10 seconds. Disable/revoke/initial-password reset and backend outages close access; no stale authentication fallback is used.
- Logout, explicit stop, session expiry, backend authorization loss and the configured idle timeout stop the user's runtime. Files and DSH state remain. A gateway restart stops this deployment's existing containers and logs users out, preserving their disks. Multiple browser sessions may share the same user's environment; its lifecycle credential belongs to the session that started it. When that session is revoked, the environment stops and another valid session can reopen it.
- A start lock prevents duplicate environments; capacity includes starting containers. Resource exhaustion in one worker is bounded by Docker and filesystem limits. This is a single-host deployment, not a distributed scheduler or a VM boundary against kernel exploits.

## Hard disk quotas

The default `menta-ext4` storage backend preallocates a fixed-size ext4 image in the deployment's backing Docker volume. A short-lived **trusted privileged infrastructure job** attaches the loop device and initializes ownership; task and relay containers never receive this privilege. Docker mounts that device as the user's home volume. The filesystem itself refuses writes after the limit. Data is retained when containers stop and loop devices are reattached after Docker restarts.

The initializer reserves backing capacity before admitting a new disk. It only formats new deployment-owned image files, never a host disk. It mounts `/dev` solely to publish the corresponding loop-device node for Docker's local volume driver. It needs Linux loop-device support; Docker Desktop supplies a Linux VM. Do not mount the backing `*-disks` volume in a task container. Back up the ext4 images while their users are stopped. Do not remove those images to stop a user.

Default limits: 10 simultaneously running users; 2 CPUs, 2 GiB RAM, 256 PIDs, 5 GiB persistent disk per user; 120-minute idle timeout. The timer measures browser requests, not model progress; increase it for unattended tasks. Volume size changes do not resize existing disks. Keep sufficient host capacity for all retained users, image layers and unrelated applications.

Alternatively set a quota-capable Docker volume driver and `MENTA_WEB_VOLUME_OPTIONS` JSON. `{tenant}` is expanded to the generated ID. `MENTA_WEB_QUOTA_VERIFIED=1` is required for external drivers only, after an operator has demonstrated their hard quota. This flag alone does not enforce a quota.

## Team plugin and audit

The Host bundle reuses the desktop's `TeamModelAdapter`, `TeamClient`, SSE parsing and durable event outbox. Team credentials are substituted by the relay; the worker sees only a local identity-bound endpoint. Team models, skills and MCP grants refresh live. The existing session-event format is uploaded to the same administrator audit UI, with collection governed by team policy. Model calls are audited at the backend. Environment lifecycle actions are recorded as `client.web.*` events.

The image includes the exploration bundle; the native Web UI supplies ordinary tasks and approval controls. User installation of plugins is governed by team policy. The native team resources panel installs hash-verified authorized plugin artifacts, and the same memory plugin collects user/project memories when the team policy enables it. Account settings live in the portal, with a return link in the native team panel. User-supplied executable tools can modify their own environment; uploaded content audit has the same client-reported trust level as desktop event uploads, and is not a tamper-proof recording of all arbitrary shell activity.

## Verification

```sh
corepack yarn web:check
corepack yarn team:check
corepack yarn check
corepack yarn web:verify
```

The headless tests exercise real team-server identity, CSRF, tenant path/cookie mismatch, revoked long-lived streams, first-password gates, proxy credential filtering, egress address policy and worker restrictions. `web:verify` creates an isolated temporary team service and two real Docker environments, checks file separation, LAN HTTP/CONNECT success, peer-network/metadata/admin denial, native DSH Web, team model transport, hard disk-full rejection, and restart persistence. Set `MENTA_VERIFY_LAN_HOST` to a LAN IP to exercise IP access and `MENTA_VERIFY_HTTP_URL` to a known HTTP endpoint to check an external custom port. It leaves its test backing disks for inspection; they are separate from the local experience deployment. Results are written under the workspace's `.build/menta-web/`.

For a browser check against synthetic accounts only, run `MENTA_VERIFY_KEEP=1 corepack yarn web:verify`. The fixture uses port 4321 and prints its temporary credentials. Stop it with SIGTERM after browser verification. No real team provider is called by this fixture.

## Reference review

Reviewed on 2026-11-10:

- [Official DSH](https://github.com/deepseek-ai/deepseek-harness), pinned locally at `66491b05e3f05ad35bcdd4f6cd7ed26041d9e3db`: reuse its Web profile, connection authentication and plugin contracts.
- [GuoMonth/dsh-multi-tenant](https://github.com/GuoMonth/dsh-multi-tenant): per-user persistent environments; its current Kubernetes/OIDC installation does not directly reuse Menta's team backend, so it was an architectural reference, not an imported dependency.
- [king-bcolor/dsh-multi-tenant-projects](https://github.com/king-bcolor/dsh-multi-tenant-projects): its documented cwd/prompt-based soft boundary is insufficient for this product. No source was copied.
- [Docker bridge networking](https://docs.docker.com/engine/network/drivers/bridge/), [resource constraints](https://docs.docker.com/engine/containers/resource_constraints/): used to check network and cgroup behavior. The implementation is independently authored and keeps external package versions in the root Yarn lockfile.
