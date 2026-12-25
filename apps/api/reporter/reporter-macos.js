/*
 * nohmi's reporter for a Mac. launchd runs it every 30 seconds with
 * `osascript -l JavaScript reporter.js`. It reads vitals, sends them to nohmi, and does only what
 * settings.json on this Mac allows. nohmi can never send it a command: an order names one of four
 * actions, and what each one runs is written here or in settings.json.
 *
 * It never reads the contents of a file, the screen or the keyboard, and it stays out of the
 * folders macOS guards, so it never makes macOS ask for permission.
 */
const VERSION = "1";
const API = "__NOHMI_API__";
const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/* ---------- Reading what macOS prints. Everything here is plain text in, values out. ---------- */

const quoted = (value) => `'${String(value).replace(/'/g, "'\\''")}'`;
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const isoOf = (seconds) => new Date(seconds * 1000).toISOString();

function uptimeOf(boottime, now) {
  const seconds = Number(/sec = (\d+)/.exec(boottime)?.[1]);
  return seconds ? Math.max(0, Math.round(now - seconds)) : 0;
}

function processorOf(lines, cores) {
  const used = lines.split("\n").reduce((sum, line) => sum + (Number(line.trim()) || 0), 0);
  return cores > 0 ? Math.round(clamp(used / cores, 0, 100)) : null;
}

/** The same sum Activity Monitor calls "Memory Used". */
function memoryOf(vmStat, totalBytes, pressure) {
  const page = Number(/page size of (\d+)/.exec(vmStat)?.[1]);
  const pages = (name) => Number(new RegExp(`${name}:\\s+(\\d+)`).exec(vmStat)?.[1] ?? 0);
  if (!page || !totalBytes) return null;
  const used =
    pages("Anonymous pages") -
    pages("Pages purgeable") +
    pages("Pages wired down") +
    pages("Pages occupied by compressor");
  return {
    usedBytes: Math.round(clamp(used * page, 0, totalBytes)),
    totalBytes,
    tight: Number(pressure) >= 2,
  };
}

function diskOf(df) {
  const [, total, , free] = (df.trim().split("\n").at(-1) ?? "").split(/\s+/);
  return Number(total)
    ? { totalBytes: Number(total) * 1024, freeBytes: Number(free) * 1024 }
    : null;
}

function batteryOf(pmset, healthPercent) {
  const percent = Number(/(\d+)%/.exec(pmset)?.[1] ?? Number.NaN);
  if (Number.isNaN(percent)) return null;
  return { percent, onPower: pmset.includes("AC Power"), healthPercent };
}

/** Updates macOS has found, its own first. One already installed stays listed until it looks again. */
function updatesOf(json, version) {
  let found;
  try {
    found = JSON.parse(json);
  } catch {
    return null;
  }
  if (!Array.isArray(found)) return null;
  return found
    .filter(
      (update) =>
        !String(update["Display Name"]).startsWith("macOS") ||
        update["Display Version"] !== version,
    )
    .map((update) => {
      const name = String(update["Display Name"] ?? "").trim();
      const number = String(update["Display Version"] ?? "");
      return name && number && !name.includes(number) ? `${name} ${number}` : name;
    })
    .filter(Boolean)
    .sort((a, b) => Number(b.startsWith("macOS")) - Number(a.startsWith("macOS")))
    .map((name) => name.slice(0, 80))
    .slice(0, 20);
}

/** The addresses a wake-up could reach: real network ports with a home-network address. */
function wakeOf(ifconfig) {
  const found = [];
  for (const block of ifconfig.split(/\n(?=\S)/)) {
    if (!/^en\d+:/.test(block)) continue;
    const mac = /ether ([0-9a-f:]{17})/.exec(block)?.[1];
    const broadcast = /inet \S+ netmask \S+ broadcast (\d+\.\d+\.\d+\.\d+)/.exec(block)?.[1];
    if (mac && broadcast) found.push({ mac, broadcast });
  }
  return found.slice(0, 6);
}

/** How much room iCloud has left. Apple gives neither the plan nor what the photos and backups use. */
function icloudOf(quota) {
  const remaining = Number(/(\d+) bytes of quota remaining/.exec(quota)?.[1] ?? Number.NaN);
  return Number.isNaN(remaining)
    ? null
    : { remainingBytes: remaining, driveBytes: null, driveFiles: null };
}

