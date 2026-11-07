#!/usr/bin/env python3
"""Fixed PR366 diagnostic capability. Preparation source; pending pins fail closed.

No command/ref/image/path overrides. Never used as source verification or acceptance.
The protected-main workflow is disabled until independent review + allocation.
"""
import hashlib
import io
import gzip
import stat
import ipaddress
from urllib.parse import urlsplit
import json
import os
from pathlib import Path
import re
import selectors
import shutil
import signal
import subprocess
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
SETUP_TITLE = "PR366 isolated setup validation"
OBSERVATION_TITLE = "PR366 original observation"
SELECTOR = "shows pending mutations, desktop pinning, redirects, and page-level alternatives$"
PHASES = {"query", "prior_setup", "prior_recovery", "prior_recovery_failure", "prior_unmount", "fresh_setup",
          "empty_assertion_pass", "empty_assertion_failure", "composite_finished", "dropped"}
CONTAINERS = set()
CONTAINER_OWNER = None
ROOT = None
DISK_FREE_START = None
SETUP_OUTPUT_BYTES = 0
CURRENT_PHASE = "setup"


class Stop(RuntimeError):
    def __init__(self, reason, exit_code=None):
        self.reason = reason
        self.exit_code = exit_code
        super().__init__(reason)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def clean_env():
    # Deliberately no inherited tokens, proxy settings, Node options, or Docker overrides.
    environment = {"PATH": "/usr/local/bin:/usr/bin:/bin", "LANG": "C.UTF-8",
            "GIT_CONFIG_GLOBAL": "/dev/null", "GIT_CONFIG_SYSTEM": "/dev/null",
            "GIT_TERMINAL_PROMPT": "0"}
    if ROOT is not None:
        environment["DOCKER_CONFIG"] = str(ROOT / "docker-config")
    return environment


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
    global SETUP_OUTPUT_BYTES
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
                if CURRENT_PHASE == "setup":
                    SETUP_OUTPUT_BYTES += len(chunk)
                if len(output) + len(chunk) > OUTPUT_LIMIT or (CURRENT_PHASE == "setup" and SETUP_OUTPUT_BYTES > OUTPUT_LIMIT):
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
    if not CONTAINER_OWNER or not re.fullmatch(r"[0-9a-f]{32}", CONTAINER_OWNER):
        raise Stop("container_owner_identity_absent")
    CONTAINERS.add(name)
    # The socket is used only by the trusted host harness, never mounted in a child.
    caches = [] if network != "none" else [
        "--tmpfs", "/work/node_modules/.vite:rw,nosuid,nodev,size=128m,mode=1777",
        "--tmpfs", "/work/node_modules/.vite-temp:rw,nosuid,nodev,size=32m,mode=1777"]
    return ["docker", "run", "--platform=linux/amd64", "--name", name, "--label", "nohmi.pr366.owner=" + CONTAINER_OWNER, "--rm", "--init",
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


def admit_single_dispatch(deadline, setup_only):
    # The network reader is a bounded child, including DNS/redirect/body stalls.
    program = """
import json, os, urllib.request
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise RuntimeError("redirect_denied")
request = urllib.request.Request(
    "https://api.github.com/repos/coopersully/personal-os/actions/workflows/pr366-original-observation.yml/runs?event=workflow_dispatch&per_page=3",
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
    expected = SETUP_TITLE if setup_only else OBSERVATION_TITLE
    own = [r for r in runs if r.get("display_title") == expected]
    if data.get("total_count") != len(runs) or len(runs) > 2 or len(own) != 1 or str(own[0]["id"]) != os.environ.get("GITHUB_RUN_ID") or own[0]["run_attempt"] != 1:
        raise Stop("one_use_provider_record_not_exclusive")
    if setup_only:
        if len(runs) != 1:
            raise Stop("setup_validation_not_first_record")
    else:
        setup = [r for r in runs if r.get("display_title") == SETUP_TITLE]
        if len(runs) != 2 or len(setup) != 1 or setup[0].get("conclusion") != "success" or setup[0].get("run_attempt") != 1:
            raise Stop("accepted_setup_record_absent")


# Reviewed source contracts only; these do not create a network/namespace or execute assets.
PNPM_ARCHIVE_SHA512 = None
PNPM_INSTALLER_SHA256 = None
PNPM_PROVENANCE_SHA256 = None
NODE_CONFIG_SHA256 = "8700da48cc6592503feabf399d242414f932197c3b44f43970d2cbc5671e06b0"
NODE_LAYER_COMPRESSED = {
    "dd051e1b8c92ff101fa3071ab97ea4924885942f15644e01c3dc095764e863e3": 28247982,
    "3c5f479ca65a7b3147df7d9724ac331de960e91ea4034826b7a5c3f9eed57934": 3310,
    "5d0c6c5710f1cdc2a30a47c236d5a75ab16d2785fc0aed022b46273ffafd13c6": 49885577,
    "1b7992cf5ea802ac4b2bcb787738f6040d742e27f6d10e1395bee16b0a3c6d03": 1713048,
    "ff2c4258f9cf850b921ff6d790c9a52585dca4811afdb2b78f92be33696d8b5d": 448,
}
ACCEPTED_INGRESS_IPV4_BYTES = 1610612736
ACCEPTED_EGRESS_IPV4_BYTES = 67108864


def require_pnpm_trust_anchor():
    anchors = [(PNPM_ARCHIVE_SHA512, 128), (PNPM_INSTALLER_SHA256, 64),
               (PNPM_PROVENANCE_SHA256, 64)]
    if any(type(value) is not str or not re.fullmatch("[0-9a-f]{" + str(size) + "}", value) for value, size in anchors):
        raise Stop("pnpm_preaccepted_provenance_unresolved")


def validate_pnpm_asset(archive, installer, provenance):
    require_pnpm_trust_anchor()  # No registry response can authorize its own executable.
    if type(archive) is not bytes or len(archive) > 64 * 1024**2 or hashlib.sha512(archive).hexdigest() != PNPM_ARCHIVE_SHA512:
        raise Stop("pnpm_archive_identity_mismatch")
    if type(installer) is not bytes or len(installer) > 32 * 1024**2 or hashlib.sha256(installer).hexdigest() != PNPM_INSTALLER_SHA256:
        raise Stop("pnpm_installer_identity_mismatch")
    if type(provenance) is not bytes or len(provenance) > 65536 or hashlib.sha256(provenance).hexdigest() != PNPM_PROVENANCE_SHA256:
        raise Stop("pnpm_independent_provenance_mismatch")
    record = strict_json(provenance)
    expected = {"name": "pnpm", "version": "11.1.2", "archiveSha512": PNPM_ARCHIVE_SHA512,
                "installerSha256": PNPM_INSTALLER_SHA256, "approval": "independently-preaccepted"}
    if record != expected:
        raise Stop("pnpm_provenance_binding_mismatch")
    return True


def registry_blob_delegation(location, blob_sha256, _origin_headers):
    # Pure proposed delegation policy, not a request or an observed CDN route.
    if type(location) is not str or type(blob_sha256) is not str or len(location) > 16384 or any(ord(c) < 32 or ord(c) == 127 for c in location) or not re.fullmatch(r"[0-9a-f]{64}", blob_sha256):
        raise Stop("cdn_delegation_invalid")
    try:
        target = urlsplit(location)
        host = target.hostname
        if target.scheme != "https" or not host or target.username is not None or target.password is not None or target.port not in {None, 443} or target.fragment:
            raise Stop("cdn_origin_invalid")
    except ValueError:
        raise Stop("cdn_origin_invalid") from None
    allowed = host == "production.cloudflare.docker.com" or re.fullmatch(r"docker-images-prod\.[0-9a-f]{32}\.r2\.cloudflarestorage\.com", host)
    expected = "/registry-v2/docker/registry/v2/blobs/sha256/" + blob_sha256[:2] + "/" + blob_sha256 + "/data"
    if not allowed or target.path != expected:
        raise Stop("cdn_host_or_blob_binding_invalid")
    # Construct afresh; never forward Authorization, cookies or proxy credentials.
    return location, {"Accept": "application/octet-stream"}


def fixed_public_ipv4(addresses):
    if type(addresses) is not list or not 1 <= len(addresses) <= 8:
        raise Stop("destination_addresses_invalid")
    parsed = []
    for address in addresses:
        if type(address) is not str:
            raise Stop("destination_address_invalid")
        try:
            value = ipaddress.ip_address(address)
        except ValueError:
            raise Stop("destination_address_invalid") from None
        if value.version != 4 or not value.is_global or value.is_multicast or value.is_reserved:
            raise Stop("destination_not_global_ipv4")
        parsed.append(str(value))
    return parsed[0]  # Future TLS must use this address + original hostname; no re-resolution.


class AcceptedPacketLedger:
    """Pure accepted-IPv4 packet ledger model, NOT kernel enforcement/attestation."""
    def __init__(self):
        self.ingress = self.egress = 0
        self.closed = False

    def advance(self, ingress, egress):
        if self.closed or type(ingress) is not int or type(egress) is not int or ingress < self.ingress or egress < self.egress:
            raise Stop("packet_ledger_reset_or_invalid")
        if ingress > ACCEPTED_INGRESS_IPV4_BYTES or egress > ACCEPTED_EGRESS_IPV4_BYTES:
            raise Stop("accepted_packet_budget_exceeded")
        self.ingress, self.egress = ingress, egress
        return ingress + egress

    def close(self):
        self.closed = True


def frozen_asset_path(method, path, allowlist):
    if method != "GET" or type(path) is not str or any(c in path for c in ["%", "?", "#", "\\", "\0"]) or not path.startswith("/") or path.startswith("//") or any(p in {"", ".", ".."} for p in path[1:].split("/")) or path not in allowlist:
        raise Stop("asset_server_route_denied")
    return allowlist[path]  # Immutable descriptor, never a free filesystem path or upstream URL.


def strict_json(raw):
    def unique(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise Stop("duplicate_json_key")
            result[key] = value
        return result
    return json.loads(raw, object_pairs_hook=unique)


def archive_path(name, directory=False):
    if type(name) is not str or not name or len(name.encode("utf-8")) > 4096 or any(ord(c) < 32 or ord(c) >= 127 for c in name) or "\\" in name or name.startswith("/"):
        raise Stop("archive_name_invalid")
    if name.startswith("./"):
        name = name[2:]
    if directory and name.endswith("/"):
        name = name[:-1]
    parts = name.split("/")
    if not name or len(parts) > 32 or any(p in {"", ".", ".."} for p in parts):
        raise Stop("archive_path_escape_or_depth")
    return name


def _tar_field(raw):
    value = raw.rstrip(b"\0")
    if b"\0" in value:
        raise Stop("archive_embedded_nul")
    try:
        return value.decode("ascii")
    except UnicodeError:
        raise Stop("archive_non_ascii_metadata") from None


def _tar_octal(raw):
    value = raw.strip(b"\0 ")
    if not re.fullmatch(b"[0-7]+", value):
        raise Stop("archive_numeric_encoding_unsupported")
    return int(value, 8)


def read_exact(stream, amount):
    result = bytearray()
    while len(result) < amount:
        block = stream.read(min(65536, amount - len(result)))
        if not block:
            raise Stop("archive_truncated")
        result.extend(block)
    return bytes(result)


class NoFollowOwnedRoot:
    """Only new regular files/private directories; no chmod/chown/link/extractall."""
    def __init__(self, root):
        self.fd = os.open(root, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            info = os.fstat(self.fd)
            if info.st_uid != os.getuid() or not stat.S_ISDIR(info.st_mode) or info.st_mode & 0o022 or os.listdir(self.fd):
                raise Stop("archive_root_not_private_empty_owned")
        except BaseException:
            os.close(self.fd)
            raise

    def close(self):
        fd, self.fd = self.fd, None
        if fd is not None:
            os.close(fd)

    def _parent(self, name):
        if self.fd is None:
            raise Stop("archive_root_closed")
        parts = archive_path(name).split("/")
        fd = os.dup(self.fd)
        try:
            for component in parts[:-1]:
                try:
                    os.mkdir(component, mode=0o700, dir_fd=fd)
                except FileExistsError:
                    pass
                new_fd = os.open(component, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=fd)
                os.close(fd)
                fd = new_fd
            return fd, parts[-1]
        except BaseException:
            os.close(fd)
            raise

    def open_sink(self, name, maximum):
        return OwnedArchiveSink(self, name, maximum)

    def write_new(self, name, chunks, maximum):
        sink = self.open_sink(name, maximum)
        try:
            for chunk in chunks:
                sink.write(chunk)
            return sink.size
        finally:
            sink.close()


class OwnedArchiveSink:
    def __init__(self, root, name, maximum):
        if not isinstance(root, NoFollowOwnedRoot) or type(maximum) is not int or maximum < 0:
            raise Stop("archive_sink_root_or_limit_invalid")
        parent, leaf = root._parent(name)
        try:
            fd = os.open(leaf, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600, dir_fd=parent)
        finally:
            os.close(parent)
        self.fd, self.maximum, self.size = fd, maximum, 0
        try:
            info = os.fstat(fd)
            if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or info.st_uid != os.getuid():
                raise Stop("archive_sink_not_owned_new_regular")
        except BaseException:
            os.close(fd)
            raise

    def write(self, block):
        if self.fd is None:
            raise Stop("archive_sink_closed")
        if self.size + len(block) > self.maximum:
            raise Stop("archive_sink_cap")
        pending = memoryview(block)
        while pending:
            count = os.write(self.fd, pending)
            if count <= 0:
                raise Stop("archive_short_write")
            self.size += count
            pending = pending[count:]
        return len(block)

    def close(self):
        fd, self.fd = self.fd, None
        if fd is not None:
            os.close(fd)


def scan_ustar(stream, *, kind, max_member, max_expanded, max_members, on_file=None):
    """USTAR only. Image layers are opaque: never extract their members onto host."""
    if any(type(value) is not int for value in [max_member, max_expanded, max_members]) or not 0 <= max_member <= 256 * 1024**2 or not 0 <= max_expanded <= 1024**3 or not 1 <= max_members <= 250000:
        raise Stop("archive_limits_invalid")
    if kind not in {"host", "image"} or (kind == "image" and on_file is not None):
        raise Stop("archive_mode_invalid")
    names, links, regular = set(), set(), set()
    count = expanded = name_bytes = 0
    while True:
        header = read_exact(stream, 512)
        if header == b"\0" * 512:
            if read_exact(stream, 512) != b"\0" * 512:
                raise Stop("archive_end_marker_invalid")
            trailing = 0
            while True:
                block = stream.read(65536)
                if not block:
                    break
                trailing += len(block)
                if trailing > 1024**2 or any(block):
                    raise Stop("archive_trailing_data")
            if trailing % 512:
                raise Stop("archive_trailing_alignment")
            return {"members": count, "expanded": expanded}
        if header[257:263] != b"ustar\0" or header[263:265] != b"00" or any(header[500:512]):
            raise Stop("archive_header_format_unsupported")
        if _tar_octal(header[148:156]) != sum(header[:148]) + 8 * 32 + sum(header[156:]):
            raise Stop("archive_checksum_mismatch")
        member_type = header[156:157]
        if member_type not in {b"0", b"\0", b"5", b"1", b"2"}:
            # No PAX/globalPAX/GNU longname/longlink/sparse/devices/FIFO metadata.
            raise Stop("archive_member_type_unsupported")
        raw_name = _tar_field(header[:100])
        prefix = _tar_field(header[345:500])
        name = archive_path((prefix + "/" if prefix else "") + raw_name, member_type == b"5")
        count += 1
        name_bytes += len(name)
        if count > max_members or name_bytes > 16 * 1024**2 or name in names:
            raise Stop("archive_duplicate_or_count_cap")
        if any("/".join(name.split("/")[:i]) in links for i in range(1, len(name.split("/")))):
            raise Stop("archive_link_ancestor")
        names.add(name)
        size = _tar_octal(header[124:136])
        mode = _tar_octal(header[100:108])
        _tar_octal(header[108:116]); _tar_octal(header[116:124]); _tar_octal(header[136:148])
        if mode > 0o7777 or size > max_member or expanded + size > max_expanded:
            raise Stop("archive_member_or_total_cap")
        expanded += size
        whiteout = any(p.startswith(".wh.") for p in name.split("/"))
        if kind == "host" and (member_type in {b"1", b"2"} or whiteout):
            raise Stop("archive_host_link_or_whiteout")
        if member_type in {b"1", b"2"}:
            target = archive_path(_tar_field(header[157:257]))
            if size or (member_type == b"1" and target not in regular):
                raise Stop("archive_link_target_unsupported")
            # Conservative: only traversal-free relative links; no absolute targets.
            links.add(name)
        elif member_type == b"5":
            if size:
                raise Stop("archive_directory_payload")
        else:
            if whiteout and (size or not name.split("/")[-1].startswith(".wh.") or name.split("/")[-1] == ".wh."):
                raise Stop("archive_whiteout_invalid")
            remaining = size
            def chunks():
                nonlocal remaining
                while remaining:
                    block = read_exact(stream, min(65536, remaining))
                    remaining -= len(block)
                    yield block
            if kind == "host" and on_file is not None:
                on_file(name, chunks(), size)
            else:
                for _ in chunks():
                    pass
            if remaining:
                raise Stop("archive_consumer_incomplete")
            if not whiteout:
                regular.add(name)
        if size and member_type not in {b"0", b"\0"}:
            raise Stop("archive_nonfile_payload")
        padding = (-size) % 512
        if padding and any(read_exact(stream, padding)):
            raise Stop("archive_nonzero_padding")


class LayerExpansionBudget:
    def __init__(self, maximum=1024**3):
        if type(maximum) is not int or not 0 < maximum <= 1024**3:
            raise Stop("layer_global_budget_invalid")
        self.maximum, self.used = maximum, 0

    def consume(self, count):
        if type(count) is not int or count < 0 or self.used + count > self.maximum:
            raise Stop("layer_global_expansion_cap")
        self.used += count  # Failed layers consume budget too; no refund/retry/reset.


def verified_image_layer(blob, expected_compressed_sha256, expected_diff_id, sink, budget, *, max_expanded=1024**3):
    if not isinstance(budget, LayerExpansionBudget):
        raise Stop("layer_global_budget_absent")
    if not isinstance(sink, OwnedArchiveSink):
        raise Stop("layer_sink_not_nofollow_owned")
    if type(blob) is not bytes or len(blob) > 64 * 1024**2 or expected_compressed_sha256 not in NODE_LAYER_COMPRESSED or len(blob) != NODE_LAYER_COMPRESSED[expected_compressed_sha256] or hashlib.sha256(blob).hexdigest() != expected_compressed_sha256:
        raise Stop("layer_compressed_identity_mismatch")
    if not re.fullmatch(r"sha256:[0-9a-f]{64}", expected_diff_id):
        raise Stop("layer_diff_id_invalid")
    class Expanded:
        size = 0
        sha = None
        def __init__(self, inner):
            self.inner = inner
            self.sha = hashlib.sha256()
        def read(self, amount):
            block = self.inner.read(min(amount, max_expanded - self.size + 1))
            self.size += len(block)
            if self.size > max_expanded:
                raise Stop("layer_expansion_cap")
            budget.consume(len(block))
            self.sha.update(block)
            sink.write(block)  # Caller must supply a new no-follow owned fixed asset file.
            return block
    try:
        with gzip.GzipFile(fileobj=io.BytesIO(blob), mode="rb") as compressed:
            stream = Expanded(compressed)
            result = scan_ustar(stream, kind="image", max_member=256 * 1024**2,
                                max_expanded=max_expanded, max_members=250000)
            if "sha256:" + stream.sha.hexdigest() != expected_diff_id:
                raise Stop("layer_diff_id_mismatch")
            return result | {"diffID": expected_diff_id, "tarBytes": stream.size}
    except (OSError, EOFError):
        raise Stop("layer_compression_invalid") from None


def docker_load_manifest(config_bytes, expected_config_sha256, layer_diff_ids):
    if type(config_bytes) is not bytes or expected_config_sha256 != NODE_CONFIG_SHA256 or len(config_bytes) > 1024**2 or hashlib.sha256(config_bytes).hexdigest() != expected_config_sha256 or not re.fullmatch(r"[0-9a-f]{64}", expected_config_sha256):
        raise Stop("image_config_identity_mismatch")
    config = strict_json(config_bytes)
    if not isinstance(config, dict) or not isinstance(config.get("rootfs"), dict) or config["rootfs"].get("type") != "layers" or config["rootfs"].get("diff_ids") != layer_diff_ids or not 1 <= len(layer_diff_ids) <= 16 or any(not isinstance(d, str) or not re.fullmatch(r"sha256:[0-9a-f]{64}", d) for d in layer_diff_ids):
        raise Stop("image_layer_order_mismatch")
    # No RepoTags key at all; fixed paths are derived only from verified immutable IDs.
    return [{"Config": expected_config_sha256 + ".json",
             "Layers": ["layers/" + d.removeprefix("sha256:") + ".tar" for d in layer_diff_ids]}]


def validate_import_contract(manifest, config_sha256, layer_diff_ids, daemon_image_id):
    if type(config_sha256) is not str or config_sha256 != NODE_CONFIG_SHA256 or not re.fullmatch(r"[0-9a-f]{64}", config_sha256) or type(layer_diff_ids) is not list or not 1 <= len(layer_diff_ids) <= 16 or any(type(d) is not str or not re.fullmatch(r"sha256:[0-9a-f]{64}", d) for d in layer_diff_ids):
        raise Stop("image_import_descriptor_invalid")
    expected = [{"Config": config_sha256 + ".json", "Layers": ["layers/" + d.removeprefix("sha256:") + ".tar" for d in layer_diff_ids]}]
    if manifest != expected or type(manifest) is not list or any(set(row) != {"Config", "Layers"} for row in manifest) or daemon_image_id != "sha256:" + config_sha256:
        raise Stop("image_import_tags_or_identity_mismatch")
    return True


def cleanup_owned_containers():
    cleanup = True
    for name in sorted(CONTAINERS):
        try:
            owner = subprocess.run(["docker", "inspect", "--format={{.Id}} {{index .Config.Labels \"nohmi.pr366.owner\"}}", name], env=clean_env(),
                                   stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=5)
            if owner.returncode == 0:
                identity = owner.stdout.decode("ascii").split()
                if len(identity) != 2 or not re.fullmatch(r"[0-9a-f]{64}", identity[0]) or not re.fullmatch(r"[0-9a-f]{32}", identity[1]) or identity[1] != CONTAINER_OWNER:
                    cleanup = False  # Never remove a malformed or foreign identity.
                    continue
                container_id = identity[0]
                # Names can be reused after inspection. This full ID cannot retarget a replacement.
                subprocess.run(["docker", "rm", "--force", container_id], env=clean_env(), stdin=subprocess.DEVNULL,
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10, check=False)
                by_id = subprocess.run(["docker", "ps", "--all", "--no-trunc", "--format={{.ID}}", "--filter", "id=" + container_id], env=clean_env(),
                                       stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=5)
                cleanup &= by_id.returncode == 0 and not by_id.stdout.strip()
            check = subprocess.run(["docker", "ps", "--all", "--format={{.Names}}", "--filter", "name=" + name], env=clean_env(),
                                   stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=5)
            cleanup &= check.returncode == 0 and name.encode() not in check.stdout.splitlines()
        except (OSError, UnicodeError, subprocess.TimeoutExpired):
            cleanup = False
    return cleanup


def main():
    global ROOT, DISK_FREE_START, SETUP_OUTPUT_BYTES, CURRENT_PHASE, CONTAINER_OWNER
    SETUP_OUTPUT_BYTES = 0
    CURRENT_PHASE = "setup"
    started = time.monotonic()
    setup_only = os.sys.argv[1:] == ["--setup-validation"]
    if os.sys.argv[1:] and not setup_only:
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
    require_pnpm_trust_anchor()
    # No fallback to the old Docker pull / Corepack / unrestricted bridge installer.
    # Kernel-quota acquisition and offline materialization are not implemented/admitted.
    raise Stop("stage_b_runtime_orchestrator_not_implemented")


def offline_guard_suite():
    """Explicit future offline allocation only. No imports execute this function."""
    import contextlib
    import types
    import unittest
    from unittest import mock

    # The suite uses fake processes/network only. No child survives this hard deadline.
    signal.signal(signal.SIGALRM, lambda *_: os._exit(124))
    signal.setitimer(signal.ITIMER_REAL, 25)
    class CappedText:
        used = 0
        def __init__(self, stream):
            self.stream = stream
        def write(self, value):
            size = len(value.encode("utf-8"))
            if CappedText.used + size > 1024 * 1024:
                os._exit(125)
            CappedText.used += size
            return self.stream.write(value)
        def flush(self):
            self.stream.flush()
    os.sys.stdout = CappedText(os.sys.stdout)
    os.sys.stderr = CappedText(os.sys.stderr)
    namespace = globals()

    class Guards(unittest.TestCase):
        @staticmethod
        def tar_fixture(entries):
            import tarfile
            result = bytearray()
            for name, payload, member_type, link in entries:
                item = tarfile.TarInfo(name)
                item.type, item.size, item.linkname = member_type, len(payload), link
                result.extend(item.tobuf(format=tarfile.USTAR_FORMAT))
                result.extend(payload)
                result.extend(b"\0" * ((-len(payload)) % 512))
            result.extend(b"\0" * 1024)
            return bytes(result)

        def test_pnpm_requires_independently_preaccepted_archive_and_installer(self):
            with mock.patch.dict(namespace, {"PNPM_ARCHIVE_SHA512": None}):
                with self.assertRaises(Stop) as caught:
                    validate_pnpm_asset(b"synthetic", b"synthetic", b"{}")
                self.assertEqual(caught.exception.reason, "pnpm_preaccepted_provenance_unresolved")
            archive, installer = b"synthetic-package-archive", b"synthetic-installer"
            archive_sha, installer_sha = hashlib.sha512(archive).hexdigest(), hashlib.sha256(installer).hexdigest()
            record = {"name": "pnpm", "version": "11.1.2", "archiveSha512": archive_sha,
                      "installerSha256": installer_sha, "approval": "independently-preaccepted"}
            provenance = json.dumps(record).encode()
            with mock.patch.dict(namespace, {"PNPM_ARCHIVE_SHA512": archive_sha, "PNPM_INSTALLER_SHA256": installer_sha,
                                            "PNPM_PROVENANCE_SHA256": hashlib.sha256(provenance).hexdigest()}):
                self.assertTrue(validate_pnpm_asset(archive, installer, provenance))
                for bad in [(b"changed", installer, provenance), (archive, b"changed", provenance), (archive, installer, b"{}")]:
                    with self.subTest(input=bad), self.assertRaises(Stop):
                        validate_pnpm_asset(*bad)
            with self.assertRaises(Stop):
                strict_json(b'{"name":"pnpm","name":"other"}')

        def test_archive_rejects_escape_metadata_links_and_whiteouts(self):
            valid = self.tar_fixture([("package/bin/pnpm.cjs", b"synthetic", b"0", "")])
            written = []
            scan_ustar(io.BytesIO(valid), kind="host", max_member=64, max_expanded=64, max_members=4,
                       on_file=lambda name, chunks, size: written.append((name, b"".join(chunks), size)))
            self.assertEqual(written, [("package/bin/pnpm.cjs", b"synthetic", 9)])
            cases = [(name, b"", b"0", "") for name in ["/escape", "../escape", "a/../escape", "a\\escape", ".wh.escape", "a\0hidden"]]
            cases += [("package/entry", b"", kind, "target") for kind in [b"1", b"2", b"x", b"g", b"L", b"K", b"S", b"3", b"4", b"6"]]
            for entry in cases:
                with self.subTest(entry=entry), mock.patch("os.open") as opened, self.assertRaises(Stop):
                    scan_ustar(io.BytesIO(self.tar_fixture([entry])), kind="host", max_member=64, max_expanded=64, max_members=4)
                opened.assert_not_called()

        def test_archive_limits_duplicates_truncation_and_link_ancestry(self):
            item = ("file", b"payload", b"0", "")
            valid = self.tar_fixture([item])
            bad = [valid[:-1025], valid[:300], valid + b"not-zero",
                   self.tar_fixture([item, item]), self.tar_fixture([("/".join(["x"] * 33), b"", b"0", "")])]
            for data in bad:
                with self.subTest(size=len(data)), self.assertRaises(Stop):
                    scan_ustar(io.BytesIO(data), kind="host", max_member=64, max_expanded=64, max_members=4)
            for limits in [{"max_member": 6, "max_expanded": 64, "max_members": 4},
                           {"max_member": 64, "max_expanded": 6, "max_members": 4},
                           {"max_member": 64, "max_expanded": 64, "max_members": 0}]:
                with self.subTest(limits=limits), self.assertRaises(Stop):
                    scan_ustar(io.BytesIO(valid), kind="host", **limits)
            link_child = self.tar_fixture([("link", b"", b"2", "safe"), ("link/child", b"x", b"0", "")])
            with self.assertRaises(Stop):
                scan_ustar(io.BytesIO(link_child), kind="image", max_member=64, max_expanded=64, max_members=4)

        def test_owned_root_no_follow_and_exclusive_member_creation(self):
            directory = types.SimpleNamespace(st_uid=1001, st_mode=stat.S_IFDIR | 0o700, st_nlink=2)
            regular = types.SimpleNamespace(st_uid=1001, st_mode=stat.S_IFREG | 0o600, st_nlink=1)
            with mock.patch("os.open", side_effect=[10, 12, 13, 14]) as opened, mock.patch("os.fstat", side_effect=[directory, regular]), mock.patch("os.getuid", return_value=1001), mock.patch("os.listdir", return_value=[]), mock.patch("os.dup", return_value=11), mock.patch("os.mkdir"), mock.patch("os.close"), mock.patch("os.write", side_effect=lambda fd, block: len(block)) as write:
                root = NoFollowOwnedRoot("/synthetic-owned-root")
                self.assertEqual(root.write_new("package/bin/pnpm.cjs", [b"data"], 4), 4)
                root.close()
                self.assertTrue(all(call.args[1] & os.O_NOFOLLOW for call in opened.call_args_list))
                self.assertTrue(opened.call_args_list[-1].args[1] & os.O_EXCL)
                write.assert_called_once()
            with mock.patch("os.open", side_effect=[10, OSError("synthetic_symlink_swap")]), mock.patch("os.fstat", return_value=directory), mock.patch("os.getuid", return_value=1001), mock.patch("os.listdir", return_value=[]), mock.patch("os.dup", return_value=11), mock.patch("os.mkdir", side_effect=FileExistsError), mock.patch("os.close"), mock.patch("os.write") as write:
                root = NoFollowOwnedRoot("/synthetic-owned-root")
                with self.assertRaises(OSError):
                    root.write_new("replaced/file", [b"data"], 4)
                root.close()
                write.assert_not_called()

        def test_layer_digest_expansion_and_global_budget(self):
            tar = self.tar_fixture([("file", b"x", b"0", "")])
            compressed = gzip.compress(tar)
            def sink():
                value = object.__new__(OwnedArchiveSink)
                value.fd, value.maximum, value.size = 77, 8192, 0
                return value
            fixture_pins = {hashlib.sha256(compressed).hexdigest(): len(compressed), hashlib.sha256(compressed[:-8]).hexdigest(): len(compressed[:-8])}
            with mock.patch("os.write", side_effect=lambda fd, block: len(block)), mock.patch.dict(namespace, {"NODE_LAYER_COMPRESSED": fixture_pins}):
                result = verified_image_layer(compressed, hashlib.sha256(compressed).hexdigest(), "sha256:" + hashlib.sha256(tar).hexdigest(), sink(), LayerExpansionBudget(8192), max_expanded=8192)
                self.assertEqual(result["tarBytes"], len(tar))
                for blob, sha, diff, cap in [(compressed, "0" * 64, "sha256:" + "0" * 64, 8192),
                    (compressed, hashlib.sha256(compressed).hexdigest(), "sha256:" + "0" * 64, 8192),
                    (compressed, hashlib.sha256(compressed).hexdigest(), "sha256:" + hashlib.sha256(tar).hexdigest(), 1024),
                    (compressed[:-8], hashlib.sha256(compressed[:-8]).hexdigest(), "sha256:" + hashlib.sha256(tar).hexdigest(), 8192)]:
                    with self.subTest(cap=cap, blobBytes=len(blob)), self.assertRaises(Stop):
                        verified_image_layer(blob, sha, diff, sink(), LayerExpansionBudget(cap), max_expanded=cap)
                budget = LayerExpansionBudget(len(tar))
                verified_image_layer(compressed, hashlib.sha256(compressed).hexdigest(), "sha256:" + hashlib.sha256(tar).hexdigest(), sink(), budget, max_expanded=8192)
                with self.assertRaises(Stop):
                    verified_image_layer(compressed, hashlib.sha256(compressed).hexdigest(), "sha256:" + hashlib.sha256(tar).hexdigest(), sink(), budget, max_expanded=8192)

        def test_import_contract_has_no_tags_and_requires_config_identity(self):
            layers = ["sha256:" + "a" * 64]
            config = json.dumps({"rootfs": {"type": "layers", "diff_ids": layers}}).encode()
            sha = hashlib.sha256(config).hexdigest()
            with mock.patch.dict(namespace, {"NODE_CONFIG_SHA256": sha}):
                manifest = docker_load_manifest(config, sha, layers)
                self.assertNotIn("RepoTags", manifest[0])
                self.assertTrue(validate_import_contract(manifest, sha, layers, "sha256:" + sha))
                for bad in [manifest[0] | {"RepoTags": []}, manifest[0] | {"RepoTags": ["foreign:tag"]},
                            manifest[0] | {"Config": "../../foreign.json"}, manifest[0] | {"Layers": ["../../foreign.tar"]}]:
                    with self.subTest(bad=bad), self.assertRaises(Stop):
                        validate_import_contract([bad], sha, layers, "sha256:" + sha)
                with self.assertRaises(Stop):
                    validate_import_contract(manifest, sha, layers, "sha256:" + "b" * 64)
                with self.assertRaises(Stop):
                    docker_load_manifest(config, sha, ["sha256:" + "b" * 64])
        def test_cdn_delegation_drops_credentials_and_denies_ssrf(self):
            blob = "a" * 64
            path = "/registry-v2/docker/registry/v2/blobs/sha256/aa/" + blob + "/data"
            url = "https://production.cloudflare.docker.com" + path + "?synthetic_signature=not_a_secret"
            _, headers = registry_blob_delegation(url, blob, {"Authorization": "SYNTHETIC_TOKEN", "Cookie": "SYNTHETIC_COOKIE"})
            self.assertEqual(headers, {"Accept": "application/octet-stream"})
            for bad in [url.replace("https:", "http:"), url.replace("production.cloudflare.docker.com", "127.0.0.1"),
                        url.replace("production.cloudflare.docker.com", "foreign.invalid"),
                        url.replace("https://", "https://synthetic@"), url.replace("/data?", "/other?"), url + "#fragment"]:
                with self.subTest(bad=bad), self.assertRaises(Stop):
                    registry_blob_delegation(bad, blob, {})
            self.assertEqual(fixed_public_ipv4(["8.8.8.8"]), "8.8.8.8")
            for bad in [["127.0.0.1"], ["169.254.169.254"], ["10.0.0.1"], ["::1"], ["8.8.8.8", "10.0.0.1"]]:
                with self.subTest(bad=bad), self.assertRaises(Stop):
                    fixed_public_ipv4(bad)

        def test_packet_ledger_no_reset_and_asset_server_no_free_proxy(self):
            budget = AcceptedPacketLedger()
            self.assertEqual(budget.advance(10, 20), 30)
            for values in [(9, 20), (10, 19), (True, 20), (ACCEPTED_INGRESS_IPV4_BYTES + 1, 20), (10, ACCEPTED_EGRESS_IPV4_BYTES + 1)]:
                with self.subTest(values=values), self.assertRaises(Stop):
                    budget.advance(*values)
            budget.close()
            with self.assertRaises(Stop):
                budget.advance(10, 20)
            descriptor = {"sha256": "a" * 64}
            assets = {"/pnpm/asset.tgz": descriptor}
            self.assertIs(frozen_asset_path("GET", "/pnpm/asset.tgz", assets), descriptor)
            for method, path in [("POST", "/pnpm/asset.tgz"), ("CONNECT", "/pnpm/asset.tgz"),
                                 ("GET", "/pnpm/../asset.tgz"), ("GET", "/pnpm/%2e%2e/asset.tgz"),
                                 ("GET", "/pnpm/asset.tgz?token=synthetic"), ("GET", "https://foreign.invalid")]:
                with self.subTest(method=method, path=path), self.assertRaises(Stop):
                    frozen_asset_path(method, path, assets)

        def test_import_is_inert(self):
            with mock.patch("subprocess.Popen") as popen, mock.patch("socket.socket.connect") as connect, mock.patch("tempfile.TemporaryDirectory") as temporary:
                isolated = {"__name__": "pr366_offline_import_probe", "__file__": __file__}
                exec(compile(Path(__file__).read_text(), __file__, "exec"), isolated)
                popen.assert_not_called()
                connect.assert_not_called()
                temporary.assert_not_called()

        def test_unallocated_contexts_and_inputs_stop_before_effects(self):
            env = {"GITHUB_REPOSITORY": REPOSITORY, "GITHUB_REF": "refs/heads/main",
                   "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_ACTOR": "coopersully",
                   "PR366_REPOSITORY_PRIVATE": "true", "GITHUB_RUN_ATTEMPT": "1"}
            cases = [(["--ref=arbitrary"], {}, {}, "no_inputs_allowed"),
                     ([], {"GITHUB_REF": "refs/heads/other"}, {}, "trusted_main_required"),
                     ([], {"GITHUB_ACTOR": "other"}, {}, "fixed_dispatch_authority_required"),
                     ([], {"PR366_REPOSITORY_PRIVATE": "false"}, {}, "private_first_attempt_required"),
                     ([], {"GITHUB_RUN_ATTEMPT": "2"}, {}, "private_first_attempt_required"),
                     ([], {}, {"ORIGINAL_TREE": None}, "original_tree_pin_pending"),
                     ([], {}, {"NODE_IMAGE": "node:latest"}, "runtime_image_pin_pending"),
                     ([], {}, {"IMAGE_COMPRESSED_BYTES": 513 * 1024**2}, "runtime_manifest_size_pin_pending")]
            for args, change, pins, reason in cases:
                with self.subTest(reason=reason), contextlib.ExitStack() as stack:
                    stack.enter_context(mock.patch.dict(os.environ, env | change, clear=True))
                    stack.enter_context(mock.patch.object(os.sys, "argv", [__file__, *args]))
                    stack.enter_context(mock.patch.dict(namespace, pins))
                    popen = stack.enter_context(mock.patch("subprocess.Popen"))
                    checkout = stack.enter_context(mock.patch("subprocess.check_output"))
                    temporary = stack.enter_context(mock.patch("tempfile.TemporaryDirectory"))
                    with self.assertRaises(Stop) as caught:
                        main()
                    self.assertEqual(caught.exception.reason, reason)
                    popen.assert_not_called()
                    checkout.assert_not_called()
                    temporary.assert_not_called()

        def test_stage_one_use_admission_and_token_scope(self):
            setup = {"id": 17, "run_attempt": 1, "display_title": SETUP_TITLE, "conclusion": "success"}
            observe = {"id": 18, "run_attempt": 1, "display_title": OBSERVATION_TITLE}
            cases = [(True, "17", [setup], None),
                     (True, "17", [setup, setup], "one_use_provider_record_not_exclusive"),
                     (True, "17", [setup, observe], "setup_validation_not_first_record"),
                     (False, "18", [observe], "accepted_setup_record_absent"),
                     (False, "18", [observe, setup], None),
                     (False, "18", [observe, setup | {"conclusion": "failure"}], "accepted_setup_record_absent"),
                     (False, "18", [observe | {"run_attempt": 2}, setup], "one_use_provider_record_not_exclusive")]
            for setup_only, own_id, rows, reason in cases:
                with self.subTest(rows=rows, mode=setup_only), mock.patch.dict(os.environ, {"GITHUB_TOKEN": "SYNTHETIC_TOKEN", "GITHUB_RUN_ID": own_id}, clear=True), mock.patch.dict(namespace, {"run": mock.Mock(return_value=json.dumps({"total_count": len(rows), "workflow_runs": rows}).encode())}):
                    if reason:
                        with self.assertRaises(Stop) as caught:
                            admit_single_dispatch(time.monotonic() + 1, setup_only)
                        self.assertEqual(caught.exception.reason, reason)
                    else:
                        admit_single_dispatch(time.monotonic() + 1, setup_only)
                    args = namespace["run"].call_args.args
                    self.assertNotIn("SYNTHETIC_TOKEN", repr(args[0]))
                    self.assertEqual(args[2]["GITHUB_TOKEN"], "SYNTHETIC_TOKEN")
                    self.assertIn("api.github.com/repos/coopersully/personal-os/actions/workflows/pr366-original-observation.yml/runs?event=workflow_dispatch&per_page=3", args[0][2])

        def test_environment_and_observation_mount_privacy(self):
            with mock.patch.dict(os.environ, {"GITHUB_TOKEN": "SYNTHETIC_TOKEN", "NODE_OPTIONS": "SYNTHETIC_OPTIONS", "HTTPS_PROXY": "SYNTHETIC_PROXY"}, clear=True), mock.patch.dict(namespace, {"CONTAINERS": set(), "CONTAINER_OWNER": "0" * 32}):
                self.assertFalse({"GITHUB_TOKEN", "NODE_OPTIONS", "HTTPS_PROXY"} & clean_env().keys())
                args = docker("offline-name", Path("/fixed/tree"), Path("/fixed/tools"), Path("/fixed/store"), "none", ["fixed-command"])
                self.assertEqual(args[args.index("--network") + 1], "none")
                self.assertIn("--cap-drop=ALL", args)
                self.assertIn("--security-opt=no-new-privileges", args)
                mounts = [args[i + 1] for i, value in enumerate(args) if value == "--mount"]
                self.assertEqual(len(mounts), 3)
                self.assertTrue(all(value.endswith(",readonly") for value in mounts))
                self.assertFalse(any("docker.sock" in value or "SYNTHETIC_" in value for value in args))

        def test_artifact_discards_raw_output_and_rejects_private_fields(self):
            event = {"phase": "fresh_setup", "renderer": 2, "sequence": 1,
                     "queries": [{"role": "workspace", "reminder": True, "status": "success", "fetchStatus": "idle", "ownRejection": False, "empty": True}],
                     "calls": [], "settled": [], "main": 1, "emptyText": 1}
            encoded = b"PR366_OBSERVATION " + json.dumps(event).encode()
            safe = sanitized_events(b"SYNTHETIC_PRIVATE_ROW\n" + encoded + b"\n::set-output name=untrusted::SYNTHETIC_PRIVATE_ROW\n")
            self.assertEqual(safe, [event])
            self.assertNotIn("SYNTHETIC_PRIVATE_ROW", json.dumps(safe))
            for unsafe in [event | {"rawDOM": "SYNTHETIC_PRIVATE_ROW"}, event | {"main": 201},
                           event | {"phase": "SYNTHETIC_PRIVATE_ROW"},
                           event | {"settled": [{"type": "fulfilled", "ownRejection": False, "empty": True, "ownEmptyResponse": True, "rawError": "SYNTHETIC_PRIVATE_ROW"}]}]:
                with self.subTest(unsafe=unsafe), self.assertRaises(Stop):
                    sanitized_events(b"PR366_OBSERVATION " + json.dumps(unsafe).encode())
            with self.assertRaises(Stop):
                sanitized_events((encoded + b"\n") * 162)
            with self.assertRaises(Stop):
                sanitized_events(b"PR366_OBSERVATION " + b"x" * 32769)

        def test_storage_entry_limit_stops_without_file_access(self):
            class ManyEntries:
                def __len__(self):
                    return 250001
                def __iter__(self):
                    raise AssertionError("must stop before entry iteration")
            with mock.patch("os.walk", return_value=[("/offline-not-accessed", [], ManyEntries())]), mock.patch.dict(namespace, {"ROOT": Path("/offline-not-accessed")}):
                with self.assertRaises(Stop) as caught:
                    storage_bytes()
                self.assertEqual(caught.exception.reason, "storage_scan_cap")

        def test_container_cleanup_preserves_foreign_and_daemon_failures(self):
            owned = b"a" * 64 + b" " + b"0" * 32
            rows = [
                ("owned", [(0, owned), (0, b""), (0, b""), (0, b"")], True, True),
                ("foreign", [(0, b"a" * 64 + b" " + b"1" * 32)], False, False),
                ("short_id", [(0, b"a" * 12 + b" " + b"0" * 32)], False, False),
                ("missing_id", [(0, b"0" * 32)], False, False),
                ("extra_identity", [(0, owned + b" extra")], False, False),
                ("absent", [(1, b""), (0, b"")], True, False),
                ("daemon_failed", [(1, b""), (1, b"")], False, False),
                ("id_inventory_failed", [(0, owned), (0, b""), (1, b""), (0, b"")], False, True),
                ("remove_failed_id_renamed", [(0, owned), (1, b""), (0, b"a" * 64 + b"\n"), (0, b"")], False, True),
            ]
            for label, replies, expected, removal in rows:
                with self.subTest(case=label), mock.patch.dict(namespace, {"CONTAINERS": {"offline-container"}, "CONTAINER_OWNER": "0" * 32}), mock.patch("subprocess.run", side_effect=[types.SimpleNamespace(returncode=code, stdout=value) for code, value in replies]) as call:
                    self.assertEqual(cleanup_owned_containers(), expected)
                    removed = any(args.args[0][1:3] == ["rm", "--force"] for args in call.call_args_list)
                    self.assertEqual(removed, removal)

        def test_cleanup_name_reuse_never_deletes_foreign_replacement(self):
            owned_id = "a" * 64
            foreign_id = "b" * 64
            state = {"name_id": owned_id, "owned_present": True, "foreign_present": False}
            removed = []
            def daemon(argv, **_kwargs):
                if argv[1] == "inspect":
                    self.assertEqual(argv[-1], "offline-container")
                    # Simulate reuse immediately after the inspected owner+ID snapshot.
                    state["name_id"] = foreign_id
                    state["foreign_present"] = True
                    return types.SimpleNamespace(returncode=0, stdout=(owned_id + " " + "0" * 32).encode())
                if argv[1] == "rm":
                    self.assertEqual(argv[-1], owned_id)
                    removed.append(argv[-1])
                    state["owned_present"] = False
                    return types.SimpleNamespace(returncode=0, stdout=b"")
                self.assertEqual(argv[1], "ps")
                if argv[-1] == "id=" + owned_id:
                    return types.SimpleNamespace(returncode=0, stdout=(owned_id.encode() if state["owned_present"] else b""))
                self.assertEqual(argv[-1], "name=offline-container")
                return types.SimpleNamespace(returncode=0, stdout=b"offline-container\n")
            with mock.patch.dict(namespace, {"CONTAINERS": {"offline-container"}, "CONTAINER_OWNER": "0" * 32}), mock.patch("subprocess.run", side_effect=daemon):
                self.assertFalse(cleanup_owned_containers())
            self.assertEqual(removed, [owned_id])
            self.assertTrue(state["foreign_present"])
            self.assertEqual(state["name_id"], foreign_id)

        def test_process_limits_and_owned_cleanup_order(self):
            for mode in ["success", "child_failed", "deadline", "output_cap", "aggregate_output_cap", "storage_cap", "cancel"]:
                with self.subTest(mode=mode), contextlib.ExitStack() as stack:
                    events = []
                    pipe = mock.Mock()
                    process = types.SimpleNamespace(pid=424242, stdout=pipe, returncode=None)
                    def wait(timeout):
                        self.assertIn("kill_owned_group", events)
                        events.append("reap_owned_child")
                        process.returncode = 7 if mode == "child_failed" else 0
                    process.wait = wait
                    selector = types.SimpleNamespace(active=True)
                    selector.register = lambda *_: None
                    selector.get_map = lambda: {1: 1} if selector.active else {}
                    selector.select = lambda *_: [(types.SimpleNamespace(fd=77, fileobj=pipe), None)]
                    selector.unregister = lambda *_: setattr(selector, "active", False)
                    selector.close = lambda: None
                    stack.enter_context(mock.patch("subprocess.Popen", return_value=process))
                    stack.enter_context(mock.patch("selectors.DefaultSelector", return_value=selector))
                    stack.enter_context(mock.patch("os.read", side_effect=KeyboardInterrupt() if mode == "cancel" else [b"x" * (17 if mode == "output_cap" else 2), b""]))
                    stack.enter_context(mock.patch("os.waitid", return_value=object(), create=True))
                    for flag in ["P_PID", "WEXITED", "WNOWAIT", "WNOHANG"]:
                        stack.enter_context(mock.patch.object(os, flag, 1, create=True))
                    kill = stack.enter_context(mock.patch("os.killpg", side_effect=lambda *_: events.append("kill_owned_group")))
                    stack.enter_context(mock.patch("shutil.disk_usage", return_value=types.SimpleNamespace(free=1024)))
                    stack.enter_context(mock.patch.dict(namespace, {"ROOT": Path("/offline-not-accessed"), "DISK_FREE_START": 1024,
                        "SETUP_OUTPUT_BYTES": 15 if mode == "aggregate_output_cap" else 0, "CURRENT_PHASE": "setup", "OUTPUT_LIMIT": 16, "storage_bytes": lambda: STORAGE_LIMIT + 1 if mode == "storage_cap" else 0}))
                    captured = bytearray()
                    if mode == "success":
                        self.assertEqual(run(["offline-mocked-command"], time.monotonic() + 1, collect=captured), b"xx")
                    elif mode == "cancel":
                        with self.assertRaises(KeyboardInterrupt):
                            run(["offline-mocked-command"], time.monotonic() + 1, collect=captured)
                    else:
                        with self.assertRaises(Stop) as caught:
                            run(["offline-mocked-command"], 0 if mode == "deadline" else time.monotonic() + 1, collect=captured)
                        self.assertEqual(caught.exception.reason, "output_cap" if mode == "aggregate_output_cap" else mode)
                    kill.assert_called_once_with(424242, signal.SIGKILL)
                    self.assertEqual(events, ["kill_owned_group", "reap_owned_child"])
                    self.assertLessEqual(len(captured), 16)
                    pipe.close.assert_called_once()

    result = unittest.TestResult()
    unittest.defaultTestLoader.loadTestsFromTestCase(Guards).run(result)
    failed = [test.id().split(".")[-1] for test, _ in result.failures + result.errors]
    report = {"status": "OFFLINE_GUARDS_PASS" if result.wasSuccessful() else "OFFLINE_GUARDS_FAILED",
              "testsRun": result.testsRun, "failures": len(result.failures), "errors": len(result.errors),
              "failedMethods": failed, "runtimeOrContainerValidated": False}
    signal.setitimer(signal.ITIMER_REAL, 0)
    print(json.dumps(report))
    return 0 if result.wasSuccessful() else 1


if __name__ == "__main__":
    # Metadata pins are not runtime proof. The workflow remains disabled pending affected review/allocation.
    try:
        code = offline_guard_suite() if os.sys.argv[1:] == ["--offline-guards"] else main()
    except Exception as exc:
        print(json.dumps({"status": "PRECONDITION_OR_CLEANUP_STOP", "failureClass": type(exc).__name__,
                          "AC04": "OPEN", "originalCause": "UNKNOWN"}))
        code = 1
    raise SystemExit(code)
