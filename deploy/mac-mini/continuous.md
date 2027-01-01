# Continuous Mac production

The controller polls the public `coopersully/personal-os` main branch and accepts
the latest descendant of the serving release. A shared host slot serializes
automatic releases across apps before reading main. Multiple pushes while
waiting collapse into one selection. An active build may finish if its commit
is still on main after building and after backup. The next tick picks up
the newest tip. Rewritten history stops activation. A fresh main build and
the local image, database and health checks determine server readiness.
Actions results are independent, including desktop installer verification.
No MacBook runner, GitHub write credential or inbound webhook is needed.

Stable controller code lives outside the user's checkout and the source it
builds. Merges update API/MCP/web images only; controller upgrades remain an
attended installation. The existing dedicated Colima socket, PostgreSQL volume,
encryption/provider env files, tunnel token, gateway configuration and ancillary
image digests are retained. Changes requiring a new production environment value,
gateway or Compose contract need an attended controller/configuration update.

## Installation

Install an inspected, tested controller revision under the production account's
private `/Users/nohmi-production/controller/` directory, preserving the repository
relative `deploy/mac-mini/` tree. Include **all** files in that directory because
the existing command module imports its safety, Compose, task-repair and gateway
dependencies. Do not install candidate code over the running controller.

As `nohmi-production`, create the initially empty source repository:

```sh
umask 077
mkdir -p /Users/nohmi-production/releases
git init --bare /Users/nohmi-production/releases/continuous.git
git -C /Users/nohmi-production/releases/continuous.git fetch --no-tags https://github.com/coopersully/personal-os.git +refs/heads/main:refs/heads/main
```

The deployed commit must be an ancestor of eligible main for normal updates. If
the initially deployed migration branch is not merged, the controller waits; it
never downgrades to an older main. The source directory must be owned by
`nohmi-production`, mode 0700, and canonical (no symlink). Use the existing
`sudo -n -H -u nohmi-production` operator access. Confirm `node`, `corepack`, `docker` (with
Buildx and Compose), `git`, `tar` and `age` are on the fixed LaunchAgent PATH and that disk
space can hold builds and a local encrypted backup alongside the live services.

The exact controller interfaces are:

```sh
node /Users/nohmi-production/controller/deploy/mac-mini/continuous-cli.mjs status /Users/nohmi-production/nohmi-production/config.json
node /Users/nohmi-production/controller/deploy/mac-mini/continuous-cli.mjs once /Users/nohmi-production/nohmi-production/config.json /Users/nohmi-production/releases/continuous.git
node /Users/nohmi-production/controller/deploy/mac-mini/continuous-cli.mjs run /Users/nohmi-production/nohmi-production/config.json /Users/nohmi-production/releases/continuous.git
```

`once` is a real controller pass and may deploy/restart; `status` is read-only.
For the first transition from the attended migration release, a squash merge may
contain its changes without retaining its commit as an ancestor. After reviewing
the merged main SHA and selected source, an operator can authorize **that
one exact target only**:

```sh
node /Users/nohmi-production/controller/deploy/mac-mini/continuous-cli.mjs adopt /Users/nohmi-production/nohmi-production/config.json /Users/nohmi-production/releases/continuous.git EXPECTED_RUNNING_SHA EXACT_REVIEWED_MAIN_SHA --attended-bootstrap
```

Replace both SHAs with inspected full commits. This refuses a stale running
revision, an older ancestor, a target other than current main, or an
already completed controller deployment. It stores a one-use exact-SHA allowance
without changing runtime configuration or claiming the target is already deployed.
A later merge does not inherit the allowance. Success consumes it, and all later
updates require normal ancestry. The source reader can fetch the original public
migration commit by its full SHA to verify ancestry after a squash merge.

## Host adapter

Use the system LaunchDaemon template in this directory with the root-owned
`release-slot.py` from mac-mini-ops and its pre-created read-only slot file.
Use a single timer per app. Launchd coalesces ticks while the command runs.
Do not also run the old login job or the long-running `run` loop.