/** "size mtime path" lines from stat. */
function filesOf(lines) {
  return lines.split("\n").flatMap((line) => {
    const [, size, changed, path] = /^(\d+) (\d+) (.+)$/.exec(line) ?? [];
    return path ? [{ path, bytes: Number(size), changed: Number(changed) }] : [];
  });
}

/**
 * The files one cleanup rule would clear: only what matches, only what is old, and never the newest
 * few, whatever their age.
 */
function clearable(files, rule, now) {
  const match = new RegExp(rule.match);
  return files
    .filter(({ path }) => match.test(path.split("/").pop()))
    .sort((a, b) => b.changed - a.changed)
    .slice(Math.max(1, rule.keepNewest ?? 1))
    .filter(({ changed }) => now - changed > (rule.olderThanDays ?? 1) * DAY);
}

/** A folder as written in settings, ready to compare, or null when it isn't one plain whole path. */
function plainFolder(path) {
  const parts = String(path ?? "")
    .replace(/\/+$/, "")
    .split("/");
  const plain =
    parts.length > 1 &&
    parts[0] === "" &&
    // The system's own second name for every folder on the disk.
    parts[1].toLowerCase() !== "system" &&
    parts.slice(1).every((part) => part && part !== "." && part !== "..");
  // Two spellings that differ only in case are the same folder on most Macs.
  return plain ? parts.join("/").toLowerCase() : null;
}

/**
 * A rule may never touch a folder on the list of things to leave alone, or one around it. A list it
 * can't read for certain stops every cleanup.
 */
function allowedRule(rule, never = []) {
  const inside = (a, b) => a === b || a.startsWith(`${b}/`);
  const folder = plainFolder(rule.folder);
  if (!folder || folder.split("/").length < 3 || !Array.isArray(never)) return false;
  return never
    .map(plainFolder)
    .every((path) => path && !inside(folder, path) && !inside(path, folder));
}

/* ---------- This Mac. ---------- */

function machine() {
  const app = Application.currentApplication();
  app.includeStandardAdditions = true;
  const sh = (command) => app.doShellScript(command, { alteringLineEndings: false });
  const tried = (command) => {
    try {
      return sh(command);
    } catch {
      return "";
    }
  };
  return { sh, tried };
}

function read(host) {
  const { tried, folder } = host;
  const json = (name, otherwise) => {
    try {
      return JSON.parse(tried(`cat ${quoted(`${folder}/${name}`)}`));
    } catch {
      return otherwise;
    }
  };
  return json;
}

function write({ sh, folder }, name, value) {
  const path = `${folder}/${name}`;
  sh(
    `umask 077; printf %s ${quoted(JSON.stringify(value))} > ${quoted(`${path}.new`)} && mv ${quoted(`${path}.new`)} ${quoted(path)}`,
  );
}

/** Free space the way System Settings counts it, or plain free space when macOS won't say. */
function diskNow(tried) {
  const plain = diskOf(tried("df -k /System/Volumes/Data"));
  try {
    ObjC.import("Foundation");
    const keys = [
      "NSURLVolumeTotalCapacityKey",
      "NSURLVolumeAvailableCapacityForImportantUsageKey",
    ];
    const found = ObjC.deepUnwrap(
      $.NSURL.fileURLWithPath("/System/Volumes/Data").resourceValuesForKeysError($(keys), null),
    );
    const totalBytes = Number(found[keys[0]]);
    const freeBytes = Number(found[keys[1]]);
    if (totalBytes > 0 && freeBytes > 0)
      return { totalBytes, freeBytes: Math.min(freeBytes, totalBytes) };
  } catch {}
  return plain;
}

function heatNow() {
  try {
    ObjC.import("Foundation");
    return (
      ["normal", "normal", "warm", "hot"][Number($.NSProcessInfo.processInfo.thermalState)] ?? null
    );
  } catch {
    return null;
  }
}

const asUser = (rule) => (rule.as ? `sudo -n -H -u ${quoted(rule.as)} ` : "");
/** What went wrong last, for whoever looks at this Mac. One small file that is written over. */
const note = ({ tried, folder }, now, message) =>
  tried(
    `printf '%s\\n' ${quoted(`${isoOf(now)} ${String(message).slice(0, 1000)}`)} > ${quoted(`${folder}/last-error.txt`)}`,
  );
