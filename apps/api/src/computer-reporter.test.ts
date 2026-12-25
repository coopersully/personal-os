import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { computerReportSchema } from "@personal-os/domain";

// The reporter is one plain script for a Mac's own JavaScript, so the test loads it as text and
// plays the Mac: a table of commands and what each prints.
const source = readFileSync(resolve(process.cwd(), "apps/api/reporter/reporter-macos.js"), "utf8");
type Order = { id: string; kind: string; digest?: string; wake?: unknown[] };
type Host = {
  sh: (command: string) => string;
  tried: (command: string) => string;
  folder: string;
  home: string;
};
const reporter = new Function(
  "$",
  "ObjC",
  "Application",
  `${source}; return { tick, measure, updatesOf, allowedRule, clearable, wakeOf, memoryOf, uptimeOf };`,
)(undefined, undefined, undefined) as {
  tick: (host: Host, now: number) => string;
  measure: (host: Host, now: number) => void;
  updatesOf: (json: string, version: string) => string[] | null;
  allowedRule: (rule: { folder: string }, never?: string[]) => boolean;
  clearable: (files: unknown[], rule: unknown, now: number) => { path: string }[];
  wakeOf: (ifconfig: string) => unknown[];
  uptimeOf: (boottime: string, now: number) => number;
};

const now = 1_772_460_000;
const day = 86_400;
const digest = "d".repeat(64);
const id = "0b0e7a52-6d0c-4c60-9d3e-3f7b7e6a1f10";
const ifconfig = `lo0: flags=8049<UP> mtu 16384
	inet 127.0.0.1 netmask 0xff000000
en0: flags=8863<UP> mtu 1500
	ether 02:00:00:00:00:01
	inet 192.0.2.10 netmask 0xffffff00 broadcast 192.0.2.255
en5: flags=8863<UP> mtu 1500
	ether 02:00:00:00:00:05
utun4: flags=8051<UP> mtu 1280
	inet 100.64.0.1 --> 100.64.0.1 netmask 0xffffffff
`;

function mac(
  settings: unknown,
  answers: { status?: number; orders?: Order[] }[],
  printed: [RegExp, string | (() => string)][] = [],
) {
  const files = new Map<string, string>([["settings.json", JSON.stringify(settings)]]);
  const commands: string[] = [];
  const sent: ReturnType<typeof computerReportSchema.parse>[] = [];
  const folder = "/Users/sam/reporter";
  const plain: [RegExp, string | (() => string)][] = [
    [/^sw_vers/, "26.6\n"],
    [/kern\.boottime/, `{ sec = ${now - 5 * day}, usec = 0 } Mon`],
    [/^ps /, " 90.0\n 10.0\n"],
    [/logicalcpu/, "10"],
    [
      /^vm_stat/,
      "(page size of 16384 bytes)\nAnonymous pages: 300000.\nPages purgeable: 10000.\nPages wired down: 100000.\nPages occupied by compressor: 50000.\n",
    ],
    [/hw\.memsize/, String(16 * 1024 ** 3)],
    [/pressure_level/, "1"],
    [
      /^df -k \/System/,
      "Filesystem 1024-blocks Used Available\n/dev/disk3s5 240000000 200000000 40000000 84%",
    ],
    [/^pmset/, "Now drawing from 'AC Power'\n -InternalBattery-0 85%; charging"],
    [/RecommendedUpdates/, "[]"],
    [/^tmutil/, ""],
    [/^ifconfig/, ifconfig],
    [/sudo -n true/, "yes"],
    [/^fdesetup/, "FileVault is Off."],
    [/shasum/, `${digest}  -`],
  ];
  const sh = (command: string): string => {
    commands.push(command);
    const read = /^cat '.*\/reporter\/(.+)'$/.exec(command)?.[1];
    if (read) {
      const text = files.get(read);
      if (text === undefined) throw new Error("No such file");
      return text;
    }
    const saved = /printf %s '([\s\S]*)' > '.*\/reporter\/(.+)\.new' && mv/.exec(command);
    if (saved?.[1] && saved[2]) {
      files.set(saved[2], saved[1].replaceAll("'\\''", "'"));
      return "";
    }
    if (command.startsWith("curl")) {
      sent.push(computerReportSchema.parse(JSON.parse(files.get("report.json") ?? "")));
      const { status = 200, orders = [] } = answers.shift() ?? {};
      return `${JSON.stringify({ orders })}\n${status}`;
    }
    const found = [...printed, ...plain].find(([pattern]) => pattern.test(command));
    if (!found) return "";
    return typeof found[1] === "function" ? found[1]() : found[1];
  };
  const tried = (command: string) => {
    try {
      return sh(command);
    } catch {
      return "";
    }
  };
  return { host: { sh, tried, folder, home: "/Users/sam" }, commands, files, sent };
}

