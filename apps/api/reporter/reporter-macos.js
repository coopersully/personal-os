/*
 * nohmi's reporter for a Mac. launchd runs it every 30 seconds with
 * `osascript -l JavaScript reporter.js`. It reads vitals, sends them to nohmi, and does only what
 * settings.json on this Mac allows. nohmi can never send it a command: an order names one of four
 * actions, and what each one runs is written here or in settings.json.
 *
 * It never reads the contents of a file, the screen or the keyboard. It stays out of the folders
 * macOS guards, except iCloud Drive once the person turns its file names on in nohmi. macOS asks
 * them about that itself, one time. `"icloud": false` in settings.json keeps it out for good.
 */
const VERSION = "2";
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
  // What couldn't be measured keeps its last size, and is tried again sooner than the rest.
  const before = read(host)("measured.json", {}).items ?? [];
  const missed = [];
  const size = (name, paths, rule = {}) => {
    if (paths?.length === 0) return 0;
    const total = /^(\d+)\s+total$/.exec(
      paths &&
        tried(
          `${asUser(rule)}/usr/bin/nice -n 19 du -skxc ${paths.map(quoted).join(" ")} 2>/dev/null | tail -1; true`,
        ).trim(),
    );
    if (total) return Number(total[1]) * 1024;
    missed.push(name);
    return null;
  };
  const last = (name) => before.find((item) => item.name === name)?.bytes ?? 0;
  // No home is empty, so an empty answer means it couldn't be read.
  const partsOf = (place, rule = {}) => {
    const names = tried(`${asUser(rule)}ls -1A ${quoted(place)}`)
      .split("\n")
      .filter(Boolean);
    return names.length
      ? names
          .filter((name) => !guarded.includes(name) && !name.startsWith(".Trash"))
          .map((name) => `${place}/${name}`)
      : null;
  };
  // Another account's home has the same guarded folders, so it is measured part by part too.
  const measurable = ({ path }) => /^\/./.test(path ?? "") && !/^\/Users\/*$/.test(path);
  const placesOf = (rule) =>
    /^\/Users\/[^/]+\/*$/.test(rule.path)
      ? partsOf(rule.path.replace(/\/+$/, ""), rule)
      : [rule.path];
  const named = (settings.measure ?? []).filter(measurable).map((rule) => ({
    name: rule.name,
    path: rule.path,
    bytes: size(rule.name, placesOf(rule), rule) ?? last(rule.name),
  }));
  const parts = partsOf(home);
  const mine = parts && [...parts, `${home}/Library/Developer`, "/opt", "/usr/local"];
  // A folder with a name of its own isn't counted a second time with the rest of the home it is in.
  const counted = named
    .filter(({ path }) => mine?.some((part) => path === part || path.startsWith(`${part}/`)))
    .reduce((sum, { bytes }) => sum + bytes, 0);
  const projects = "Projects and tools";
  const all = size(projects, mine);
  const items = [
    ...named.map(({ name, bytes }) => ({ name, bytes })),
    { name: "Apps", bytes: size("Apps", ["/Applications"]) ?? last("Apps") },
    { name: projects, bytes: all === null ? last(projects) : all - counted },
    {
      name: "macOS",
      bytes: (Number(tried("df -k / | tail -1").split(/\s+/)[2]) || 0) * 1024,
    },
  ].filter(({ bytes }) => bytes > 0);
  if (missed.length) note(host, now, `Storage: couldn’t measure ${missed.join(", ")}`);
  write({ ...host, folder }, "measured.json", {
    at: now,
    items,
    // Without a size from before, its space can't be called anyone's files.
    missed: missed.filter((name) => !last(name)),
    again: missed.length > 0,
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
      ...(rest > 0
        ? [
            {
              name: measured.missed?.length ? "Not measured yet" : "Your files and the rest",
              bytes: rest,
            },
          ]
        : []),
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

/* ---------- iCloud Drive, once the person turns its file names on in nohmi. ---------- */

/**
 * Where Finder puts what is trashed from iCloud Drive. macOS's own way to trash a file wants access
 * to the whole disk, so a file moves here like anywhere else.
 */
const icloudTrash = ({ home }) => `${home}/Library/Mobile Documents/.Trash`;
const icloudRoot = ({ home }) => `${home}/Library/Mobile Documents/com~apple~CloudDocs`;