On a different POSIX machine, run the same command from a system timer under
a dedicated user. Supply absolute paths for the script, lock file, Node 22,
controller, private config and source mirror. Set the runtime root in config
and provision the isolated engine as `unix:///run/nohmi-production/docker.sock`
on Linux. The builder queries that engine for its native Linux ARM64 or AMD64
target before installing dependencies. Never point at a shared engine. Test backup restore and readiness
before transferring writer ownership. Keep the original host paused throughout
handoff. The timer and engine provisioning are host-specific.

## Transaction, maintenance and recovery

The controller holds the application lock and host slot. Automatic updates require
unchanged migration files and migration runner. A change records
`schema-compatibility-review-required` while the serving revision stays up.
Use an independently reviewed expand/backfill/contract migration before changing the
serving schema. Never assert compatibility by advancing the deployment receipt.

1. Build and check all three immutable images. Take the normal online PostgreSQL custom
   dump, check its catalog, encrypt it and record both hashes before exposing new code.
   The original pre-release retention and mirror path still apply.
2. Warm an isolated Compose project named `nohmi-handoff` on the existing internal networks.
   Only the canonical API runs migrations and scheduled work. HTTP requests may write
   throughout the transaction. The temporary MCP connects to the temporary API.
3. Keep PostgreSQL, gateway and tunnel running. Update the mounted file in place, check its
   contents inside the container and test nginx configuration. Gracefully reload, wait for
   every old worker to drain and probe the three routed hosts. Allow 15 minutes per reload.
   When at least one new worker is running and every remaining old worker reports
   `is shutting down`, allow up to 30 minutes from the start of that same drain.
   Recheck these conditions on every sample. Loss of that evidence restores the original
   deadline. Neither limit slides. A late Docker reply cannot authorize the switch.
   The controller keeps the shared release slot during the wait. A slow response can delay
   other projects. A timeout preserves both origins for inspection. Check worker PIDs and
   connection counts without logging payloads or forcing disconnects. Replace only API,
   MCP and web.
   Verify their IDs and health. Repeat the reload and drain before removing the handoff.
4. Capture an additional encrypted snapshot in `handoff-backups/` after activation so
   writes during the first dump are included. Only the latest successful extra pair is
   retained. Neither snapshot is continuous point-in-time recovery. Never restore over
   more recent writes. An incomplete second backup blocks the next release.
5. A failed or uncertain switch preserves both available origins. Inspect `failedPhase`,
   current gateway routes, running image IDs, activation and database receipts before
   intervening. A request-only handoff can serve while the primary is repaired but cannot
   run scheduled work. Never stop it until the primary passes probes and nginx has drained.
   Manual maintenance still stops public ingress. A failed backup before routing keeps
   the old revision live. Long-running streams can hold up a drain.

## Docker disk headroom

On 2026-11-14 the dedicated VM's 24 GiB Docker disk filled with about 208 old
release images (roughly 820 MB per revision) and build cache. PostgreSQL failed
with ENOSPC while a deploy was quiescing, blocking it for attended recovery. The
controller now bounds that growth itself, under the same operation lock:

- **Headroom preflight.** Before building it requires 6 GiB free on the VM's
  `/var/lib/docker` (4 GiB plus a 2 GiB build allowance, because the build grows
  the disk the live PostgreSQL uses). After building, and before quiescing, it
  requires 4 GiB. The probe runs `df` from the pinned local PostgreSQL image
  through the dedicated socket with `--pull never`, no network, a read-only root
  and a read-only mount. When space is short, or the probe itself fails (a full
  disk can prevent creating the probe container), it reclaims (below) and
  measures again. A partial reclaim failure is recorded but still re-measured.
  Still short: the attempt ends `idle` with `error: insufficient-docker-disk`
  and the normal fifteen-minute backoff. Still unmeasurable: `prepare-failed`.
  Either way no writer is stopped and the live release keeps serving. `status`
  shows the last measurement as `dockerFree`.
- **Rollback release.** On each completed switch the controller records the
  replaced release's revision and API/MCP/web image IDs as `rollback` (shown by
  `status`). Only completion sets it, so a resumed or failed attempt never
  displaces it. State from an earlier controller falls back to its completed
  transaction's previous configuration; a first install has none until its
  first switch.