describe("the Mac reporter", () => {
  it("sends vitals nohmi accepts and does nothing it wasn't asked to", () => {
    const one = mac({ can: [] }, [{}]);
    expect(reporter.tick(one.host, now)).toBe("ok");
    expect(one.sent).toMatchObject([
      {
        can: [],
        wake: [{ mac: "02:00:00:00:00:01", broadcast: "192.0.2.255" }],
        reading: {
          osVersion: "macOS 26.6",
          uptimeSeconds: 5 * day,
          processorPercent: 10,
          memory: { usedBytes: 440_000 * 16_384, tight: false },
          disk: { totalBytes: 245_760_000_000, freeBytes: 40_960_000_000 },
          battery: { percent: 85, onPower: true, healthPercent: null },
          updates: [],
          copy: { set: false },
          nohmi: null,
        },
      },
    ]);
    // The token is read by curl from its own file and never appears in a command.
    expect(one.commands.find((command) => command.startsWith("curl"))).toContain(
      "-H @'/Users/sam/reporter/token'",
    );
  });

  it("measures storage once a day and never looks in a folder macOS guards", () => {
    const one = mac(
      { measure: [{ name: "nohmi", path: "/srv/nohmi", as: "keeper" }] },
      [{}, {}],
      [
        [/^ls -1A/, "Documents\nPictures\nLibrary\ncode\n.cache\n"],
        [/srv\/nohmi/, "50000000\ttotal"],
        [/\/Applications/, "30000000\ttotal"],
        [/^df -k \/ /, "/dev/disk3s1 240000000 12000000 40000000"],
        [/SPPowerData/, "Maximum Capacity: 88%"],
      ],
    );
    reporter.tick(one.host, now);
    expect(one.commands.filter((command) => command.includes("measure >"))).toHaveLength(1);
    reporter.measure(one.host, now);
    const sizes = one.commands.filter((command) => command.includes("du -skxc")).join("\n");
    expect(sizes).toContain("sudo -n -H -u 'keeper'");
    expect(sizes).toContain("'/Users/sam/code'");
    expect(sizes).not.toMatch(/Documents|Pictures|sam\/Library'/);
    reporter.tick(one.host, now + 60);
    expect(one.sent.at(-1)).toMatchObject({
      storage: {
        items: [
          { name: "Your files and the rest" },
          { name: "nohmi", bytes: 51_200_000_000 },
          { name: "Apps" },
          { name: "macOS" },
        ],
      },
      reading: { battery: { healthPercent: 88 } },
    });
  });

  it("refuses anything its own settings don't allow", () => {
    const orders = [
      { id, kind: "restart" },
      { id, kind: "restart_nohmi" },
      { id, kind: "clear", digest },
      { id, kind: "constructor" },
    ];
    const one = mac({ can: ["wake"] }, [{ orders }, {}]);
    reporter.tick(one.host, now);
    expect(one.sent[1]?.results).toHaveLength(4);
    expect(one.sent[1]?.results.every(({ ok }) => !ok)).toBe(true);
    expect(one.commands.join("\n")).not.toMatch(/shutdown|rm -f/);
  });

  it("wakes another computer and ignores an address that isn't one", () => {
    const wake = [
      { mac: "02:00:00:00:00:09", broadcast: "192.0.2.255" },
      { mac: "$(id)", broadcast: "192.0.2.255" },
    ];
    const one = mac({ can: ["wake"] }, [{ orders: [{ id, kind: "wake", wake }] }, {}]);
    reporter.tick(one.host, now);
    const packets = one.commands.filter((command) => command.includes("perl"));
    expect(packets).toHaveLength(1);
    expect(packets[0]).toMatch(/^sudo -n \/usr\/bin\/perl .* 02:00:00:00:00:09 192\.0\.2\.255$/);
    expect(one.sent[1]?.results).toEqual([{ id, ok: true }]);
  });

  it("won't offer a restart that would wait for a FileVault password", () => {
    const locked = mac({ can: ["restart"] }, [{}], [[/^fdesetup/, "FileVault is On."]]);
    reporter.tick(locked.host, now);
    expect(locked.sent[0]?.can).toEqual([]);
    const open = mac({ can: ["restart"] }, [{ orders: [{ id, kind: "restart" }] }]);
    expect(reporter.tick(open.host, now)).toBe("restarting");
    expect(open.commands).toContain("sudo -n /sbin/shutdown -r now");
    // Only the next start proves it, so nothing is claimed.
    expect(open.sent).toHaveLength(1);
  });

  it("keeps the result of restarting nohmi until nohmi is back to hear it", () => {
    const settings = {
      can: ["restart_nohmi"],
      nohmi: { restart: "again", check: "alive", backupAt: "stamp" },
    };
    const one = mac(
      settings,
      [{ orders: [{ id, kind: "restart_nohmi" }] }, { status: 502 }, {}],
      [
        [/^again$/, ""],
        [/^alive/, "up"],
        [/^stamp$/, String(now - 3600)],
      ],
    );
    expect(reporter.tick(one.host, now)).toBe("status 502");
    expect(one.sent[0]?.reading.nohmi).toEqual({
      backupAt: new Date((now - 3600) * 1000).toISOString(),
    });
    reporter.tick(one.host, now + 30);
    expect(one.sent.at(-1)?.results).toEqual([{ id, ok: true }]);
  });

  it("offers old files, then clears only that list and only what hasn't changed", () => {
    const at = (days: number) => now - days * day;
    const listed = [
      `9000000000 ${at(1)} /srv/copies/new.tar`,
      `9000000000 ${at(20)} /srv/copies/it's old.tar`,
      `8000000000 ${at(30)} /srv/copies/older.tar`,
      `7000000000 ${at(40)} /srv/copies/notes.txt`,
    ].join("\n");
    const settings = {
      can: ["clear"],
      never: ["/srv/keep"],
      cleanups: [
        {
          label: "old copies",
          folder: "/srv/copies",
          match: "\\.tar$",
          keepNewest: 1,
          olderThanDays: 7,
        },
        { label: "never", folder: "/srv/keep/inside", match: ".", keepNewest: 1 },
      ],
    };
    const one = mac(
      settings,
      [{ orders: [{ id, kind: "clear", digest }] }, {}],
      [
        [/^find .*'\/srv\/copies'/, listed],
        [/^stat .*it.*old\.tar/, `9000000000 ${at(20)} /srv/copies/it's old.tar`],
        [/^stat .*older\.tar/, `8000000001 ${at(2)} /srv/copies/older.tar`],
      ],
    );
    reporter.tick(one.host, now);
    expect(one.sent[0]?.cleanup).toMatchObject({
      digest,
      label: "old copies",
      count: 2,
      bytes: 17_000_000_000,
      files: [{ name: "it's old.tar" }, { name: "older.tar" }],
    });
    expect(one.commands.filter((command) => command.startsWith("rm"))).toEqual([
      "rm -f '/srv/copies/it'\\''s old.tar'",
    ]);
    expect(one.commands.join("\n")).not.toContain("/srv/keep");
    expect(one.sent[1]?.results).toEqual([{ id, ok: true, freedBytes: 9_000_000_000 }]);
  });

  it("goes quiet for an hour after the person removes the computer", () => {
    const one = mac({ can: [] }, [{ status: 401 }, {}]);
    expect(reporter.tick(one.host, now)).toBe("refused");
    expect(reporter.tick(one.host, now + 60)).toBe("refused");
    expect(one.sent).toHaveLength(1);
    expect(reporter.tick(one.host, now + 3700)).toBe("ok");
  });

  it("reads updates, folders and rules the way the Mac means them", () => {
    const updates = JSON.stringify([
      { "Display Name": "Safari", "Display Version": "26.6" },
      { "Display Name": "Tools", "Display Version": "9.1" },
      { "Display Name": "macOS Tahoe 26.7", "Display Version": "26.7" },
    ]);
    expect(reporter.updatesOf(updates, "26.6")).toEqual(["macOS Tahoe 26.7", "Tools 9.1"]);
    expect(reporter.updatesOf("", "26.6")).toBeNull();
    for (const folder of ["/", "/Users", "relative/x", "/srv/../etc"])
      expect(reporter.allowedRule({ folder }), folder).toBe(false);
    expect(reporter.allowedRule({ folder: "/srv/a" }, ["/srv/a/world"])).toBe(false);
    expect(reporter.allowedRule({ folder: "/srv/ab" }, ["/srv/a"])).toBe(true);
    // Even a rule that asks for nothing to stay keeps the newest.
    const files = [1, 2].map((n) => ({ path: `/a/${n}`, bytes: 1, changed: now - n * 9 * day }));
    const rule = { match: ".", keepNewest: 0, olderThanDays: 0 };
    expect(reporter.clearable(files, rule, now).map(({ path }) => path)).toEqual(["/a/2"]);
  });
});
