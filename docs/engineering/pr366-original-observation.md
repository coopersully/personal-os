# PR366 diagnostic asset contracts

This is unpublished **source preparation**, tracked by COO-205 — Hosted verification, for
PR #366 — Admit missing Finance source facts. The workflow remains unconditionally FALSE.
The product candidate `807a4b6` and accepted V2 plan are unchanged; historical cause is UNKNOWN
and AC-04 remains OPEN. No exception, policy change, protected-check weakening or runtime authority
is introduced.

## Current implementation boundary

The Python file contains pure admission, privacy, resource-accounting, archive and import-contract
helpers and prepared synthetic/mock fixtures. Its runtime entrypoint rejects missing preaccepted
pnpm provenance, then stops with `stage_b_runtime_orchestrator_not_implemented`. The former
executable Docker-pull/Corepack/networked-bridge setup path has been removed, not left as a fallback.
There is no implemented kernel quota, acquisition namespace, asset fetcher, offline package server,
Dockerload archive materializer, installer, runtime observation or artifact uploader in this Python
entrypoint. A prospective plan is not those capabilities.

The disabled workflow still declares private repository/main/actor guards, read-only contents and
Actions permissions, a literal setup-only command/title and two allowlisted one-day artifact paths.
Enabling it now would fail closed; it would not create a working diagnostic setup. Publication,
enablement, dispatch, namespace/privilege/canary, daemon/import/install, downloads and the original
case remain unallocated. No new service or tracked path is added by this commission.

## Fixed accepted metadata

The original synthetic merge is `0e196badccff61ea9ff57a4e3a601f694dff7645`, tree
`13fc8d9aef97c6e94a4064a79aa5127f5729f707`, ordered parents
`4dea3fb07bf4aeaba09b805c6de860fef0776a0d` and
`9d1736047763c2a8fb8411add65e52b13cb0bf62`. These identify a target; actual source recovery and
object integrity have not been exercised.

The accepted official Docker Hub `library/node:22.23.4-bookworm-slim` Linux/amd64 descriptor is
`sha256:aaa4b5baf1ecff3b283486bb1f90405cdda225a3e6f79660d2c559fa510a7292`.
Its config descriptor is `sha256:8700da48cc6592503feabf399d242414f932197c3b44f43970d2cbc5671e06b0`;
compressed layer sizes sum to 79,850,365 bytes. The metadata operation received 18,722 plaintext
HTTP response bytes in 0.803 seconds, with four fixed HTTPS requests, no retry, redirect, blob,
layer, source or executable retrieval. Manifest body hashes matched registry digest headers and
index descriptor identity/size. This is registry-origin metadata, not publisher-signature, actual
binary, availability or original hosted Ubuntu equivalence proof.

The original lock, package manifest, Vitest config/setup and test hashes remain fixed in source.
The original full composite instrumentation patch remains unchanged. Its original assertions,
order, find/wait deadlines and 15-second test deadline are preserved. No original test is run by
these contracts.

## Pnpm executable provenance: unresolved, fail closed

Before any future downloaded pnpm executes, three independently preaccepted source pins are
mandatory: pnpm 11.1.2 archive SHA-512, extracted installer SHA-256 and approval/provenance-record
SHA-256. All three remain unset. A registry response plus SRI retrieved with the same executable
cannot adopt itself as trusted. No Corepack network/bootstrap, alternate installer, registry-origin
policy fallback or fetch is performed to fill these values.

`validate_pnpm_asset` checks source pins before asset processing, bounds archive/installer/record
sizes, verifies all three digests, rejects duplicate JSON keys and requires an exact version/name/
archive/installer/independent-approval binding. It is an identity gate, not an archive extractor or
an approval generator. Future source adoption of actual provenance needs independent assessment
and the parent's specific allocation. Asset bytes, executable paths and approval records must also
be connected by a reviewed materialization path; that orchestrator is not implemented.

## Archive-to-host contract

`scan_ustar` parses raw USTAR headers itself; it never uses a permissive `extractall` reader.
Checks precede member writes: header magic/version/checksum, octal-only bounded numbers, name and
prefix encoding, canonical duplicate detection, count/depth/name-storage and expanded-size bounds.
Absolute paths, traversal, embedded NUL/control/non-ASCII names, backslashes, malformed/truncated
records, nonzero padding/trailing payload, unsupported header extensions and excessive metadata stop.
A single leading `./` is normalized before duplicate checks. Names are at most 4096 bytes/depth 32;
retained names total at most 16 MiB. Count is at most 250,000, member at most 256 MiB and declared
expanded content at most 1 GiB, with callers selecting tighter host-package budgets.

PAX/global PAX, GNU longname/longlink/sparse, devices and FIFOs are rejected. No metadata record may
silently alter the next name, ownership, size or link. Host-package mode rejects every symlink,
hardlink and whiteout. Private empty owned-root admission opens a directory FD with O_NOFOLLOW;
all descendant traversal uses directory-relative O_DIRECTORY/O_NOFOLLOW opens. Files are new
O_EXCL/O_NOFOLLOW regular files, private mode, same owner and one link. There is no overwrite,
chmod/chown or link operation. Every sink constructor obtains its file through that owned-root
path, rather than accepting an arbitrary existing FD. Closure is idempotent. Failed parsing may
leave partial files only inside that private root; they must never become executable/accepted and
future orchestration must discard the owned root. Rollback/cleanup orchestration is not implemented.

## Opaque image-layer and expansion contract

