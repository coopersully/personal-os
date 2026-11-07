#!/usr/bin/env python3
"""Fixed PR366 diagnostic capability. Preparation source; pending pins fail closed.

No command/ref/image/path overrides. Never used as source verification or acceptance.
The protected-main workflow is disabled until independent review + allocation.
"""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import selectors
import shutil
import signal
import subprocess
import tempfile
import time

REPOSITORY = "coopersully/personal-os"
MERGE = "0e196badccff61ea9ff57a4e3a601f694dff7645"
PARENTS = ["4dea3fb07bf4aeaba09b805c6de860fef0776a0d", "9d1736047763c2a8fb8411add65e52b13cb0bf62"]
# Pins adopted from the separately authorized metadata receipt; affected review still required.
ORIGINAL_TREE = "13fc8d9aef97c6e94a4064a79aa5127f5729f707"
NODE_IMAGE = "node:22.23.4-bookworm-slim@sha256:aaa4b5baf1ecff3b283486bb1f90405cdda225a3e6f79660d2c559fa510a7292"
IMAGE_COMPRESSED_BYTES = 79850365  # Registry manifest layer-byte sum; no layers fetched.
NODE_VERSION = "v22.23.4"
PATCH_SHA256 = "68dd7a4ac8b548107196ce2f39576ce673d7e2f7dc34bcd1d34d2ed26da7d94c"
SETUP_SECONDS = 600
OBSERVATION_SECONDS = 120
OUTPUT_LIMIT = 4 * 1024 * 1024
STORAGE_LIMIT = 6 * 1024**3
INPUT_HASHES = {
    "pnpm-lock.yaml": "2ddfe7bdbe9a9f1bf68c4829fd4fe78d813b61e6b5947172c840e9494de16b8c",
    "package.json": "b70d3ac9f276f3a12a2c6c5d676800f8e08cb0d01fe93ab3e16ca5184d1dc37f",
    "vitest.config.ts": "4a61a46c4f0d9336ccd55b02e3d8d9eca6a6280d602fe065e44c1301ab8e4753",
    "vitest.setup.ts": "4a75313043739587339c270debba195422c520bb08b1ca61a44cdb99b4fcfd95",
    "apps/web/src/app.test.tsx": "c201d8a75ea1a704e22a04c43af0b935ad018a0f2be51d7c73585ad0b245236f",
}
SELECTOR = "shows pending mutations, desktop pinning, redirects, and page-level alternatives$"
PHASES = {"query", "prior_setup", "prior_recovery", "prior_recovery_failure", "prior_unmount", "fresh_setup",
          "empty_assertion_pass", "empty_assertion_failure", "composite_finished", "dropped"}
CONTAINERS = set()
ROOT = None
DISK_FREE_START = None


class Stop(RuntimeError):
    def __init__(self, reason, exit_code=None):
        self.reason = reason
        self.exit_code = exit_code
        super().__init__(reason)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def clean_env():
    # Deliberately no inherited tokens, proxy settings, Node options, or Docker overrides.
    return {"PATH": "/usr/local/bin:/usr/bin:/bin", "LANG": "C.UTF-8",
            "GIT_CONFIG_GLOBAL": "/dev/null", "GIT_CONFIG_SYSTEM": "/dev/null",
            "GIT_TERMINAL_PROMPT": "0"}


def storage_bytes():
    total = 0
    count = 0
    scan_deadline = time.monotonic() + 2
    for folder, dirs, files in os.walk(ROOT, followlinks=False):
        count += len(files) + len(dirs)
        if count > 250000 or time.monotonic() > scan_deadline:
            raise Stop("storage_scan_cap")
        for name in files:
            total += (Path(folder) / name).lstat().st_size
            if total > STORAGE_LIMIT:
                return total
    return total


