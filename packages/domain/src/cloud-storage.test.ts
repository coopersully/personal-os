import {
  type CloudAccount,
  type CloudChange,
  changeCloudFilesInputSchema,
  cloudChangeTitle,
  cloudFillsSoon,
  cloudHeadline,
  cloudOutlook,
  connectCloudInputSchema,
  formatStorage,
  guessICloudPlan,
  updateCloudAccountInputSchema,
} from "./cloud-storage.js";

const MB = 1024 ** 2;
const GB = 1024 ** 3;
const today = "2026-12-25";
const day = (back: number) =>
  new Date(Date.parse(today) - back * 86_400_000).toISOString().slice(0, 10);
const readings = (days: number, used: (index: number) => number) =>
  Array.from({ length: days }, (_, index) => ({
    day: day(days - 1 - index),
    usedBytes: used(index),
  }));

it("writes sizes the way providers do", () => {
  expect([0, 5, 600 * MB, 1.25 * GB, 76.4 * GB, 1023.9 * GB, 2048 * GB].map(formatStorage)).toEqual(
    ["0 GB", "Under 1 MB", "600 MB", "1.3 GB", "76 GB", "1 TB", "2 TB"],
  );
});

it("guesses the smallest iCloud plan that holds what is left", () => {
  expect(guessICloudPlan(1)).toBe(5 * GB);
  expect(guessICloudPlan(51 * GB)).toBe(200 * GB);
  expect(guessICloudPlan(99 * 1024 * GB)).toBe(99 * 1024 * GB);
});

it("names a fill-up day only when the readings support one", () => {
  expect(cloudOutlook([], GB)).toEqual({ state: "unknown", fillsOn: null });
  expect(
    cloudOutlook(
      readings(30, () => 1),
      null,
    ).state,
  ).toBe("unknown");
  expect(
    cloudOutlook(
      readings(6, (index) => index),
      100,
    ).state,
  ).toBe("unknown");
  expect(
    cloudOutlook(
      readings(3, () => 100),
      100,
    ).state,
  ).toBe("full");
  expect(
    cloudOutlook(
      readings(30, () => 50),
      100,
    ).state,
  ).toBe("roomy");
  expect(
    cloudOutlook(
      readings(30, (index) => 100 - index),
      200,
    ).state,
  ).toBe("roomy");
  expect(
    cloudOutlook(
      readings(30, (index) => index),
      39,
    ),
  ).toEqual({ state: "filling", fillsOn: "2027-01-04" });
  // One large upload does not change the pace.
  expect(
    cloudOutlook(
      readings(31, (index) => index + (index > 20 ? 500 : 0)),
      540,
    ),
  ).toEqual({ state: "filling", fillsOn: "2027-01-04" });
});

const account = (input: Partial<CloudAccount> = {}): CloudAccount => ({
  id: "11111111-1111-4111-8111-111111111111",
  provider: "google",
  label: null,
  detail: "totals",
  agentAccess: "off",
  grantedAccess: "off",
  status: "ready",
  readAt: "2026-12-25T10:00:00.000Z",
  readBy: null,
  names: null,
  totalBytes: 100,
  totalIsGuess: false,
  usedBytes: 50,
  freeBytes: 50,
  parts: [],
  outlook: { state: "roomy", fillsOn: null },
  history: [],
  lastChangedOn: null,
  cost: null,
  ...input,
});
const fills = (fillsOn: string, input: Partial<CloudAccount> = {}) =>
  account({ outlook: { state: "filling", fillsOn }, ...input });

it("says the worst first, and calm only when it is true", () => {
  const headline = (...accounts: CloudAccount[]) => cloudHeadline(accounts, today);
  expect(cloudFillsSoon(fills("2027-01-08"), today)).toBe(true);
  expect(cloudFillsSoon(fills("2027-01-09"), today)).toBe(false);
  const signedOut = account({ provider: "dropbox", status: "reconnect" });
  expect(
    headline(
      signedOut,
      fills("2027-01-01"),
      account({ provider: "icloud", outlook: { state: "full", fillsOn: null } }),
    ),
  ).toEqual({
    title: "iCloud is full",
    detail: "Your photos and backups stop saving.",
    trouble: true,
  });
  expect(
    headline(signedOut, fills("2027-01-08"), fills("2027-01-02", { provider: "icloud" })),
  ).toMatchObject({
    title: "iCloud fills up January 2",
    detail: "Then your photos and backups stop saving.",
  });
  expect(headline(signedOut, account())).toMatchObject({ title: "Sign in to Dropbox again" });
  expect(headline(account({ readAt: null }))).toMatchObject({ title: "Reading your storage" });
  expect(headline(fills("2027-06-02"), fills("2027-05-01", { provider: "icloud" }))).toEqual({
    title: "Room for now",
    detail: "At this pace iCloud fills up May 1.",
    trouble: false,
  });
  expect(headline(account())).toMatchObject({ detail: "In Google, for at least a year." });
  expect(headline(account(), account())).toMatchObject({ detail: "In both, for at least a year." });
  expect(headline(account({ outlook: { state: "unknown", fillsOn: null } }))).toMatchObject({
    title: "Plenty of room",
    detail: "nohmi names a date after a week of readings.",
  });
  expect(headline(account({ readAt: null, status: "unreachable" }))).toMatchObject({
    title: "Couldn’t read your storage yet",
  });
});

