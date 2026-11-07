# PR366 original-contract observation capability

This is **unpublished, unexecuted preparation source**, tracked by COO-205 — Hosted verification.
It does not change PR #366 — Admit missing Finance source facts, required CI, acceptance policy,
Finance code, or the accepted V2 plan. The current `807a4b6` candidate has valid hosted verification;
the historical cause remains UNKNOWN and AC-04 remains OPEN.

## Fixed scope and trust boundary

The only execution target is authenticated historical synthetic merge
`0e196badccff61ea9ff57a4e3a601f694dff7645`. Its parents must be, in order,
`4dea3fb07bf4aeaba09b805c6de860fef0776a0d` and
`9d1736047763c2a8fb8411add65e52b13cb0bf62`. The metadata-verified original merge tree is
`13fc8d9aef97c6e94a4064a79aa5127f5729f707`.
The harness checks the exact commit, tree, ordered parents and Git object integrity. Missing or
mismatched objects stop preparation; source HEAD, a new synthetic merge or current main cannot
substitute. The existing feasibility packet established local absence, not remote recoverability.

The trusted harness and observation patch are separately reviewed source on protected main.
The recovered tree contains neither the harness nor provider authority. Their revisions must not
be confused: the harness verifies its checkout equals the dispatch's `GITHUB_SHA` and records it.
It checks the patch digest and original hashes of the test, lock, package manifest and Vitest
config/setup before applying the one-file instrumentation patch in its owned execution copy.
The original repository's workflows are never executed.

The proposed workflow has no inputs, an unconditional `false` hold, no automatic triggers, and
fixed repository/private-repository/main/actor guards. Publication and release of the hold are
separate operations requiring current independent capability/security/authority review and parent
allocation. A local source file is not an available hosted route. Stage-specific one-use admission: the prepared workflow explicitly selects `--setup-validation`
and the fixed run title `PR366 isolated setup validation`. This must be its workflow's first and
only provider record. The later original observation requires a separately reviewed source change
to the literal command/title, a separate parent allocation, and exactly one prior successful setup
record plus its own first-attempt record. There are no arbitrary stage/ref/command dispatch inputs.
More than two records, duplicate stage titles, retries, absent setup success or an ambiguous
inventory block admission. Keep these provider records; deleting/renaming to evade admission is
prohibited. A successful setup record is a prerequisite, not execution authority for the later case.
Provider records are a scoped admission check, not protection against a maintainer deleting records
or changing protected source. Ambiguous admission never starts observation.

## Metadata pins and unresolved execution admission

A separately authorized metadata-only resolution completed on November 7, 2026: four fixed
HTTPS responses, 18,722 plaintext response bytes including status/headers/framing/body, 0.803 seconds.
No redirect, retry, fallback variant, source checkout, config blob, image layer, archive or executable
was retrieved. Credentials remained host-scoped and were not retained. TLS-record overhead is not
included in this plaintext response accounting.

The exact GitHub commit and ordered parents matched the fixed target. Docker Hub's official
`library/node:22.23.4-bookworm-slim` index identified one Linux/amd64 descriptor. Both manifest
body SHA-256 hashes matched their registry digest headers; the platform manifest also matched the
index descriptor digest and byte size. Adopted source pins are:

- Tree: `13fc8d9aef97c6e94a4064a79aa5127f5729f707`.
- Index: `sha256:5ec23b7c622b00547753bc6ffd78085dd868a68aeb41c8e0a1418f033e13d96d`.
- Platform image: `node:22.23.4-bookworm-slim@sha256:aaa4b5baf1ecff3b283486bb1f90405cdda225a3e6f79660d2c559fa510a7292`.
- Compressed layer sum: **79,850,365 bytes** (below the 512 MiB metadata admission cap).
- Config descriptor: `sha256:8700da48cc6592503feabf399d242414f932197c3b44f43970d2cbc5671e06b0`;
  its contents were not fetched.

This establishes registry-origin metadata and content-addressed manifest identity. It does **not**
establish a publisher signature, actual Node binary version/hash, installed dependencies, original
checkout recovery or executable availability. The accepted image syntax rejects a tag without a
digest. Required pins still fail closed if absent or malformed; adoption itself does not release
the unconditional workflow hold. The same retained reviewer must assess this source delta and the
redacted operation receipt before further allocation.

A future separately allocated setup must additionally verify exact Node `v22.23.4`, pnpm
`11.1.2`, Linux/x64, image ID, Node binary SHA-256 and the actual recovered tree/inputs. The official
image's Debian userspace is **not** the historical hosted Ubuntu image: exact Node does not establish
identical OS/load/scheduling or historical chronology.

