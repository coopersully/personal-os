import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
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
  answers: { status?: number; orders?: Order[]; icloud?: unknown }[],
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
    [/^tmutil/, "tmutil: No destinations configured."],
    [/autoLoginUser/, "sam"],
    [/perl/, "sent"],
    [/rm -f/, "gone"],
    [/^ifconfig/, ifconfig],
    [/sudo -n true/, "yes"],
    [/^fdesetup/, "FileVault is Off."],
    [/pwd -P/, "="],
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
      const { status = 200, orders = [], icloud } = answers.shift() ?? {};
      return `${JSON.stringify({ orders, icloud })}\n${status}`;
    }
    const found = [...printed, ...plain].find(([pattern]) => pattern.test(command));
    if (!found) return "";
    // Without links in the way, a folder is where its name says.
    if (found[1] === "=") return `${/ sh '(.*)' 2>/.exec(command)?.[1]}\n`;
    return typeof found[1] === "function" ? found[1]() : found[1];
  };
  const tried = (command: string) => {
    try {
      return sh(command);
    } catch {
      return "";
    }
  };
  return { host: { sh, tried, folder, home: "/Users/sam" }, answers, commands, files, sent };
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
        [/sam\/code/, "10000000\ttotal"],
        [/^df -k \/ /, "/dev/disk3s1 240000000 12000000 40000000"],
        [/SPPowerData/, "Maximum Capacity: 88%"],
      ],
    );
    reporter.tick(one.host, now);
    expect(one.commands.filter((command) => command.includes("nohup"))).toHaveLength(1);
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
          { name: "Projects and tools" },
        ],
      },
      reading: { battery: { healthPercent: 88 } },
    });
  });

  it("offers iCloud files only with iCloud and its settings behind it, and lists when asked", () => {
    const quota: [RegExp, string][] = [[/brctl quota/, "9 bytes of quota remaining"]];
    const one = mac({ can: [] }, [{ icloud: { list: id, changes: [] } }], quota);
    reporter.tick(one.host, now);
    expect(one.sent).toMatchObject([{ reporter: "2", icloudFiles: true, icloudResults: [] }]);
    expect(one.commands.at(-1)).toMatch(
      new RegExp(`reporter.js' names ${id} >/dev/null 2>&1 & echo`),
    );
    const off = mac({ can: [], icloud: false }, [{}], quota);
    reporter.tick(off.host, now);
    const signedOut = mac({ can: [] }, [{}]);
    reporter.tick(signedOut.host, now);
    expect([off, signedOut].map(({ sent }) => sent[0]?.icloudFiles)).toEqual([false, false]);
  });

  it("gives up on iCloud after a while", () => {
    const one = mac({ can: [] }, [{}]);
    reporter.tick(one.host, now);
    const quota = one.commands.find((command) => command.includes("brctl quota")) ?? "";
    // The same command with a program that takes its time, and a shorter wait.
    const slow = quota.replace("alarm 20", "alarm 1").replace("/usr/bin/brctl quota", "sleep 30");
    // Stopped by its own alarm, not by this test's limit.
    expect(spawnSync("sh", ["-c", slow], { timeout: 10_000 }).status).toBe(142);
  });

  it("starts one scan or list at a time and never waits for it", async () => {
    const quota: [RegExp, string][] = [[/brctl quota/, "9 bytes of quota remaining"]];
    const one = mac({ can: [] }, [{ icloud: { list: id, changes: [] } }], quota);
    reporter.tick(one.host, now);
    const started = one.commands.filter((command) => command.includes("nohup"));
    expect(started).toHaveLength(2);
    // The same commands with a reporter that takes its time. A Mac's sh is bash, and it waits for
    // every pipe left open.
    const folder = mkdtempSync(join(tmpdir(), "reporter-jobs-"));
    writeFileSync(join(folder, "reporter.js"), `echo "$1" >> '${folder}/ran'; sleep 4`);
    const start = (command: string) =>
      execFileSync("bash", [
        "--posix",
        "-c",
        command
          .replaceAll("/Users/sam/reporter", folder)
          .replace("/usr/bin/osascript -l JavaScript", "/bin/sh"),
      ]);
    const ran = () => readFileSync(join(folder, "ran"), "utf8").trim().split("\n").sort();
    const before = Date.now();
    for (const command of [...started, ...started]) start(command);
    expect(Date.now() - before).toBeLessThan(3000);
    await vi.waitFor(() => expect(ran()).toHaveLength(2));
    expect(ran()).toEqual(["measure", "names"]);
    // Once it ended, by itself or not, the next one starts.
    process.kill(Number(readFileSync(join(folder, "measure.pid"), "utf8")));
    await vi.waitFor(() => {
      start(started[0] ?? "");
      expect(ran()).toEqual(["measure", "measure", "names"]);
    });
  });

  it("keeps the last size of what it couldn't measure, and tries again the same day", () => {
    const sizes: [RegExp, string | (() => string)][] = [
      [/^ls -1A/, () => home],
      [/sam\/code/, () => projects],
      [/\/Applications/, "30000000\ttotal"],
      [/^df -k \/ /, "/dev/disk3s1 240000000 12000000 40000000"],
    ];
    let [home, projects] = ["code\n", ""];
    const one = mac({ can: [] }, [{}, {}, {}], sizes);
    const stored = () => JSON.parse(one.files.get("measured.json") ?? "");
    const names = () => one.sent.at(-1)?.storage?.items.map(({ name }) => name);
    reporter.measure(one.host, now);
    expect(stored()).toMatchObject({ again: true, missed: ["Projects and tools"] });
    reporter.tick(one.host, now);
    expect(names()).toEqual(["Not measured yet", "Apps", "macOS"]);
    expect(one.commands.filter((command) => command.includes("nohup"))).toHaveLength(1);

    projects = "90000000\ttotal";
    reporter.measure(one.host, now);
    // Neither a scan that was ended nor a home that can't be read may replace a good size.
    for (const [ls, du] of [
      ["code\n", ""],
      ["", "90000000\ttotal"],
    ] as const) {
      [home, projects] = [ls, du];
      reporter.measure(one.host, now + day / 2);
      expect(stored()).toMatchObject({ again: true, missed: [] });
    }
    reporter.tick(one.host, now + day / 2);
    expect(names()).toEqual(["Projects and tools", "Your files and the rest", "Apps", "macOS"]);
    expect(one.commands.filter((command) => command.includes("nohup"))).toHaveLength(2);
  });

  it("says what came of an iCloud change in the same visit", () => {
    const change = {
      id,
      kind: "move",
      from: "/a",
      to: "/../b",
      file: "1",
      size: 1,
      changed: 1,
      undo: false,
    };
    const one = mac({ can: [] }, [{ icloud: { list: null, changes: [change] } }, {}]);
    reporter.tick(one.host, now);
    expect(one.sent[1]?.icloudResults).toEqual([
      { id, undo: false, ok: false, reason: "That path can’t be used." },
    ]);
  });

  it("leaves out the guarded folders of another account's home as well", () => {
    const one = mac(
      { measure: [{ name: "nohmi", path: "/Users/keeper/", as: "keeper" }] },
      [],
      [
        [/ls -1A '\/Users\/keeper'/, "Desktop\nDocuments\nLibrary\n.Trash\n.colima\nnohmi\n"],
        [/keeper\/nohmi'/, "36000000\ttotal"],
      ],
    );
    reporter.measure(one.host, now);
    const [listed, sized] = one.commands.filter((command) => command.includes("/Users/keeper"));
    expect(listed).toBe("sudo -n -H -u 'keeper' ls -1A '/Users/keeper'");
    expect(sized).toContain("'/Users/keeper/.colima' '/Users/keeper/nohmi'");
    expect(sized).not.toMatch(/Desktop|Documents|Library|Trash/);
  });

  it("counts a named folder inside the person's own home once", () => {
    const one = mac(
      {
        measure: [
          { name: "Game server", path: "/Users/sam/server/world" },
          { name: "Simulators", path: "/Users/sam/Library/Developer/CoreSimulator" },
          { name: "No folder" },
          { name: "Everyone", path: "/Users/" },
        ],
      },
      [],
      [
        [/^ls -1A/, "server\ncode\n"],
        [/sam\/server\/world'/, "10000000\ttotal"],
        [/CoreSimulator'/, "5000000\ttotal"],
        [/sam\/code'/, "30000000\ttotal"],
      ],
    );
    reporter.measure(one.host, now);
    expect(JSON.parse(one.files.get("measured.json") ?? "").items).toEqual([
      { name: "Game server", bytes: 10_240_000_000 },
      { name: "Simulators", bytes: 5_120_000_000 },
      { name: "Projects and tools", bytes: 15_360_000_000 },
    ]);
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
    const packets = one.commands.filter((command) => command.includes("echo sent"));
    expect(packets).toHaveLength(1);
    expect(packets[0]).toMatch(
      /^sudo -n \/usr\/bin\/perl .* 02:00:00:00:00:09 192\.0\.2\.255 && echo sent$/,
    );
    expect(one.sent[1]?.results).toEqual([{ id, ok: true }]);

    // An address on a network this Mac isn't on never gets a packet of its own.
    const elsewhere = [{ mac: "02:00:00:00:00:09", broadcast: "198.51.100.7" }];
    const away = mac({ can: ["wake"] }, [{ orders: [{ id, kind: "wake", wake: elsewhere }] }, {}]);
    reporter.tick(away.host, now);
    const packet = away.commands.find((command) => command.includes("echo sent"));
    expect(packet).toContain("02:00:00:00:00:09 255.255.255.255 && echo sent");
    expect(packet).not.toContain("198.51.100.7");

    const blocked = mac(
      { can: ["wake"] },
      [{ orders: [{ id, kind: "wake", wake }] }, {}],
      [[/perl/, ""]],
    );
    reporter.tick(blocked.host, now);
    expect(blocked.sent[1]?.results).toEqual([
      { id, ok: false, reason: "macOS didn’t let it reach the home network." },
    ]);
  });

  it("sends a wake-up packet for real, and says so when nothing could be sent", () => {
    const wake = [{ mac: "02:00:00:00:00:09", broadcast: "127.255.255.255" }];
    const loop = ifconfig.replace("192.0.2.255", "127.255.255.255");
    const one = mac(
      { can: ["wake"] },
      [{ orders: [{ id, kind: "wake", wake }] }, {}],
      [[/^ifconfig/, loop]],
    );
    reporter.tick(one.host, now);
    const command = one.commands
      .find((line) => line.includes("echo sent"))
      ?.replace(/^sudo -n /, "");
    expect(execFileSync("sh", ["-c", command ?? ""], { encoding: "utf8" })).toBe("sent\n");
    const nowhere = command?.replaceAll(/127\.255\.255\.255|255\.255\.255\.255/g, "0.0.0.300");
    expect(spawnSync("sh", ["-c", nowhere ?? ""]).status).not.toBe(0);
  });

  it("won't offer a restart that would wait for a FileVault password", () => {
    const locked = mac({ can: ["restart"] }, [{}], [[/^fdesetup/, "FileVault is On."]]);
    reporter.tick(locked.host, now);
    expect(locked.sent[0]?.can).toEqual([]);
    const signedOut = mac({ can: ["restart"] }, [{}], [[/autoLoginUser/, ""]]);
    reporter.tick(signedOut.host, now);
    expect(signedOut.sent[0]?.can).toEqual([]);
    const unchecked = mac({ can: ["restart_nohmi"], nohmi: { restart: "again" } }, [{}]);
    reporter.tick(unchecked.host, now);
    expect(unchecked.sent[0]?.can).toEqual([]);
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
    let looks = 0;
    const one = mac(
      settings,
      [{ orders: [{ id, kind: "clear", digest }] }, {}],
      [
        // By the time the person says yes, one of the two has been written to again.
        [
          /^find .*'\/srv\/copies'/,
          () => (looks++ ? listed.replace("8000000000", "8000000001") : listed),
        ],
      ],
    );
    reporter.tick(one.host, now);
    expect(one.sent[0]?.cleanup).toMatchObject({
      digest,
      label: "old copies",
      bytes: 17_000_000_000,
      files: [{ name: "it's old.tar" }, { name: "older.tar" }],
    });
    const removals = one.commands.filter((command) => command.includes("rm -f"));
    expect(removals).toHaveLength(1);
    expect(removals[0]).toMatch(/ sh '\/srv\/copies\/it'\\''s old\.tar' '9000000000 \d+'$/);
    expect(one.commands.filter((command) => /^find .*srv\/keep/.test(command))).toEqual([]);
    expect(one.sent[1]?.results).toEqual([{ id, ok: true, freedBytes: 9_000_000_000 }]);
  });

  describe("clearing", () => {
    const old = `9000000000 ${now - 20 * day} /srv/copies/a.tar`;
    const older = `8000000000 ${now - 30 * day} /srv/copies/b.tar`;
    const listed = [`1 ${now - day} /srv/copies/new.tar`, old, older].join("\n");
    const rule = { label: "old copies", folder: "/srv/copies", match: "\\.tar$", olderThanDays: 7 };
    const clear = (after: unknown, printed: [RegExp, string][] = []) => {
      const one = mac(
        { can: ["clear"], cleanups: [rule] },
        [{}, {}, {}],
        [...printed, [/^find .*copies/, listed]],
      );
      reporter.tick(one.host, now);
      one.files.set("settings.json", JSON.stringify(after));
      one.answers.unshift({ orders: [{ id, kind: "clear", digest }] });
      reporter.tick(one.host, now + 60);
      return one.sent.flatMap(({ results }) => results);
    };

    it("goes by today's settings, not those of the day the list was made", () => {
      const other = { ...rule, folder: "/srv/other" };
      const stricter = { ...rule, olderThanDays: 25 };
      const nothing = [{ id, ok: false, reason: expect.stringContaining("already gone") }];
      expect(clear({ can: ["clear"], cleanups: [other] })).toEqual(nothing);
      expect(clear({ can: ["clear"], cleanups: [stricter] })).toEqual([
        { id, ok: true, freedBytes: 8_000_000_000 },
      ]);
      expect(clear({ can: ["clear"], cleanups: [rule], never: ["/srv/Copies/"] })).toEqual([
        { id, ok: false, reason: "There is no such list." },
      ]);
    });

    it("won't follow a link to a folder that must be left alone", () => {
      const nothing = [{ id, ok: false, reason: expect.stringContaining("already gone") }];
      const strict = { can: ["clear"], cleanups: [rule], never: ["/srv/world"] };
      // The folder on offer is a link into the protected one, or the protected name leads to it.
      for (const [name, place] of [
        ["copies", "/srv/world/backups"],
        ["world", "/srv/copies"],
      ] as const) {
        let links = false;
        const one = mac(
          { ...strict, never: [] },
          [{}, { orders: [{ id, kind: "clear", digest }] }, {}],
          [
            [new RegExp(`pwd -P.*/srv/${name}'`), () => (links ? `${place}\n` : `/srv/${name}\n`)],
            [/^find .*copies/, listed],
          ],
        );
        reporter.tick(one.host, now);
        links = true;
        one.files.set("settings.json", JSON.stringify(strict));
        reporter.tick(one.host, now + 60);
        expect(one.sent.flatMap(({ results }) => results)).toEqual(nothing);
        expect(one.commands.join("\n")).not.toContain("rm -f");
      }
    });

    it("clears nothing while a folder to leave alone can't be opened", () => {
      let opens = true;
      const one = mac(
        { can: ["clear"], cleanups: [rule], never: ["/srv/world"] },
        [{}, { orders: [{ id, kind: "clear", digest }] }, {}],
        [
          [/pwd -P.*\/srv\/world'/, () => (opens ? "/srv/world\n" : "")],
          [/^find .*copies/, listed],
        ],
      );
      reporter.tick(one.host, now);
      expect(one.sent[0]?.cleanup).not.toBeNull();
      opens = false;
      reporter.tick(one.host, now + 60);
      reporter.tick(one.host, now + 2 * day);
      expect(one.commands.join("\n")).not.toContain("rm -f");
      expect(one.sent.at(-1)?.cleanup ?? null).toBeNull();
    });

    it("goes by settings the person changed while an earlier order ran", () => {
      const one = mac(
        { can: ["wake", "clear"], cleanups: [rule] },
        [
          {
            orders: [
              { id, kind: "wake", wake: [] },
              { id, kind: "clear", digest },
            ],
          },
          {},
        ],
        [[/^find .*copies/, listed]],
      );
      const { sh } = one.host;
      const changed = {
        ...one.host,
        sh: (command: string) => {
          // The first result is saved right after the first order.
          if (command.includes('"ok":false')) one.files.set("settings.json", '{"can":["wake"]}');
          return sh(command);
        },
      };
      reporter.tick(changed, now);
      expect(one.sent[1]?.results).toMatchObject([
        { ok: false },
        { ok: false, reason: "This Mac isn’t set up to do that." },
      ]);
    });

    it("offers at most as many files as the person can read", () => {
      const many = Array.from(
        { length: 260 },
        (_, n) => `100000000 ${now - (20 + n) * day} /srv/copies/${n}.tar`,
      ).join("\n");
      const one = mac({ can: ["clear"], cleanups: [rule] }, [{}], [[/^find .*copies/, many]]);
      reporter.tick(one.host, now);
      expect(one.sent[0]?.cleanup?.files).toHaveLength(200);
    });

    it("says what it freed when one file couldn't be cleared", () => {
      expect(clear({ can: ["clear"], cleanups: [rule] }, [[/rm -f .*a\.tar/, ""]])).toEqual([
        { id, ok: true, freedBytes: 8_000_000_000 },
      ]);
    });

    it("takes back its offer once it may no longer clear, and survives a rule it can't read", () => {
      const off = mac({ can: ["wake"] }, [{}]);
      reporter.tick(off.host, now);
      expect(off.sent[0]?.cleanup).toBeNull();
      const broken = mac({ can: ["clear"], cleanups: [{ ...rule, match: "(" }] }, [{}]);
      expect(reporter.tick(broken.host, now)).toBe("ok");
      expect(broken.commands.join("\n")).toContain("last-error.txt");
    });
  });

  it("looks for a cleanup again when nohmi could not be reached", () => {
    const cleanups = [{ label: "old", folder: "/srv/copies", match: "." }];
    const one = mac({ can: ["clear"], cleanups }, []);
    const offline = {
      ...one.host,
      tried: (command: string) =>
        command.startsWith("curl")
          ? "\n000curl: (6) Could not resolve host\n"
          : one.host.tried(command),
    };
    expect(reporter.tick(offline, now)).toBe("status 0");
    expect(JSON.parse(one.files.get("state.json") ?? "")).toMatchObject({ cleanupAt: 0 });
    expect(one.commands.find((command) => command.includes("last-error.txt"))).toContain(
      "Could not resolve host",
    );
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
      { "Display Name": "macOS Tahoe 26.6", "Display Version": "26.6" },
      { "Display Name": "macOS Tahoe 26.7", "Display Version": "26.7" },
    ]);
    expect(reporter.updatesOf(updates, "26.6")).toEqual([
      "macOS Tahoe 26.7",
      "Safari 26.6",
      "Tools 9.1",
    ]);
    expect(reporter.updatesOf("", "26.6")).toBeNull();
    for (const folder of ["/", "/Users", "relative/x", "/srv/../etc", "/System/Volumes/Data/x"])
      expect(reporter.allowedRule({ folder }), folder).toBe(false);
    expect(reporter.allowedRule({ folder: "/srv/a" }, ["/srv/a/world"])).toBe(false);
    expect(reporter.allowedRule({ folder: "/srv/ab" }, ["/srv/a"])).toBe(true);
    for (const [folder, never] of [
      ["/srv/keep/inside", "/srv/keep/"],
      ["/srv/./keep/x", "/srv/keep"],
      ["/srv//keep/x", "/srv/keep"],
      ["/Srv/Keep/x", "/srv/keep"],
      ["/srv/a/..", "/other/b"],
      // A list it can't read for certain protects everything.
      ["/Users/sam/Documents/x", "~/Documents"],
    ] as const)
      expect(reporter.allowedRule({ folder }, [never]), `${folder} ${never}`).toBe(false);
    // Even a rule that asks for nothing to stay keeps the newest.
    const files = [1, 2].map((n) => ({ path: `/a/${n}`, bytes: 1, changed: now - n * 9 * day }));
    const rule = { match: ".", keepNewest: 0, olderThanDays: 0 };
    expect(reporter.clearable(files, rule, now).map(({ path }) => path)).toEqual(["/a/2"]);
  });
});

// The same script a PC runs, with Windows itself played by a few stand-in commands.
const hasPowerShell = spawnSync("pwsh", ["-NoProfile", "-Command", "exit 0"]).status === 0;
describe.skipIf(!hasPowerShell)("the Windows reporter", () => {
  const windows = (cards: number, titles: string[]) => {
    const folder = mkdtempSync(join(tmpdir(), "nohmi-reporter-"));
    const script = readFileSync(
      resolve(process.cwd(), "apps/api/reporter/reporter-windows.ps1"),
      "utf8",
    );
    // Only the way Windows writes a path is changed.
    writeFileSync(
      join(folder, "reporter.ps1"),
      script.replaceAll(/(\$folder|\$PSScriptRoot)\\/g, "$1/"),
    );
    writeFileSync(join(folder, "token"), "secret");
    writeFileSync(join(folder, "settings.json"), '{"can":["restart"]}');
    writeFileSync(
      join(folder, "run.ps1"),
      `$env:SystemDrive = 'C:'
function global:Get-NetAdapter { param([switch]$Physical) foreach ($n in 1..9) { if ($n -le ${cards}) { [pscustomobject]@{ Status = 'Up'; ifIndex = $n; MacAddress = "02-00-00-00-00-0$n" } } } }
function global:Get-NetIPAddress { param($InterfaceIndex, $AddressFamily, $ErrorAction) [pscustomobject]@{ IPAddress = '192.0.2.10'; PrefixLength = 24 } }
function global:Get-CimInstance { param($ClassName, $Filter, $ErrorAction)
  switch ($ClassName) {
    Win32_OperatingSystem { [pscustomobject]@{ TotalVisibleMemorySize = 16000000; FreePhysicalMemory = 8000000; Caption = 'Microsoft Windows 11 Pro'; BuildNumber = '26200'; LastBootUpTime = (Get-Date).AddHours(-3) } }
    Win32_LogicalDisk { [pscustomobject]@{ Size = [uint64]500000000000; FreeSpace = [uint64]200000000000 } }
    Win32_Processor { [pscustomobject]@{ LoadPercentage = [uint16]12 } } } }
$global:titles = ConvertFrom-Json '${JSON.stringify(titles)}'
function global:New-Object { param($TypeName, $ComObject)
  if (-not $ComObject) { return Microsoft.PowerShell.UtilityNew-Object $TypeName }
  $session = [pscustomobject]@{}
  $session | Add-Member ScriptMethod CreateUpdateSearcher {
    $searcher = [pscustomobject]@{}
    $searcher | Add-Member ScriptMethod Search { param($query) [pscustomobject]@{ Updates = @($global:titles | ForEach-Object { [pscustomobject]@{ Title = $_ } }) } }
    $searcher }
  $session }
function global:Invoke-RestMethod { param($Method, $TimeoutSec, $ContentType, $Body, $Headers, $Uri) [Console]::WriteLine([Text.Encoding]::UTF8.GetString($Body)); [pscustomobject]@{ orders = @() } }
& "$PSScriptRoot/reporter.ps1"
& "$PSScriptRoot/reporter.ps1"
`,
    );
    const printed = execFileSync("pwsh", ["-NoProfile", "-File", join(folder, "run.ps1")], {
      encoding: "utf8",
    });
    return printed
      .trim()
      .split("\n")
      .map((line) => computerReportSchema.parse(JSON.parse(line)));
  };

  it("sends what nohmi accepts, whatever the number of network cards and updates", () => {
    const one = windows(1, ["Mise à jour"]);
    expect(one).toHaveLength(2);
    for (const report of one)
      expect(report).toMatchObject({
        can: ["restart"],
        wake: [{ mac: "02:00:00:00:00:01", broadcast: "192.0.2.255" }],
        reading: { osVersion: "Windows 11 Pro 26200", updates: ["Mise à jour"] },
      });
    const [none] = windows(0, []);
    expect(none).toMatchObject({ wake: [], reading: { updates: [] } });
    expect(windows(2, ["a", "b"])[1]).toMatchObject({
      wake: [{}, {}],
      reading: { updates: ["a", "b"] },
    });
  }, 60_000);

  it("reads what it saved the way it saved it, on the PowerShell Windows comes with", () => {
    const script = readFileSync(
      resolve(process.cwd(), "apps/api/reporter/reporter-windows.ps1"),
      "utf8",
    );
    expect(script).toMatch(/Get-Content .* -Encoding UTF8 \| ConvertFrom-Json/);
  });
});