/** A reason written here for the person. Anything else thrown is only noted on this Mac. */
const told = (reason) => Object.assign(new Error(reason), { told: true });
const canSudo = ({ tried }) => tried("sudo -n true && echo yes").trim() === "yes";

/** Storage by kind and battery health take minutes, so they run by themselves once a day. */
function measure(host, now) {
  const { tried, folder, home } = host;
  const settings = read(host)("settings.json", {});
  // macOS asks the person before anything looks in these, so nothing here ever does.
  const guarded = ["Desktop", "Documents", "Downloads", "Library", "Movies", "Music", "Pictures"];
  const size = (paths, rule = {}) =>
    paths.length
      ? tried(
          `${asUser(rule)}/usr/bin/nice -n 19 du -skxc ${paths.map(quoted).join(" ")} 2>/dev/null | tail -1; true`,
        )
          .split(/\s/)
          .map(Number)[0] * 1024 || 0
      : 0;
  const partsOf = (place, rule = {}) =>
    tried(`${asUser(rule)}ls -1A ${quoted(place)}`)
      .split("\n")
      .filter((name) => name && !guarded.includes(name) && !name.startsWith(".Trash"))
      .map((name) => `${place}/${name}`);
  // Another account's home has the same guarded folders, so it is measured part by part too.
  const measurable = ({ path }) => /^\/./.test(path ?? "") && !/^\/Users\/*$/.test(path);
  const placesOf = (rule) =>
    /^\/Users\/[^/]+\/*$/.test(rule.path)
      ? partsOf(rule.path.replace(/\/+$/, ""), rule)
      : [rule.path];
  const named = (settings.measure ?? []).filter(measurable).map((rule) => ({
    name: rule.name,
    path: rule.path,
    bytes: size(placesOf(rule), rule),
  }));
  const mine = [...partsOf(home), `${home}/Library/Developer`, "/opt", "/usr/local"];
  // A folder with a name of its own isn't counted a second time with the rest of the home it is in.
  const counted = named
    .filter(({ path }) => mine.some((part) => path === part || path.startsWith(`${part}/`)))
    .reduce((sum, { bytes }) => sum + bytes, 0);
  const items = [
    ...named.map(({ name, bytes }) => ({ name, bytes })),
    { name: "Apps", bytes: size(["/Applications"]) },
    {
      name: "Projects and tools",
      bytes: size(mine) - counted,
    },
    {
      name: "macOS",
      bytes: (Number(tried("df -k / | tail -1").split(/\s+/)[2]) || 0) * 1024,
    },
  ].filter(({ bytes }) => bytes > 0);
  write({ ...host, folder }, "measured.json", {
    at: now,
    items,
    healthPercent:
      Number(/Maximum Capacity: (\d+)%/.exec(tried("system_profiler SPPowerDataType"))?.[1]) ||
      null,
  });
}

function storageOf(measured, disk) {
  if (!measured?.items?.length) return undefined;
  const used = disk.totalBytes - disk.freeBytes;
  const known = measured.items.reduce((sum, { bytes }) => sum + bytes, 0);
  const rest = Math.round(used - known);
  return {
    measuredAt: isoOf(measured.at),
    items: [
      ...measured.items,
      ...(rest > 0 ? [{ name: "Your files and the rest", bytes: rest }] : []),
    ]
      .sort((a, b) => b.bytes - a.bytes)
      .slice(0, 12),
  };
}

/** Where a folder really is, past any link on the way there, or "" when it can't be opened. */
const reallyAt = (host, rule, path) =>
  host
    .tried(`${asUser(rule)}/bin/sh -c 'cd "$1" && pwd -P' sh ${quoted(path)} 2>/dev/null`)
    .replace(/\n$/, "");

/** The settings name folders; a link could make a harmless name lead to one to leave alone. */
function allowedPlace(host, rule, never = []) {
  if (!allowedRule(rule, never)) return false;
  if (plainFolder(reallyAt(host, rule, rule.folder)) !== plainFolder(rule.folder)) return false;
  // Either account may be the one that can open it. One that neither can open could lead anywhere,
  // so it stops the cleanup instead of being taken at its name.
  const places = never.map((path) =>
    [reallyAt(host, {}, path), reallyAt(host, rule, path)].filter(Boolean),
  );
  return places.every(({ length }) => length > 0) && allowedRule(rule, places.flat());
}

/** What one rule would clear right now, newest first. */
const found = (host, settings, rule, now) =>
  allowedPlace(host, rule, settings.never)
    ? clearable(
        filesOf(
          host.tried(
            `${asUser(rule)}find ${quoted(rule.folder)} -maxdepth 1 -type f -exec stat -f '%z %m %N' {} + 2>/dev/null; true`,
          ),
        ),
        rule,
        now,
      )
    : [];

const mostFiles = 200;

/** The best cleanup on offer, with its exact list kept here under the list's own fingerprint. */
function findCleanup(host, settings, now) {
  const { sh, tried, folder } = host;
  let best = null;
  for (const rule of settings.cleanups ?? []) {
    let files = [];
    try {
      // The oldest 200 at a time: as many as nohmi shows, so the person can read every name.
      files = found(host, settings, rule, now).slice(-mostFiles);
    } catch (error) {
      note(host, now, `The cleanup "${rule.label}" can't be read: ${error}`);
    }
    const bytes = files.reduce((sum, file) => sum + file.bytes, 0);
    if (bytes >= 1e9 && bytes > (best?.bytes ?? 0)) best = { rule, files, bytes };
  }
  if (!best) return null;
  const { rule, files, bytes } = best;
  const list = JSON.stringify(files);
  const digest = sh(`printf %s ${quoted(list)} | shasum -a 256`).slice(0, 64);
  sh(`mkdir -p ${quoted(`${folder}/lists`)}`);
  write(host, `lists/${digest}.json`, { as: rule.as ?? null, folder: rule.folder, files });
  tried(`find ${quoted(`${folder}/lists`)} -name '*.json' -mtime +30 -delete`);
  return {
    digest,
    label: String(rule.label ?? "old files").slice(0, 60),
    keeps: rule.keeps ? String(rule.keeps).slice(0, 120) : null,
    bytes,
    files: [...files]
      .sort((a, b) => b.bytes - a.bytes)
      .map((file) => ({
        name: file.path.split("/").pop().slice(0, 255),
        bytes: file.bytes,
        changedAt: isoOf(file.changed),
      })),
  };
}

function abilities(host, settings) {
  const wanted = new Set(settings.can ?? []);
  // Without a way to check that nohmi came back, there is no telling whether it did.
  if (!settings.nohmi?.restart || !settings.nohmi.check) wanted.delete("restart_nohmi");
  if (!(settings.cleanups ?? []).length) wanted.delete("clear");
  // With FileVault on, a restarted Mac waits for a password that nobody is there to type.
  // Without automatic sign-in it waits too, and the reporter only runs once someone is signed in.
  if (
    wanted.has("restart") &&
    !(
      canSudo(host) &&
      host.tried("fdesetup status").includes("FileVault is Off") &&
      host
        .tried("defaults read /Library/Preferences/com.apple.loginwindow autoLoginUser 2>/dev/null")
        .trim()
    )
  )
    wanted.delete("restart");
  return [...wanted].filter((kind) => ["wake", "restart_nohmi", "restart", "clear"].includes(kind));
}

/* ---------- Doing what was asked. Each returns what happened, or throws the reason. ---------- */

const doing = {
  wake(host, _settings, order) {
    const perl =
      'use IO::Socket::INET; my ($m,$b)=@ARGV; $m=~s/://g; my $p=("\\xff" x 6).(pack("H12",$m) x 16); my $s=IO::Socket::INET->new(Proto=>"udp",Broadcast=>1) or die; my $sent=0; for (1..3) { for my $to ($b,"255.255.255.255") { my $at=pack_sockaddr_in(9,inet_aton($to)); $sent++ if $s->send($p,0,$at) } select(undef,undef,undef,0.2) } exit($sent ? 0 : 1)';
    // macOS lets only root and Terminal talk to the home network without asking the person.
    const root = canSudo(host) ? "sudo -n " : "";
    // Only this Mac's own networks. An address from somewhere else gets the local one instead.
    const near = wakeOf(host.tried("ifconfig")).map(({ broadcast }) => broadcast);
    const sent = (order.wake ?? [])
      .filter(({ mac, broadcast }) => /^[0-9a-f:]{17}$/.test(mac) && /^[\d.]+$/.test(broadcast))
      .filter(({ mac, broadcast }) =>
        host
          .tried(
            `${root}/usr/bin/perl -e ${quoted(perl)} ${mac} ${near.includes(broadcast) ? broadcast : "255.255.255.255"} && echo sent`,
          )
          .includes("sent"),
      );
    if (!sent.length) throw told("macOS didn’t let it reach the home network.");
    return {};
  },
  restart_nohmi(host, settings) {
    host.sh(settings.nohmi.restart);
    for (let attempt = 0; attempt < 30; attempt += 1) {
      if (host.tried(`${settings.nohmi.check} >/dev/null 2>&1 && echo up`).includes("up"))
        return {};
      host.sh("sleep 10");
    }
    throw told("It didn’t come back after 5 minutes.");
  },
  restart(host) {
    host.sh("sudo -n /sbin/shutdown -r now");
    return null;
  },
  clear(host, settings, order, now) {
    if (!/^[0-9a-f]{64}$/.test(order.digest ?? "")) throw told("There is no such list.");
    const list = read(host)(`lists/${order.digest}.json`, null);
    if (!list || !allowedRule(list, settings.never)) throw told("There is no such list.");
    const as = asUser(list);
    // The settings may have changed since, and so may the files. Only what today's rules would still
    // clear goes, and only a file that is exactly as it was on the list the person said yes to.
    const same = ({ path, bytes, changed }) => `${bytes} ${changed} ${path}`;
    const still = new Set(
      (settings.cleanups ?? [])
        .filter((rule) => rule.folder === list.folder && (rule.as ?? null) === list.as)
        .flatMap((rule) => found(host, settings, rule, now).map(same)),
    );
    let freedBytes = 0;
    for (const file of list.files) {
      if (!still.has(same(file))) continue;
      // Looked at once more in the same breath, since the files before it may have taken a while.
      const gone = host
        .tried(
          `${as}/bin/sh -c '[ "$(stat -f "%z %m" "$1")" = "$2" ] && rm -f "$1" && echo gone' sh ${quoted(file.path)} '${file.bytes} ${file.changed}'`,
        )
        .includes("gone");
      if (gone) freedBytes += file.bytes;
    }
    if (!freedBytes) throw told("The files were already gone, had changed or couldn’t be cleared.");
    return { freedBytes };
  },
};

function perform(host, settings, able, order, now) {
  if (!able.includes(order.kind))
    return { id: order.id, ok: false, reason: "This Mac isn’t set up to do that." };
  try {
    const done = doing[order.kind](host, settings, order, now);
    return done && { id: order.id, ok: true, ...done };
  } catch (error) {
    note(host, now, `${order.kind}: ${error?.message ?? error}`);
    return { id: order.id, ok: false, reason: error?.told ? error.message : "It didn’t work." };
  }
}

/* ---------- One report. ---------- */

function reading(host, settings, measured, now) {
  const { tried } = host;
  const version = tried("sw_vers -productVersion").trim();
  const copies = tried("tmutil destinationinfo 2>&1; true");
  const backup = settings.nohmi?.backupAt ? Number(tried(settings.nohmi.backupAt).trim()) : 0;
  const plist = "/Library/Preferences/com.apple.SoftwareUpdate.plist";
  return {
    osVersion: `macOS ${version}`,
    uptimeSeconds: uptimeOf(tried("sysctl -n kern.boottime"), now),
    processorPercent: processorOf(
      tried("ps -A -o %cpu="),
      Number(tried("sysctl -n hw.logicalcpu")),
    ),
    memory: memoryOf(
      tried("vm_stat"),
      Number(tried("sysctl -n hw.memsize")),
      tried("sysctl -n kern.memorystatus_vm_pressure_level"),
    ),
    disk: diskNow(tried),
    heat: heatNow(),
    battery: batteryOf(tried("pmset -g batt"), measured?.healthPercent ?? null),
    updates: updatesOf(
      tried(
        `plutil -extract RecommendedUpdates json -o - ${plist} 2>/dev/null || (test -r ${plist} && echo '[]')`,
      ),
      version,
    ),
    copy: /^ID\s/m.test(copies)
      ? { set: true, lastAt: null }
      : copies.includes("No destinations")
        ? { set: false, lastAt: null }
        : null,
    nohmi: settings.nohmi ? { backupAt: backup > 0 ? isoOf(backup) : null } : null,
  };
}

function send(host, body) {
  const path = `${host.folder}/report.json`;
  write(host, "report.json", body);
  const answer = host.tried(
    `curl -sS --max-time 25 -H @${quoted(`${host.folder}/token`)} -H 'content-type: application/json' --data-binary @${quoted(path)} -w '\\n%{http_code}' ${quoted(`${API}/v1/computer-reports`)} 2>&1 || true`,
  );
  const cut = answer.lastIndexOf("\n");
  const status = Number(answer.slice(cut + 1)) || 0;
  // Without an answer from nohmi, what curl said is the only clue.
  return { status, text: status ? answer.slice(0, cut) : answer.trim() };
}

function tick(host, now) {
  const json = read(host);
  const settings = json("settings.json", {});
  const state = json("state.json", {});
  // The person removed this Mac from nohmi. Ask once an hour in case it was added again.
  if (state.refusedAt && now - state.refusedAt < HOUR) return "refused";
  const measured = json("measured.json", null);
  if (!measured || now - measured.at > DAY) {
    if (!state.measuringAt || now - state.measuringAt > 6 * HOUR) {
      state.measuringAt = now;
      host.tried(
        `nohup /usr/bin/osascript -l JavaScript ${quoted(`${host.folder}/reporter.js`)} measure >/dev/null 2>&1 &`,
      );
    }
  }
  const able = abilities(host, settings);
  let icloud = null;
  if (!state.icloudAt || now - state.icloudAt > HOUR) {
    icloud = icloudOf(host.tried("/usr/bin/brctl quota 2>/dev/null"));
    state.icloudAt = now;
  }
  const look = () => {
    try {
      return findCleanup(host, settings, now);
    } catch (error) {
      note(host, now, `Looking for a cleanup: ${error?.message ?? error}`);
      return null;
    }
  };
  const looking = able.includes("clear") && (!state.cleanupAt || now - state.cleanupAt > HOUR);
  if (looking) state.cleanupAt = now;
  state.results ??= [];
  write(host, "state.json", state);
  // A Mac that may no longer clear anything takes back what it offered.
  let checked = able.includes("clear") ? (looking ? look() : undefined) : null;
  // A second round only tells nohmi what came of the first.
  for (let round = 0; round < 3; round += 1) {
    const vitals = reading(host, settings, measured, now);
    const { status, text } = send(host, {
      reporter: VERSION,
      reading: vitals,
      can: able,
      wake: wakeOf(host.tried("ifconfig")),
      ...(icloud && { icloud }),
      ...(measured && { storage: storageOf(measured, vitals.disk) }),
      ...(checked !== undefined && { cleanup: checked }),
      results: state.results,
    });
    if (status === 401) {
      write(host, "state.json", { ...state, refusedAt: now });
      return "refused";
    }
    if (status !== 200) {
      // Keep the results for next time, and look for a cleanup again since nohmi never heard of it.
      write(host, "state.json", { ...state, ...(checked !== undefined && { cleanupAt: 0 }) });
      note(host, now, `nohmi answered ${status}: ${text}`);
      return `status ${status}`;
    }
    state.results = [];
    delete state.refusedAt;
    write(host, "state.json", state);
    const { orders = [] } = JSON.parse(text);
    if (!orders.length) return "ok";
    for (const order of orders) {
      // The person may have changed the settings while an earlier order ran.
      const today = json("settings.json", {});
      const result = perform(host, today, abilities(host, today), order, now);
      if (!result) return "restarting";
      state.results.push(result);
      // Saved before it is sent, so an answer isn't lost while nohmi itself restarts.
      write(host, "state.json", state);
      if (order.kind === "clear") checked = look();
    }
  }
  return "ok";
}

// biome-ignore lint/correctness/noUnusedVariables: osascript calls it by name.
function run(argv) {
  const base = machine();
  const home = base.sh('printf %s "$HOME"');
  const host = { ...base, home, folder: `${home}/Library/Application Support/nohmi-reporter` };
  const now = Math.floor(Date.now() / 1000);
  try {
    if (argv[0] === "measure") return measure(host, now);
    return tick(host, now);
  } catch (error) {
    note(host, now, error?.message ?? error);
    throw error;
  }
}