Future operation admission must allocate one fresh ephemeral Linux x64 hosted job with Docker,
non-root host user, at least 12 GiB free disk, and exclusive ownership of this diagnostic job's
containers/storage. These are requirements, not observed availability. No local runtime, shared
verification lock, borrowed modules or pre-existing Docker cache is assumed. No new environment,
container, dependency install, workflow event or diagnostic run is authorized by source preparation.

## Setup, transport and limits

After that review and explicit operation allocation, the fixed no-input call is:

```text
python3 scripts/diagnostics/pr366-original-observation.py --setup-validation
```

The workflow requests only repository contents-read and Actions-read. A contents-read token is
used only by trusted host Git recovery, and Actions-read only by one-use admission. Git auth is
in a scoped subprocess environment; no stored checkout credentials, token arguments, credential
mount, host environment mount or Docker socket enters an execution container. No application,
financial-provider, signing or production secret is supplied.

Setup has one shared 600-second deadline and aggregate 4 MiB child-output cap, including admission, exact-object recovery, integrity
checks, pinned image pull, toolchain checks and install. Git recovery uses a fixed HTTPS repository
and exact SHA, depth 2, no redirects, prompt or user/global Git config. Fixed trusted Corepack/pnpm
prepare commands run in an unprivileged, capability-free container. Installation is frozen-lock,
`--ignore-scripts --ignore-pnpmfile`, registry.npmjs.org only; explicit non-registry lock URLs,
Git/SSH/HTTP transports are rejected. Corepack/runtime-image distribution is part of setup's
future explicit download authority. Dependency setup has a networked Docker bridge and executes
trusted installers, **not tests or package lifecycle scripts**. It is not a network firewall
allowlist: registry configuration/lock validation are application controls. Security review must
judge that boundary; no claim of network-level host filtering is made. If stricter setup egress is
required, keep the hold and implement/review that control before allocation.

Installed lock/config/test hashes are rechecked. `--ignore-scripts` may make original dependencies
unusable (for example native/package installation prerequisites). That compatibility is UNPROVEN.
Failure stops; enabling scripts, rebuilding packages or reinstalling is not an authorized fallback.
The install differs from the original general CI install, so successful execution is a prospective
controlled observation, not a byte-for-byte recreation of original host state.

Storage watchdogs stop at 6 GiB owned files, 8 GiB additional host disk use, 250,000 directory/file
entries or a two-second accounting scan; they sample between I/O reads and are **not hard disk or
network quotas**. Image transfer is bounded by the reviewed immutable manifest's compressed-byte
sum; layer extraction and filesystem sampling can overshoot a watchdog threshold before stop.
A separately admitted isolated runner must have this headroom; do not claim these watchers create
an OS storage quota. The Node image is public, immutable setup content; it is not a private image
built from repository data. Provider runner teardown owns the public image cache; no shared image
prune is performed or reported as verified cleanup.

## One observation, no retries

The only test invocation is the complete original composite, including all preceding authentication,
desktop, Calendar and Reminders subrender lifecycles and its original 15-second test deadline:

```text
corepack pnpm exec vitest run apps/web/src/app.test.tsx \
  -t 'shows pending mutations, desktop pinning, redirects, and page-level alternatives$' \
  --maxWorkers=1 --fileParallelism=false --bail=1
```

One invocation only, maximum 120 seconds and 4 MiB combined stdout/stderr. The host reads bounded
chunks before retaining output; deadline/output/storage failure kills the owned process group and
removes its container. The test container has network `none`, read-only repository/dependency/tool
mounts, no host credentials/socket, non-root UID/GID, read-only root, no capabilities, no-new-privileges,
2 CPUs, 4 GiB memory, 256 PIDs and a 256 MiB per-file size limit. Only bounded tmpfs locations are writable:
`/tmp` 512 MiB and Vitest cache locations 128/32 MiB. No clock, scheduler, retry, sleep, direct query
invocation, cache force, rejection-queue reset or assertion timeout change is introduced.

The patch records finite scalar/enum events, actual prior/fresh QueryClient state, canonical-route
booleans, mock call-role ordinals, exact test-owned rejection identity, actual test-owned empty
response identity, and bounded semantic DOM counts. It preserves the original assertion expressions
and order; the original error object is rethrown at the empty lookup. Capturing observations itself
can perturb timing; this experiment cannot recover unrecorded historical state. Query event timing
and settled-result snapshots are not a universal one-to-one promise timeline. Missing identity links,
truncation or an incomplete trace must remain gaps rather than causal attribution.