it("doesn't call it roomy on little room or an old reading", () => {
  const headline = (...accounts: CloudAccount[]) => cloudHeadline(accounts, today);
  const tight = { totalBytes: 100 * GB, freeBytes: 6 * GB };
  expect(headline(account({ provider: "dropbox" }), account(tight))).toEqual({
    title: "Google has 6 GB left",
    detail: "Of 100 GB.",
    trouble: false,
  });
  expect(headline(fills("2027-03-01", tight)).detail).toBe("At this pace it fills up March 1.");
  const old = account({ provider: "icloud", readAt: "2026-12-20T10:00:00.000Z" });
  expect(headline(old)).toMatchObject({ title: "Last read December 20" });
  expect(headline(old, account())).toMatchObject({
    detail: "In Google. nohmi has no recent reading of iCloud.",
  });
  expect(headline(old, account(), account({ provider: "dropbox" }))).toMatchObject({
    detail: "In Google and Dropbox. nohmi has no recent reading of iCloud.",
  });
  // Its day has passed, and nothing says whether it really filled up.
  for (const outlook of [
    { state: "filling", fillsOn: "2026-12-22" } as const,
    { state: "full", fillsOn: null } as const,
  ]) {
    expect(cloudFillsSoon({ ...old, outlook }, today)).toBe(false);
    expect(headline({ ...old, outlook })).toMatchObject({ title: "Last read December 20" });
  }
  // Two at one provider go by their addresses.
  const work = account({ ...tight, id: "22222222-2222-4222-8222-222222222222", label: "a@b.test" });
  expect(headline(account(), work)).toMatchObject({ title: "a@b.test has 6 GB left" });
});

it("titles what was done to files", () => {
  const change = (
    status: CloudChange["status"],
    ...files: [string, string | null][]
  ): CloudChange => ({
    id: "11111111-1111-4111-8111-111111111111",
    accountId: "11111111-1111-4111-8111-111111111111",
    provider: "dropbox",
    askedBy: null,
    reason: "Tidy",
    status,
    canUndo: false,
    bytes: 0,
    createdAt: "2026-12-25T10:00:00.000Z",
    files: files.map(([from, to]) => ({
      name: from.slice(from.lastIndexOf("/") + 1),
      size: 0,
      from,
      to,
      status,
      problem: null,
    })),
  });
  expect(cloudChangeTitle(change("done", ["/a.txt", "/b.txt"]))).toBe("Renamed a.txt in Dropbox");
  expect(cloudChangeTitle(change("done", ["/a", "/B/a"], ["/c", null]))).toBe(
    "Moved 2 files in Dropbox",
  );
  expect(cloudChangeTitle(change("declined", ["/a", null]))).toBe("Kept a in Dropbox");
  const mixed = change("done", ["/a", "/B/a"], ["/c", "/B/c"], ["/d", null]);
  if (mixed.files[2]) mixed.files[2].status = "failed";
  expect(cloudChangeTitle(mixed)).toBe("Moved 2 files in Dropbox, 1 didn’t work");
  expect(cloudChangeTitle(change("waiting", ["/a", null]))).toBe("Putting a in Dropbox’s trash");
  expect(cloudChangeTitle(change("failed", ["/a", null]))).toBe(
    "Couldn’t put a in Dropbox’s trash",
  );
  expect(cloudChangeTitle(change("failed", ["/a", "/b"]))).toBe("Couldn’t rename a in Dropbox");
  expect(cloudChangeTitle(change("undone", ["/a", "/B/a"]))).toBe("Undone: moved a in Dropbox");
  expect(cloudChangeTitle(change("undoing", ["/a", "/B/a"]))).toBe("Undoing: moved a in Dropbox");
});

it("refuses what a provider or the person never offered", () => {
  expect(connectCloudInputSchema.parse({ provider: "google" }).reach).toBe("totals");
  expect(connectCloudInputSchema.safeParse({ provider: "google", reach: "change" }).success).toBe(
    false,
  );
  expect(updateCloudAccountInputSchema.safeParse({}).success).toBe(false);
  const files = (...ids: string[]) =>
    changeCloudFilesInputSchema.safeParse({
      accountId: account().id,
      reason: "Tidy",
      files: ids.map((id) => ({ id, trash: true })),
    }).success;
  expect(files("a", "b")).toBe(true);
  expect(files("a", "a")).toBe(false);
});