/*
 * Both programs below look only at names, sizes and dates, so no file is ever downloaded. A folder
 * an app shows as one document, like a Logic project, counts as one file.
 */
const perlFiles = String.raw`
use strict; use utf8; use JSON::PP; use Encode; use Errno qw(EPERM EACCES ENOENT ENOTDIR);
my $json = JSON::PP->new->utf8->canonical;
my $whole = qr/\.(app|band|bundle|fcpbundle|key|logicx|musiclibrary|numbers|pages|photoslibrary|playground|rtfd|xcodeproj|xcworkspace)$/i;
sub names { my ($at) = @_;
  opendir(my $folder, $at) or return ($!{EPERM} || $!{EACCES} || $!{ENOENT}) ? () : die "unread\n";
  # A link that took the folder's place a moment ago leads somewhere else.
  return () if -l $at;
  return grep { $_ ne "." && $_ ne ".." } readdir $folder }
sub weigh { my ($at) = @_; my @is = lstat $at or return; my ($size, $changed) = (0, $is[9]);
  if (-d _) { for (names($at)) { my ($more, $when) = weigh("$at/$_") or next; $size += $more; $changed = $when if $when > $changed } }
  elsif (-f _) { $size = $is[7] } else { return }
  return ($size, $changed, $is[1]) }
`;

/** Writes the list a thousand files at a time, and prints how many parts there are. */
const perlList = String.raw`${perlFiles}
my ($root, $out, $list) = @ARGV;
opendir(my $top, $root) or do { print "blocked"; exit }; closedir $top;
my @left = (""); my @files; my $parts = 0;
sub part { my ($done) = @_;
  open(my $file, ">", "$out/$parts.json") or die; print $file $json->encode({ list => $list, files => [splice @files, 0, 1000], done => $done ? JSON::PP::true : JSON::PP::false }); close $file or die; $parts++ }
while (defined(my $in = pop @left)) {
  for my $name (names("$root$in")) {
    next if $name =~ /^\./; my $path = "$in/$name"; my @is = lstat "$root$path" or next;
    if (-d _ && $name !~ $whole) { push @left, $path; next }
    my ($size, $changed, $id) = weigh("$root$path") or next;
    my $text = eval { decode("UTF-8", $path, 1 | 8) } or next;
    next if length($text) > 1000;
    push @files, { id => "$id", path => $text, size => $size + 0, changed => $changed + 0 };
    part(0) if @files > 1000 } }
part(1); print $parts;
`;

/**
 * Moves one file, only when it is still the one on nohmi's list and only to a free name. The system
 * refuses to replace a file in the same step as the move, so nothing can slip in between.
 */
const perlMove = String.raw`${perlFiles}
use Cwd qw(realpath);
my ($root, $from, $to, $id, $size, $changed, $base, $kept) = @ARGV;
sub say_no { print $json->encode({ reason => $_[0] }); exit }
my $home = realpath($root) or say_no("macOS doesn’t let nohmi open iCloud Drive on this Mac.");
my $same = sub { my ($now, $when, $inode) = weigh($_[0]) or return; $inode eq $id && $now == $size && $when == $changed };
my $inside = sub { my $at = realpath($_[0]); defined $at && ($at eq $home || index($at, "$home/") == 0) };
my @parts = split m{/}, $to; shift @parts; my $name = pop @parts;
my ($stem, $kind) = ($name // "") =~ /^(.+)(\.[^.]+)$/ ? ($1, $2) : ($name // "", "");
my $numbered = sub { $_[0] == 1 ? $name : "$stem $_[0]$kind" };
my $answer = sub { print $json->encode({ path => decode("UTF-8", join("/", "", @parts, $_[0])) }); exit };
if (!lstat $from) {
  say_no("macOS doesn’t let nohmi look there.") unless $!{ENOENT} || $!{ENOTDIR};
  # Moved before, and the Mac stopped before it could say so.
  for (1 .. 50) { my $was = $numbered->($_); $answer->($was) if $same->(join("/", $base, @parts, $was)) }
  say_no("The file is no longer there.") }
say_no("The file changed since nohmi last looked.") unless $same->($from);
(my $in = $from) =~ s{/[^/]*$}{};
$kept || $inside->($in) or say_no("The file isn’t in iCloud Drive.");
-d $base or say_no("This Mac has no iCloud trash.");
my $at = $base;
for my $part (@parts) { say_no("That folder can’t be used.") if $part eq "" || $part eq "." || $part eq ".." || $part =~ $whole;
  $at .= "/$part"; -e $at || mkdir $at; -d $at && $inside->($at) or say_no("The folder couldn’t be made.") }
say_no("That name can’t be used.") if !defined $name || $name eq "" || $name =~ /^\.\.?$/;
my ($call, $here, $never) = $^O eq "darwin" ? (488, -2, 4) : (316, -100, 1);
for my $number (1 .. 50) {
  my $free = $numbered->($number); my $goal = "$at/$free";
  if (syscall($call, $here, $from, $here, $goal, $never) == 0) {
    $answer->($free) if ((lstat $goal)[1] // "") eq $id;
    # Another file took its place since the check above, so that one goes back where it was.
    say_no(syscall($call, $here, $goal, $here, $from, $never) == 0 ? "The file changed since nohmi last looked." : "Another file was moved in its place.") }
  $!{EEXIST} or say_no("macOS didn’t let nohmi move it.") }
say_no("Every name like that is taken.");
`;

