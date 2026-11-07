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
allocation. A local source file is not an available hosted route. First dispatch only: the trusted
harness reads the fixed workflow's provider run inventory (maximum 256 KiB) and requires exactly
one dispatch, its own run ID, attempt 1. Any prior, competing or retried run blocks setup. Keep that
provider record; deleting it or renaming the workflow to evade one-use admission is prohibited.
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
python3 scripts/diagnostics/pr366-original-observation.py
```

The workflow requests only repository contents-read and Actions-read. A contents-read token is
used only by trusted host Git recovery, and Actions-read only by one-use admission. Git auth is
in a scoped subprocess environment; no stored checkout credentials, token arguments, credential
mount, host environment mount or Docker socket enters an execution container. No application,
financial-provider, signing or production secret is supplied.

Setup has one shared 600-second deadline, including admission, exact-object recovery, integrity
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

Cleanup reaps only owned process groups and named containers; it queries the live daemon and
reports confirmed absence rather than treating daemon failure as absence. Owned temporary source,
tools and dependency storage are removed on normal teardown. Container or storage cleanup failure
means INCOMPLETE. Provider cancellation/process death can prevent receipt upload and in-process
cleanup; the ephemeral runner's disposal is an external lifecycle dependency, not observed proof.
A parent must reconcile the exact provider record before any further action. No cleanup of another
owner's resources is allowed. No image with private source is built or published.

## Review and release order

1. Review this exact four-path source and operation contract with the retained independent
   capability/security/authority reviewer; preserve actual findings.
2. The bounded metadata allocation has completed and pins are adopted in source. Re-review this
   exact delta and the actual redacted receipt; this does not allocate source recovery, image
   download or execution. An unavailable original object during future setup still stops.
3. Independently approve the actual setup isolation, download budget/provenance, installer
   compatibility policy, platform/cleanup and artifact controls. Keep unknowns explicit.
4. Parent separately allocates protected publication, release of the disabled guard and exactly
   one dispatch under its canonical operation ledger. Source preparation grants none of them.
5. Run once only after those gates. Reconcile actual receipt/capture/cleanup. Parent independently
   assesses reproduced mechanism versus UNKNOWN; current green CI is not historical cause proof.

No migration exception or policy change is proposed. Normal verification and protected merge gates
remain intact for both this capability and the Finance candidate.