On pass, failure, incomplete capture, resource limit or unavailable prerequisite, stop. No second
variant or passing-run search is authorized. An exact reproduced failure with connected identities
may support a mechanism **after separate assessment**. A pass remains UNKNOWN. The harness always
retains AC-04 OPEN and never grants acceptance, waives a failure, changes CI status, or merges.

## Private evidence and owned cleanup

Only trusted-host `receipt.json` and schema-allowlisted `events.json`, outside all container mounts,
may be uploaded. Raw child output stays in bounded memory, is hashed, then discarded; no stdout
archive, DOM, row/error text, source tree, dependency cache, environment or credential is uploaded.
The event parser rejects unexpected fields/enums and excessive records/line sizes. A diagnostic
error never replaces the original test error. Artifacts use the actual provider run/attempt identity,
private-repository admission, repository access controls and one-day retention. The setup/observation
child output is not emitted in the host Actions log, preventing workflow-command injection there.

Cleanup reaps only owned process groups and containers bearing this invocation’s random ownership
label. One inspect result must contain both a valid full immutable container ID and the matching
owner label; removal targets only that exact ID, never the mutable inspected name. Live inventories
must confirm both immutable-ID absence (even if renamed) and absence of a same-name replacement.
A foreign replacement is preserved and cleanup fails; daemon failure is never treated as absence. Owned temporary source,
tools and dependency storage are removed on normal teardown. Container or storage cleanup failure
means INCOMPLETE. Provider cancellation/process death can prevent receipt upload and in-process
cleanup; the ephemeral runner's disposal is an external lifecycle dependency, not observed proof.
A parent must reconcile the exact provider record before any further action. No cleanup of another
owner's resources is allowed. No image with private source is built or published.

## Prepared validation stages (NOT RUN)

No validation command has been executed. Python AST/YAML/diff syntax checks are not behavioral
proof. The following is one frozen staged proposal for the same retained reviewer; it is not an
allocation. No test entrypoint runs on import.

### Stage A: offline negative guards, no provider or container

The fixed command, from this existing checkout with its existing Python, is:

```text
python3 -I -S -B scripts/diagnostics/pr366-original-observation.py --offline-guards
```

It uses standard-library unittest only, no install, site packages, external CLI, temporary execution
environment or product import. The suite arms its own 25-second real deadline (`exit 124`) within a
proposed 30-second allocation and caps combined Python stdout/stderr at 1 MiB (`exit 125`). Reports
contain only bounded case IDs/counts/status. It creates no fixture files, containers, network
connections or real child processes: all process/network/temporary-directory surfaces exercised
by the helpers are mocks. Fixture inputs are literal synthetic dictionaries, byte strings (largest
single case approximately 33 KiB), fake FD/PID values and mocked daemon replies. The exit/deadline
instrumentation is solely for this infrastructure suite, never the original Vitest execution.

The prepared cases exercise:

- Inert module import with process, network-connect and temporary-directory sentinels.
- Bad arguments, wrong branch/actor, public repository, repeated attempt, absent tree, mutable image
  tag and excessive image-size pin, each stopping before any effectful helper.
- Setup/original stage admission: exclusive setup, duplicate/extra runs, missing/failed setup,
  wrong current run/attempt, and token presence only in the fixed API subprocess environment.
- Credential/Node/proxy environment stripping, readonly observation mounts, network none, capability
  drop and absence of socket/token mounts.
- Artifact filtering of raw/private text, unknown fields/enums, excessive scalar/line/event counts.
- Storage entry cap before any file access.
- Mocked subprocess success/failure/deadline/output/aggregate-output/storage/interruption with exact
  owned PID/group cleanup before reaping, and no actual signal sent.
- Mocked daemon cleanup: own immutable ID/label, foreign label, malformed/short identity, already
  absent, daemon unavailable, failed removal after rename, and an actual mocked name-reuse sequence
  between inspection and removal. Only the original full ID may be removed; the foreign replacement
  must survive and cleanup must fail closed. Both ID/name inventories must succeed.

Success means these pure helper/negative fixtures pass. It does not validate real containers,
provider authority, TLS/download behavior, installed dependency compatibility, artifacts in GitHub,
real cancellation or the original test. Any failure/limit stops this allocation; no automatic rerun.
Actual source changes need the corresponding affected review and a new bounded validation decision.

### Stage B: isolated setup/provenance/compatibility only

This is a separate proposed one-run allocation after Stage A's actual results and same-reviewer
acceptance, not a consequence of a passing unit report. The FALSE workflow hold still blocks it.
The fixed command is `python3 scripts/diagnostics/pr366-original-observation.py --setup-validation`;
there is no Vitest `run`, named original case or diagnostic invocation in this mode.