/** Settings that can't be read count as a no. */
const icloudAllowed = (host) =>
  (read(host)("settings.json", null) ?? { icloud: false }).icloud !== false;

/** Sends every name in iCloud Drive. It can take minutes, so it runs by itself. */
function sendNames(host, list, now) {
  const { sh, tried, folder } = host;
  if (!/^[0-9a-f-]{36}$/.test(list ?? "")) return "no list";
  if (!icloudAllowed(host)) return "off";
  const out = `${folder}/names-${list}`;
  sh(`rm -rf ${quoted(out)} && umask 077 && mkdir -p ${quoted(out)}`);
  const post = (part) =>
    tried(
      `curl -sS --max-time 60 -H @${quoted(`${folder}/token`)} -H 'content-type: application/json' --data-binary @${quoted(`${out}/${part}.json`)} -o /dev/null -w '%{http_code}' ${quoted(`${API}/v1/computer-reports/icloud-names`)} || true`,
    ).trim();
  try {
    const parts = sh(
      `/usr/bin/nice -n 10 /usr/bin/perl -e ${quoted(perlList)} ${[icloudRoot(host), out, list].map(quoted).join(" ")}`,
    ).trim();
    if (parts === "blocked") {
      write(host, `names-${list}/0.json`, { list, blocked: true, files: [], done: false });
      return post(0);
    }
    for (let part = 0; part < Number(parts); part += 1) {
      const status = post(part);
      // nohmi asks again later. Half a list never counts as the whole one.
      if (status !== "204") throw new Error(`nohmi answered ${status} to part ${part}.`);
    }
    return "sent";
  } catch (error) {
    note(host, now, `iCloud names: ${error?.message ?? error}`);
    return "failed";
  } finally {
    tried(`rm -rf ${quoted(out)}`);
  }
}