def run(argv, deadline, env=None, collect=None):
    """Bound output before allocation; no shell or raw child output in host logs/artifacts."""
    output = bytearray()
    proc = subprocess.Popen(argv, env=env or clean_env(), stdin=subprocess.DEVNULL,
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                            start_new_session=True)
    selector = selectors.DefaultSelector()
    selector.register(proc.stdout, selectors.EVENT_READ)
    reason = None
    next_storage_check = 0.0
    try:
        while selector.get_map():
            now = time.monotonic()
            if now >= deadline:
                reason = "deadline"
                break
            if now >= next_storage_check:
                if storage_bytes() > STORAGE_LIMIT or DISK_FREE_START - shutil.disk_usage(ROOT).free > 8 * 1024**3:
                    reason = "storage_cap"
                    break
                next_storage_check = now + 1
            for key, _ in selector.select(min(0.2, max(0, deadline - now))):
                chunk = os.read(key.fd, 65536)
                if not chunk:
                    selector.unregister(key.fileobj)
                    continue
                if len(output) + len(chunk) > OUTPUT_LIMIT:
                    reason = "output_cap"
                    break
                output.extend(chunk)
            if reason:
                break
        if not reason:
            # Observe exit without reaping: reserve this PID until group cleanup, so a
            # reused numeric PID cannot target an unrelated process group.
            while os.waitid(os.P_PID, proc.pid, os.WEXITED | os.WNOWAIT | os.WNOHANG) is None:
                if time.monotonic() >= deadline:
                    reason = "deadline"
                    break
                time.sleep(0.02)
    except subprocess.TimeoutExpired:
        reason = "deadline"
    finally:
        # Kill descendants even if their parent exited. Container is removed separately.
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        proc.wait(timeout=5)
        selector.close()
        proc.stdout.close()
    if collect is not None:
        collect.extend(output)
    if reason:
        raise Stop(reason, proc.returncode)
    if proc.returncode:
        raise Stop("child_failed", proc.returncode)
    return bytes(output)


def docker(name, tree, tools, store, network, command):
    CONTAINERS.add(name)
    # The socket is used only by the trusted host harness, never mounted in a child.
    caches = [] if network != "none" else [
        "--tmpfs", "/work/node_modules/.vite:rw,nosuid,nodev,size=128m,mode=1777",
        "--tmpfs", "/work/node_modules/.vite-temp:rw,nosuid,nodev,size=32m,mode=1777"]
    return ["docker", "run", "--platform=linux/amd64", "--name", name, "--rm", "--init",
            "--network", network, "--read-only", "--cap-drop=ALL",
            "--security-opt=no-new-privileges", "--pids-limit=256", "--memory=4g",
            "--cpus=2", "--ulimit", "nofile=1024:1024", "--ulimit", "fsize=268435456:268435456",
            "--user", f"{os.getuid()}:{os.getgid()}",
            "--tmpfs", "/tmp:rw,nosuid,nodev,size=512m,mode=1777",
            "--mount", f"type=bind,source={tree},target=/work" + (",readonly" if network == "none" else ""),
            "--mount", f"type=bind,source={tools},target=/tools" + (",readonly" if network == "none" else ""),
            "--mount", f"type=bind,source={store},target=/store" + (",readonly" if network == "none" else ""),
            *caches,
            "--workdir", "/work", "--env", "HOME=/tmp", "--env", "COREPACK_HOME=/tools/corepack",
            "--env", "COREPACK_ENABLE_NETWORK=" + ("0" if network == "none" else "1"),
            "--env", "COREPACK_DEFAULT_TO_LATEST=0", "--env", "CI=1", NODE_IMAGE, *command]


def sanitized_events(raw):
    """Strict schema: never persist arbitrary child text, error strings or DOM."""
    events = []
    scalar_keys = {"phase", "renderer", "sequence", "legacyRoute", "canonicalRoute", "main", "recovery", "emptyText"}
    nested = {
        "queries": {"role", "reminder", "status", "fetchStatus", "ownRejection", "empty"},
        "calls": {"ordinal", "kindReminder", "pageLimit"},
        "settled": {"type", "ownRejection", "empty", "ownEmptyResponse"},
    }
    enums = {"phase": PHASES, "role": {"me", "connectors", "workspace", "lists", "projects"},
             "status": {"pending", "error", "success"}, "fetchStatus": {"idle", "fetching", "paused"},
             "type": {"fulfilled", "rejected"}}
    def value_ok(key, value):
        if key in enums:
            return type(value) is str and value in enums[key]
        return type(value) is bool or type(value) is int and 0 <= value <= 200
    for line in raw.splitlines():
        marker = b"PR366_OBSERVATION "
        if not line.startswith(marker):
            continue
        if len(line) > 32768 or len(events) >= 161:
            raise Stop("event_cap")
        item = json.loads(line[len(marker):])
        if not isinstance(item, dict) or not set(item) <= scalar_keys | nested.keys():
            raise Stop("event_schema")
        for key, value in item.items():
            if key in nested:
                if not isinstance(value, list) or len(value) > 16:
                    raise Stop("event_schema")
                for row in value:
                    if not isinstance(row, dict) or set(row) != nested[key] or not all(value_ok(k, v) for k, v in row.items()):
                        raise Stop("event_schema")
            elif not value_ok(key, value):
                raise Stop("event_schema")
        if item.get("phase") not in PHASES:
            raise Stop("event_schema")
        events.append(item)
    return events