Runner admission: one fresh ephemeral Linux/amd64 hosted job and Docker daemon under this invocation's
exclusive ownership, non-root host UID, at least 12 GiB free disk; trusted main source must match the
actual dispatch SHA. The future parent record must name the actual provider run and owner. Existing
local Docker, locks, caches or environments are not borrowed. Workflow deadline is 16 minutes;
setup/compatibility share 600 seconds, aggregate child-output cap 4 MiB. Owned storage is sampled at
6 GiB, host disk delta at 8 GiB, entry count 250,000, accounting scan two seconds. Container caps
remain 2 CPU/4 GiB/256 PIDs, read-only root, no capabilities, 256 MiB per file and bounded tmpfs.
These disk thresholds are watchdogs, not kernel/wire quotas; admission must account for overshoot.

Exact planned transports are the already-pinned commit/manifest identities, not repeat provenance
research: `api.github.com` for one stage-admission inventory, `github.com/coopersully/personal-os.git`
for the exact original Git object, `auth.docker.io` and `registry-1.docker.io/library/node` for the
pinned 79,850,365-byte compressed image, and `registry.npmjs.org` for fixed pnpm 11.1.2/Corepack
metadata and integrity-locked dependencies. Git auth is restricted to the fixed GitHub subprocess;
registry/npm setup never receives it. A new empty owned Docker config prevents inherited registry
credentials. Observation/compatibility containers never inherit host credentials or proxy settings.

**Remaining setup admission gap:** Docker may delegate layer delivery to a CDN host not established
by the earlier metadata-only allocation. No such host is approved or invented here. The current
Docker CLI/bridge implementation also does not enforce an aggregate network-byte quota. The
proposed operation must not be represented as strictly byte-bounded network admission: before any
setup allocation, the reviewer/parent must resolve the exact layer transport/credential forwarding
and enforceable transfer policy, or keep Stage B blocked. No extra metadata request or layer HEAD/GET
is authorized by this packet. Source hash/disk/output bounds do not replace that missing control.

With admissible setup, the harness validates exact commit/tree/ordered parents and all fixed input
hashes, applies only the pinned instrumentation patch, pulls only the immutable Node image, and
performs one frozen `ignore-scripts/ignore-pnpmfile` install. It records actual image, Node binary,
platform, pnpm, installed lock and modules-manifest hashes. No lifecycle enabling, alternate image,
package rebuild, ref fallback or second installation is allowed.

The credential-free, network-none compatibility container requests only `vitest --version` plus a
fixed esbuild API transform of the literal `export const pr366 = 1`. The exact generated command
is in the trusted Python source. This exercises native-tool availability without selecting any
product case. It may import CLI/dependency modules; no assertion that version output proves
complete Vitest/config/test startup is made. Missing esbuild resolution or any unrecognized output
is a terminal compatibility gap, not permission to enable install scripts.

A further fixed network-none guard container emits exactly `pr366_probe_ready` then sleeps. It has
one five-second owned deadline. Only actual readiness plus the expected deadline stop counts as
probe evidence; startup absence means INCOMPLETE with no retry. The invocation then verifies
ownership labels, removes its own containers and confirms absence from the live daemon. This proves
only that owned deadline/cleanup path on that admitted host, not real provider cancellation. The
public base-image cache is not pruned. Original data/dependency/tool storage is owned temporary data.

Expected private evidence: `receipt.json` with stage/run/harness IDs, actual provenance/headroom,
fixed-input and tool hashes, compatibility versions, ready/deadline probe flags and confirmed cleanup;
`events.json` is empty because the original case never ran. Artifacts remain the two allowlisted
files, private repository only, one-day retention. Cancellation before cleanup/upload can leave no
receipt; the parent must reconcile the exact provider run and teardown without assuming success.
A successful B report keeps historical cause UNKNOWN and AC-04 OPEN.

## Review and release order

1. Review the exact validation-source delta and this single operation packet with the same retained
   capability/security/authority reviewer. Do not repeat the accepted pin-source review as a substitute.
2. Parent may separately allocate one Stage A invocation. Consume its actual result and stop on failure;
   no source publication or setup follows automatically.
3. Resolve the explicit Stage B transport/quota/admission gaps and review the actual setup allocation.
   Keep the workflow FALSE until actual protected publication/hold release and one setup dispatch are
   separately authorized. Nothing in the preparation packet creates that runner or authority.
4. If Stage B is admitted, execute setup-only once and reconcile actual provenance/compatibility,
   artifact and cleanup evidence. No original diagnostic case follows automatically.
5. The later original observation needs its own exact affected review, literal stage/title source
   change and parent allocation. Pass/incomplete remains UNKNOWN; reproduced mechanism needs an
   independent separate assessment. No migration exception or policy change is proposed.