/** Makes one change nohmi asked for, once. The answer is kept, in case nohmi never heard it. */
function changeICloud(host, order, now) {
  const { sh, tried, folder } = host;
  const { id, kind, from, to, file, undo } = order;
  const root = icloudRoot(host);
  // A small file for each change says where a trashed file went, for as long as nohmi can undo.
  const kept = (undone) => `icloud/${id}.${undone ? "undone" : "done"}.json`;
  const save = (value) => write(host, kept(undo), { at: now, ...value });
  const move = (source, goal, { base = root, trashed = "" } = {}) =>
    JSON.parse(
      sh(
        `/usr/bin/perl -e ${quoted(perlMove)} ${[root, source, goal, file, order.size, order.changed, base, trashed].map(quoted).join(" ")}`,
      ),
    );
  const plain = (path) =>
    /^\//.test(path ?? "") && !path.split("/").some((part) => part === "." || part === "..");
  // Hidden, in iCloud's own trash, or under a name iCloud doesn't keep on other devices.
  const hides = (path) => path.split("/").some((part) => /^\.|\.(icloud|nosync|tmp)$/i.test(part));
  try {
    if (
      !/^[0-9a-f-]{36}$/.test(id) ||
      !["move", "restore", "trash"].includes(kind) ||
      !icloudAllowed(host)
    )
      throw told("This Mac isn’t set up to do that.");
    if (!plain(from) || (kind !== "trash" && (!plain(to) || (!undo && hides(to)))))
      throw told("That path can’t be used.");
    sh(`umask 077; mkdir -p ${quoted(`${folder}/icloud`)}`);
    tried(`find ${quoted(`${folder}/icloud`)} -name '*.json' -mtime +40 -delete`);
    const before = read(host)(kept(undo), {});
    if (before.done) return { id, undo, ok: true, path: before.path };
    let answer;
    if (kind === "trash") {
      const put = move(`${root}${from}`, from.slice(from.lastIndexOf("/")), {
        base: icloudTrash(host),
      });
      answer = put.reason ? put : { path: null, trashed: `${icloudTrash(host)}${put.path}` };
    } else if (kind === "restore") {
      const { trashed } = read(host)(kept(false), {});
      if (!trashed) throw told("This Mac doesn’t know where it went in the trash.");
      answer = move(trashed, to, { trashed: "1" });
      if (/no longer there/.test(answer.reason)) answer.reason = "It is no longer in the trash.";
    } else answer = move(`${root}${from}`, to);
    if (answer.reason) throw told(answer.reason);
    try {
      save({ ...answer, done: true });
    } catch (error) {
      // The file did move, so that is still the answer.
      note(host, now, `iCloud ${kind}: ${error?.message ?? error}`);
    }
    return { id, undo, ok: true, path: answer.path };
  } catch (error) {
    note(host, now, `iCloud ${kind}: ${error?.message ?? error}`);
    return { id, undo, ok: false, reason: error?.told ? error.message : "It didn’t work." };
  }
}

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

/**
 * Starts a long job beside the reports, unless the last one is still going: a scan of millions of
 * files takes hours on a busy Mac, and a list may wait for the person to answer macOS. The number of
 * the running job is kept, because other programs may mention the same words. The braces matter:
 * without them the report would wait until the job ends.
 */
function startJob(host, job, list) {
  const [script, running] = ["reporter.js", `${job}.pid`].map((n) => quoted(`${host.folder}/${n}`));
  host.tried(
    `ps -o command= -p "$(cat ${running} 2>/dev/null)" 2>/dev/null | grep -q 'reporter.js ${job}' || { nohup /usr/bin/osascript -l JavaScript ${script} ${[job, list].join(" ").trim()} >/dev/null 2>&1 & echo $! > ${running}; }`,
  );
}

function tick(host, now) {
  const json = read(host);
  const settings = json("settings.json", {});
  const state = json("state.json", {});
  // The person removed this Mac from nohmi. Ask once an hour in case it was added again.
  if (state.refusedAt && now - state.refusedAt < HOUR) return "refused";
  const measured = json("measured.json", null);
  if (!measured || measured.again || now - measured.at > DAY) {
    if (!state.measuringAt || now - state.measuringAt > 6 * HOUR) {
      state.measuringAt = now;
      startJob(host, "measure");
    }
  }
  const able = abilities(host, settings);
  let icloud = null;
  if (!state.icloudAt || now - state.icloudAt > HOUR) {
    // Some Macs never answer this, and macOS starts no other report while one is waiting.
    icloud = icloudOf(
      host.tried(`/usr/bin/perl -e 'alarm 20; exec @ARGV' /usr/bin/brctl quota 2>/dev/null`),
    );
    state.icloudAt = now;
    state.icloud = icloud !== null;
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
  state.icloudResults ??= [];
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
      icloudFiles: Boolean(state.icloud) && icloudAllowed(host),
      icloudResults: state.icloudResults,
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
    state.icloudResults = [];
    delete state.refusedAt;
    write(host, "state.json", state);
    const { orders = [], icloud: { changes = [], list = null } = {} } = JSON.parse(text);
    if (/^[0-9a-f-]{36}$/.test(list ?? "")) startJob(host, "names", list);
    if (!orders.length && !changes.length) return "ok";
    for (const change of changes) {
      state.icloudResults.push(changeICloud(host, change, now));
      write(host, "state.json", state);
    }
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
  if (argv[0] === "names") return sendNames(host, argv[1], now);
  try {
    if (argv[0] === "measure") return measure(host, now);
    return tick(host, now);
  } catch (error) {
    note(host, now, error?.message ?? error);
    throw error;
  }
}