Image mode never extracts members onto the host; validated bytes may only flow to a new owned
fixed asset sink. It allows conservative traversal-free relative symlinks; hardlinks must reference
an earlier regular member in the same layer. A member beneath a prior link is rejected. Only
zero-sized regular whiteout records in image mode are accepted, including opacity markers; host
mode rejects them. No layer is applied to the host filesystem by these helpers.

This restricted subset may reject authentic Docker layers (for example absolute/parent-relative
symlinks, cross-layer hardlinks or extended headers). Compatibility is unobserved. Unsupported
records must stop with a concrete gap; do not silently loosen the parser or invoke an alternate
extractor to make the image work.

`verified_image_layer` requires compressed-byte SHA-256 before decompression, streams gzip through
bounded raw-tar validation and a new no-follow owned sink, hashes all uncompressed bytes including
tar framing/trailing zero blocks and requires the expected diff ID. Per-layer and shared all-layer
expansion limits apply; failed layers consume the shared budget with no refund/retry/reset. CRC,
truncation, malformed tar, diff-ID mismatch and expansion exhaustion stop. These are source contracts,
not observed archive, CPU, disk, installation or daemon proof.

## Docker import contract: no tags

A future Dockerload materializer may emit only generated fixed config/layer paths from verified
immutable digests. Config bytes must match the expected SHA-256; config `rootfs.type` and ordered
`diff_ids` must match the validated layers. Duplicate JSON keys are rejected. The prepared manifest
has exactly `Config` and `Layers`: **no RepoTags key, including an empty list**, foreign tag, arbitrary
path or extra field. Import's resulting immutable image ID must equal `sha256:<config digest>`.
This contract does not build/import an archive or prove Dockerload-format compatibility. A safe
writer for the full allowlisted archive, revalidation of staged layer files and the live daemon
identity/cleanup path remain unimplemented. No tag write or daemon fallback is permitted.

## Other pure source contracts

- Proposed CDN delegation accepts only the first authenticated registry blob handoff to HTTPS/443,
  no userinfo/fragment/control characters, a constrained proposed official CDN hostname and the
  exact blob-digest path. Origin headers are discarded; the new header map contains only Accept.
  Public IPv4 destinations are validated as a set and one address is returned for future TLS pinning,
  not re-resolution. There is no resolver/socket/request in these helpers. Actual CDN routing,
  credential forwarding and TLS behavior are unobserved; no CDN request is authorized.
- `AcceptedPacketLedger` is only a monotonic planning/model contract, not a kernel enforcer. The
  accepted source-design metric is **accepted ingress plus egress IPv4 IP-packet bytes**:
  1,610,612,736 + 67,108,864 = 1,677,721,600. Dropped-before-acceptance traffic, physical wire bytes
  and whole-job traffic are excluded. No runtime quota, privilege, overshoot or headroom is accepted.
- The pure asset-route helper allows only exact frozen GET paths; encoded/traversing/query/free-proxy
  routes fail. It is not a running server and cannot fetch an upstream asset.
- Existing container cleanup inspects full immutable ID and owner label together, removes only
  the validated full ID, then checks both ID absence and name replacement. Foreign objects and
  daemon failures remain fail closed. No live cleanup is exercised by these source changes.

## Prepared validation, not executed

The fixed offline command remains:

```text
python3 -I -S -B scripts/diagnostics/pr366-original-observation.py --offline-guards
```

The nine older synthetic/mock methods passed once on `57506214`, in 0.1563 seconds with 136 bytes
of bounded output. That is historical evidence for that revision only. New source has **17 prepared
methods**, not a new pass. It requires the same affected security/authority review and a later
focused allocation before execution. It retains a 25-second self deadline within a proposed
30-second allocation and a 1 MiB combined Python-output cap. Fixtures are synthetic in-memory
bytes/archives/dictionaries and mocked FDs/process/daemon/network surfaces; no temporary fixture
files, real child processes, download, container or original product import is needed.

New adversarial fixture source covers unset/mismatched pnpm provenance and duplicate JSON;
archive escape/NUL/extension/link/whiteout/truncation/duplicate/depth/count/size failures; no-follow
creation and ancestor replacement; compressed digest/CRC/diff-ID/global expansion failures;
RepoTags/foreign path/config/layer order/image-ID mismatch; credential-stripped CDN handoff and
SSRF/mixed-public-private address denial; monotonic quota-model/no-reset and frozen-route denial.
These fixtures have not run and cannot prove actual kernel, TLS, source recovery, archive
compatibility, installed tooling, artifact transfer or cancellation behavior.

## Exact remaining boundary

The runtime entrypoint is deliberately nonoperational. Small pure contracts can be reviewed and
validated without creating a privileged acquisition service. A working Stage B would additionally
require a reviewed kernel-quota namespace/helper, concrete credential-safe fixed-asset acquisition,
accepted pnpm executable provenance, supported original-lock parser, bounded offline image/archive
materializer, offline installation mechanism and immutable-owned runtime cleanup/artifact lifecycle.
These cannot be inferred from the pure helpers or the previous mock pass. Building a new privileged
service to bypass these missing pieces is not part of this bounded implementation.

Next: same retained reviewer inspects the exact frozen helper/fixture/doc delta. Only an actual
accepted revision plus a separate parent allocation may execute focused offline validation. Stage B
remains infeasible/not allocated under the current implementation; publication/hold release,
namespace/CAP_NET_ADMIN/canary, daemon/import/install, download/setup/environment/dispatch and the
original diagnostic remain held. Any later concrete implementation must preserve fixed targets,
no arbitrary commands, all limits, private artifact rules, independent review and normal protections.
PASS/INCOMPLETE never retrospectively explains the original hosted failure or closes AC-04.