- **Retention.** After a successful switch (skipped while maintenance is
  requested) it keeps the new revision and the rollback release; a preflight
  reclaim keeps the serving revision, the candidate and the rollback release.
  Other commit-tagged API, MCP, and web images in `personal-os-local` are removed
  in batches of 50. Images referenced by any container (running or stopped), the active
  configuration's image IDs and the rollback image IDs are excluded, under any
  tag. A container whose image identity is not an exact ID fails the reclaim
  before anything is removed. Removal is by tag without `--force`: removing an
  image's last tag deletes it (Docker still refuses one a container uses);
  otherwise it is only untagged. It then runs `docker builder prune --force
  --keep-storage 3GB`. Volumes, containers, digest-pinned ancillary images and
  other repositories are never touched. Dangling untagged images are not pruned.
  Before installing the controller that retires the previous release namespace,
  verify the previous image inventory is empty and the serving and rollback
  images both carry `personal-os-local` tags.
- A reclaim failure records `retentionError: image-retention-failed` in `status`
  and never blocks or rolls back a release; the next reclaim retries and clears it.
- Pruning build cache means the next build re-downloads and re-verifies pinned
  remote files. A rotated upstream file then fails
  that build (`prepare-failed`, live release unaffected) until its checksum pin
  is updated.

If the preflight keeps failing, inspect `docker system df` through the dedicated
socket. Space held by the kept revisions, PostgreSQL data or non-release images
needs an attended decision; do not delete volumes to make room.

**Attended installation verification.** Tests cannot prove the live daemon's
behavior. When installing this controller, before loading the LaunchAgent and
again after its first completed switch, record on the tracking issue: `docker
version`; `docker info --format '{{.Driver}} {{.DriverStatus}}'` (overlay2 or
the containerd image store, which keeps image content under `/var/lib/containerd`
and may sit on a different filesystem than the probe measures); `docker buildx
ls` and `docker builder du` (the builder pruned through the dedicated socket);
`docker system df`; and `colima ssh -- df -h /var/lib/docker /var/lib/containerd`
compared with the controller's `dockerFree`. Also confirm `docker builder prune
--keep-storage` is still accepted (newer releases deprecate it for
`--reserved-space`). With a large existing backlog, the first reclaim may hold
the operation lock for several minutes. An attended prune of old release tags in
the release namespace at installation avoids that.

## Bounds and evidence

- Health observations run at most once per minute. Only label-matching, running
  unhealthy API/MCP containers qualify after three observations. Restarts have a
  ten-minute cooldown and a maximum of three per container per rolling hour;
  lost responses still consume that budget. Exited processes retain their Docker
  restart policies. Healthy dependencies and an available daemon are not proof of
  connector functionality.
- The host timer runs every 25 seconds when free. A busy slot can delay a
  tick, including watchdog observations. Git reads use outbound HTTPS and
  a two-minute timeout. Preparation errors back off for fifteen minutes.
- Each of three Docker builds has a one-hour timeout; the enclosing process group
  has a four-hour deadline and is killed on completion/failure. Runtime stop,
  backup and startup use the existing bounded command implementations. A backup
  can take up to the existing dump/encryption deadlines while writers are stopped.
- `continuous-state.json` records phase, candidate, deployed revision, freshness,
  bounded restart history, one latest transaction and redacted failure codes.
  `continuous-errors.log` retains at most 100 sanitized outer errors. Both are
  owner-only. This is local observability; there is no offsite alert or backup.
  Each completed switch keeps the five newest encrypted backups and the newest of
  each of the last seven UTC days, and deletes the others with their manifests. It
  deletes nothing when the backup it just made is missing, and never touches a
  backup without a manifest, any other file, or anything outside `backups`.
  Deleted backups can't be recovered. Backups made by hand follow the same rule, so copy
  one and its `.json` outside `backups` to keep it. A failure records `backupRetentionError:
  backup-retention-failed` in `status` and never blocks a release. Release images (about 820 MB per
  revision) and Docker build cache are bounded as described in **Docker disk
  headroom**.

Run `pnpm test:mac-production` and `pnpm verify` before publishing. Behavior tests
exercise release eligibility, real state-file switches, maintenance, restart
budgets and process-group cleanup. Installation, public Git availability,
dedicated-engine build capacity, provider/network function, a successful merged
main deployment, and physical reboot recovery need separate live evidence. Green
tests cannot prove these production boundaries or offsite recovery.