def admit_single_dispatch(deadline):
    # The network reader is a bounded child, including DNS/redirect/body stalls.
    program = """
import json, os, urllib.request
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise RuntimeError("redirect_denied")
request = urllib.request.Request(
    "https://api.github.com/repos/coopersully/personal-os/actions/workflows/pr366-original-observation.yml/runs?event=workflow_dispatch&per_page=2",
    headers={"Authorization": "Bearer " + os.environ["GITHUB_TOKEN"],
             "Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"})
with urllib.request.build_opener(NoRedirect).open(request, timeout=10) as response:
    raw = response.read(262145)
    if len(raw) > 262144:
        raise RuntimeError("response_cap")
    print(raw.decode())
"""
    token = os.environ.get("GITHUB_TOKEN")
    if not token:
        raise Stop("readonly_authority_absent")
    env = clean_env()
    env["GITHUB_TOKEN"] = token
    raw = run([os.sys.executable, "-c", program], min(deadline, time.monotonic() + 15), env)
    data = json.loads(raw)
    runs = data.get("workflow_runs", [])
    if data.get("total_count") != 1 or len(runs) != 1 or str(runs[0]["id"]) != os.environ.get("GITHUB_RUN_ID") or runs[0]["run_attempt"] != 1:
        raise Stop("one_use_provider_record_not_exclusive")


def main():
    global ROOT, DISK_FREE_START
    started = time.monotonic()
    if os.sys.argv[1:]:
        raise Stop("no_inputs_allowed")
    if os.environ.get("GITHUB_REPOSITORY") != REPOSITORY or os.environ.get("GITHUB_REF") != "refs/heads/main":
        raise Stop("trusted_main_required")
    if os.environ.get("GITHUB_EVENT_NAME") != "workflow_dispatch" or os.environ.get("GITHUB_ACTOR") != "coopersully":
        raise Stop("fixed_dispatch_authority_required")
    if os.environ.get("PR366_REPOSITORY_PRIVATE") != "true" or os.environ.get("GITHUB_RUN_ATTEMPT") != "1":
        raise Stop("private_first_attempt_required")
    if not ORIGINAL_TREE or not re.fullmatch(r"[0-9a-f]{40}", ORIGINAL_TREE):
        raise Stop("original_tree_pin_pending")
    if not NODE_IMAGE or not re.fullmatch(r"node:22\.23\.4-bookworm-slim@sha256:[0-9a-f]{64}", NODE_IMAGE):
        raise Stop("runtime_image_pin_pending")
    if type(IMAGE_COMPRESSED_BYTES) is not int or not 0 < IMAGE_COMPRESSED_BYTES <= 512 * 1024**2:
        raise Stop("runtime_manifest_size_pin_pending")
    if os.uname().sysname != "Linux" or os.uname().machine != "x86_64" or os.getuid() == 0:
        raise Stop("admitted_linux_unprivileged_host_required")
    script = Path(__file__).resolve()
    trusted_head = subprocess.check_output(["git", "-C", str(script.parents[2]), "rev-parse", "HEAD"], env=clean_env(), timeout=5).decode().strip()
    if trusted_head != os.environ.get("GITHUB_SHA"):
        raise Stop("trusted_workflow_harness_revision_mismatch")
    patch = script.with_suffix(".patch")
    if digest(patch) != PATCH_SHA256:
        raise Stop("instrumentation_pin_mismatch")
    artifact = script.parents[2] / ".context/pr366-original-observation-artifact"
    if artifact.exists():
        raise Stop("prior_receipt_reconcile_no_repeat")
    artifact.mkdir(mode=0o700, parents=True)
    receipt = {"status": "INCOMPLETE", "merge": MERGE, "tree": ORIGINAL_TREE,
               "parents": PARENTS, "nodeImage": NODE_IMAGE, "patchSha256": PATCH_SHA256,
               "harnessSha256": digest(script), "trustedHarnessCommit": trusted_head,
               "providerRunId": os.environ.get("GITHUB_RUN_ID"), "providerAttempt": 1, "originalCause": "UNKNOWN", "AC04": "OPEN"}
    raw = bytearray()
    error = None
    # A single ephemeral job owns this fixed concurrency slot. No background service.
    with tempfile.TemporaryDirectory(prefix="pr366-observation-") as temporary:
        ROOT = Path(temporary)
        DISK_FREE_START = shutil.disk_usage(ROOT).free
        if DISK_FREE_START < 12 * 1024**3:
            raise Stop("disk_admission_failed")
        tree, tools, store = [ROOT / x for x in ("tree", "tools", "store")]
        for path in (tree, tools, store):
            path.mkdir(mode=0o700)
        deadline = started + SETUP_SECONDS
        try:
            admit_single_dispatch(deadline)
            env = clean_env()
            token = os.environ.get("GITHUB_TOKEN")
            if not token:
                raise Stop("readonly_fetch_authority_absent")
            env.update({"GIT_CONFIG_COUNT": "1", "GIT_CONFIG_KEY_0": "http.https://github.com/.extraheader",
                        "GIT_CONFIG_VALUE_0": "AUTHORIZATION: basic " + base64.b64encode(("x-access-token:" + token).encode()).decode()})
            run(["git", "init", str(tree)], deadline)
            run(["git", "-C", str(tree), "-c", "http.followRedirects=false", "fetch", "--depth=2",
                 "https://github.com/" + REPOSITORY + ".git", MERGE], deadline, env)
            # No branch/PR ref fallback. Exact missing object is a terminal setup failure.
            actual = run(["git", "-C", str(tree), "show", "-s", "--format=%H %T %P", MERGE], deadline).decode().strip().split()
            if actual != [MERGE, ORIGINAL_TREE, *PARENTS]:
                raise Stop("original_identity_mismatch")
            run(["git", "-C", str(tree), "fsck", "--no-dangling"], deadline)
            run(["git", "-C", str(tree), "-c", "core.hooksPath=/dev/null", "checkout", "--detach", MERGE], deadline)
            for name, expected in INPUT_HASHES.items():
                if (tree / name).is_symlink() or digest(tree / name) != expected:
                    raise Stop("original_input_mismatch")
            # Reject alternative package transports; no .pnpmfile or install lifecycle execution.
            lock = (tree / "pnpm-lock.yaml").read_text()
            if re.search(r"(?:git\+|git@|ssh:|http:)", lock) or any(not url.startswith("https://registry.npmjs.org/") for url in re.findall(r"https://[^\s'\"}]+", lock)):
                raise Stop("dependency_transport_outside_registry")
            run(["git", "-C", str(tree), "apply", "--unidiff-zero", "--check", str(patch)], deadline)
            run(["git", "-C", str(tree), "apply", "--unidiff-zero", str(patch)], deadline)
            changed = run(["git", "-C", str(tree), "diff", "--name-only"], deadline).decode().splitlines()
            if changed != ["apps/web/src/app.test.tsx"]:
                raise Stop("instrumentation_scope_mismatch")
            receipt["inputs"] = INPUT_HASHES
            receipt["instrumentedTestSha256"] = digest(tree / "apps/web/src/app.test.tsx")
            run(["docker", "pull", "--platform=linux/amd64", NODE_IMAGE], deadline)
            image_id = run(["docker", "image", "inspect", "--format={{.Id}}", NODE_IMAGE], deadline).decode().strip()
            if not re.fullmatch(r"sha256:[0-9a-f]{64}", image_id):
                raise Stop("image_identity_missing")
            receipt["imageId"] = image_id
            name = "pr366-setup-" + str(os.getpid())
            setup = 'test "$(node --version)" = "v22.23.4" && corepack prepare pnpm@11.1.2 --activate && test "$(corepack pnpm --version)" = "11.1.2" && corepack pnpm install --frozen-lockfile --ignore-scripts --ignore-pnpmfile --store-dir /store --registry=https://registry.npmjs.org'
            run(docker(name, tree, tools, store, "bridge", ["/bin/sh", "-ec", setup]), deadline)
            for path, expected in INPUT_HASHES.items():
                actual = digest(tree / path)
                if actual != (receipt["instrumentedTestSha256"] if path.endswith("app.test.tsx") else expected):
                    raise Stop("installed_input_changed")
            if digest(tree / "node_modules/.pnpm/lock.yaml") != INPUT_HASHES["pnpm-lock.yaml"]:
                raise Stop("installed_lock_changed")
            receipt["installedModulesManifestSha256"] = digest(tree / "node_modules/.modules.yaml")
            identity = run(docker("pr366-identity-" + str(os.getpid()), tree, tools, store, "none",
                                 ["/bin/sh", "-ec", "node --version; corepack pnpm --version; node -p 'process.platform+\"/\"+process.arch'; sha256sum /usr/local/bin/node"]), deadline).decode().splitlines()
            if len(identity) != 4 or identity[:3] != [NODE_VERSION, "11.1.2", "linux/x64"] or not re.fullmatch(r"[0-9a-f]{64}  /usr/local/bin/node", identity[3]):
                raise Stop("runtime_identity_mismatch")
            receipt["runtime"] = {"node": NODE_VERSION, "pnpm": "11.1.2", "nodeBinarySha256": identity[3].split()[0]}
            command = ["corepack", "pnpm", "exec", "vitest", "run", "apps/web/src/app.test.tsx", "-t", SELECTOR,
                       "--maxWorkers=1", "--fileParallelism=false", "--bail=1"]
            receipt["observationStarted"] = True
            run(docker("pr366-observe-" + str(os.getpid()), tree, tools, store, "none", command),
                time.monotonic() + OBSERVATION_SECONDS, collect=raw)
            receipt["status"] = "OBSERVATION_PASS_CAUSE_UNKNOWN"
        except Exception as exc:
            # Never serialize child output, exception text, paths, tokens or raw application rows.
            error = type(exc).__name__
            if isinstance(exc, Stop):
                receipt["stopReason"] = exc.reason
                receipt["childExitCode"] = exc.exit_code
            receipt["status"] = "OBSERVATION_OR_SETUP_STOP_UNKNOWN"
            receipt["failureClass"] = error
        finally:
            cleanup = True
            for name in sorted(CONTAINERS):
                try:
                    subprocess.run(["docker", "rm", "--force", name], env=clean_env(), stdin=subprocess.DEVNULL,
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10, check=False)
                    check = subprocess.run(["docker", "ps", "--all", "--format={{.Names}}", "--filter", "name=" + name], env=clean_env(),
                                           stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=5)
                    cleanup &= check.returncode == 0 and name.encode() not in check.stdout.splitlines()
                except (OSError, subprocess.TimeoutExpired):
                    cleanup = False
            receipt["ownedContainersAbsent"] = cleanup
            receipt["rawOutputSha256"] = hashlib.sha256(raw).hexdigest()
            receipt["rawOutputBytes"] = len(raw)
            try:
                events = sanitized_events(raw)
                (artifact / "events.json").write_text(json.dumps(events))
                receipt["eventsSha256"] = digest(artifact / "events.json")
                phases = {e["phase"] for e in events}
                receipt["traceComplete"] = {"prior_setup", "prior_recovery", "prior_unmount", "fresh_setup"} <= phases and bool({"composite_finished", "empty_assertion_failure"} & phases) and "dropped" not in phases
            except Exception:
                receipt["traceComplete"] = False
            if not receipt["traceComplete"] or not cleanup:
                receipt["status"] = "INCOMPLETE_UNKNOWN"
    receipt["ownedTemporaryTreeAbsent"] = not ROOT.exists()
    (artifact / "receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")
    print(json.dumps({"status": receipt["status"], "AC04": "OPEN", "originalCause": "UNKNOWN"}))
    return 0 if receipt["status"] == "OBSERVATION_PASS_CAUSE_UNKNOWN" else 1


if __name__ == "__main__":
    # Metadata pins are not runtime proof. The workflow remains disabled pending affected review/allocation.
    try:
        code = main()
    except Exception as exc:
        print(json.dumps({"status": "PRECONDITION_OR_CLEANUP_STOP", "failureClass": type(exc).__name__,
                          "AC04": "OPEN", "originalCause": "UNKNOWN"}))
        code = 1
    raise SystemExit(code)
