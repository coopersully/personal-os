// Vite vs Expo web performance benchmark (NOH-144). Requires `pnpm exec tsx e2e/perf/host.ts`.
//
//   pnpm exec tsx e2e/perf/benchmark.ts [--out e2e/perf/results/latest.json]
//     PERF_SAMPLES=5 PERF_ARTIFACTS=vite,expo PERF_PROFILES=desktop,mobile
//     PERF_ROUTES=today,mail,calendar,finance PERF_STATES=cold,warm
//
// Each sample uses a fresh browser context signed in through the API (sign-in is not timed).
// cold: service workers blocked, empty HTTP cache. warm: the same route was loaded once in the
// context, its service worker is active and controlling, then the route is opened in a new page.
// "usable" means the route's stable selector is visible, enabled and accepts a trial click.
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import {
  type Browser,
  type BrowserContext,
  type CDPSession,
  chromium,
  type Locator,
  type Page,
} from "@playwright/test";
import { qaFixtureAccounts } from "../../apps/api/src/qa-fixtures.js";
import {
  type Artifact,
  type DeviceProfile,
  deviceProfiles,
  fixtureAccount,
  perfOrigins,
  samplesPerCell,
} from "./profiles.js";

type RouteKey = "today" | "mail" | "calendar" | "finance";
type State = "cold" | "warm";
type Fixture = { threadId: string; accountId: string };

type RouteSpec = {
  key: RouteKey;
  path: (fixture: Fixture) => string;
  /** Which renderer owns the URL inside the Expo export (docs/engineering/expo-route-inventory.md). */
  expoOwner: "expo" | "web-compat";
  /** Every locator must be visible; the last must also be enabled and accept a trial click. */
  usable: (page: Page, artifact: Artifact) => Locator[];
};

// The Expo route's content: the compatibility web host's Expo slot, or the Expo-native shell's
// main region (NOH-140). Either keeps the docked manager pane out of the match.
const expoWorkspace = (page: Page) => page.locator(".expo-workspace-content, main").first();

const routes: RouteSpec[] = [
  {
    key: "today",
    path: () => "/today",
    expoOwner: "expo",
    usable: (page, artifact) =>
      artifact === "vite"
        ? [page.getByRole("region", { name: "Today briefing" })]
        : [expoWorkspace(page).getByRole("button", { name: "Cards", exact: true })],
  },
  {
    key: "mail",
    // A-M2: thread + account is Expo-owned.
    path: ({ threadId, accountId }) => `/mail?thread=${threadId}&account=${accountId}`,
    expoOwner: "expo",
    // Both: the first message from Maya Chen is rendered (messages loaded), then the thread's
    // primary action. Vite shows Reply inline; Expo puts it behind "Conversation actions".
    usable: (page, artifact) => [
      artifact === "vite"
        ? page.getByRole("button", { name: /^Collapse message from Maya Chen/ }).first()
        : page.getByText("maya@example.com").first(),
      artifact === "vite"
        ? page.getByRole("button", { name: "Reply", exact: true }).first()
        : expoWorkspace(page).getByRole("button", { name: "Conversation actions" }).first(),
    ],
  },
  {
    key: "calendar",
    // The Expo Calendar owns the week view (`owns("/calendar", "?view=week")`).
    path: () => "/calendar?view=week",
    expoOwner: "expo",
    usable: (page) => [
      page.getByRole("button", { name: /Dinner with Maya/ }).first(),
      // "Next week" is hidden on the phone layout; the create control exists on both. Vite
      // calls it "Create event", the Expo Calendar "New event".
      page.getByRole("button", { name: /^(Create|New) event$/ }).first(),
    ],
  },
  {
    key: "finance",
    // A-F8: the transaction table is the largest Finance table in demo-full and renders the same
    // compatibility web table on both artifacts. The Expo-owned spending list
    // (/finances/spending?mode=Transactions) has no Vite equivalent: Vite ignores `mode` there.
    path: () => "/finances/transactions",
    expoOwner: "web-compat",
    usable: (page) => [page.getByRole("button", { name: "Open FIGMA transaction" }).first()],
  },
];

type RequestRecord = {
  url: string;
  type: string;
  fromServiceWorker: boolean;
  fromCache: boolean;
  encoded: number;
  decoded: number;
  finished: boolean;
};

export type Sample = {
  artifact: Artifact;
  profile: DeviceProfile["name"];
  route: RouteKey;
  state: State;
  usableMs: number;
  fcpMs: number | null;
  scriptMs: number;
  requests: number;
  transferBytes: number;
  jsTransferBytes: number;
  jsDecodedBytes: number;
  apiTransferBytes: number;
  swServedRequests: number;
};

export type SwInstall = {
  artifact: Artifact;
  requests: number;
  transferBytes: number;
  decodedBytes: number;
  installMs: number;
  activeAfterNavigationMs: number;
};

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}
function list<T extends string>(env: string | undefined, all: readonly T[]): T[] {
  return env ? (env.split(",") as T[]).filter((item) => all.includes(item)) : [...all];
}

const account = qaFixtureAccounts.find((candidate) => candidate.key === fixtureAccount);
if (!account) throw new Error(`Missing ${fixtureAccount} fixture.`);

async function signIn(context: BrowserContext, origin: string): Promise<void> {
  const response = await context.request.post(`${origin}/v1/auth/login`, {
    data: { email: account?.email, password: account?.password },
    headers: { origin },
  });
  if (!response.ok()) throw new Error(`Sign-in failed: ${response.status()}`);
  const me = await context.request.get(`${origin}/v1/me`);
  if (!me.ok()) throw new Error(`Session cookie was not accepted: ${me.status()}`);
}

async function resolveFixture(browser: Browser): Promise<Fixture> {
  const context = await browser.newContext();
  try {
    await signIn(context, perfOrigins.vite);
    const response = await context.request.get(
      `${perfOrigins.vite}/v1/mail/thread-summaries?mailboxRole=inbox&limit=1`,
    );
    const thread = (await response.json()).threads?.[0];
    if (!thread?.id) throw new Error("demo-full has no inbox thread.");
    const accountId = thread.accountId ?? thread.mailAccountId ?? thread.account?.id;
    if (!accountId) throw new Error(`Thread summary has no account id: ${JSON.stringify(thread)}`);
    return { threadId: thread.id, accountId };
  } finally {
    await context.close();
  }
}

async function instrument(page: Page, profile: DeviceProfile) {
  const cdp: CDPSession = await page.context().newCDPSession(page);
  const records = new Map<string, RequestRecord>();
  await cdp.send("Network.enable");
  await cdp.send("Performance.enable");
  if (profile.network) {
    await cdp.send("Network.emulateNetworkConditions", { offline: false, ...profile.network });
  }
  if (profile.cpuSlowdown > 1) {
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: profile.cpuSlowdown });
  }
  cdp.on("Network.responseReceived", (event) => {
    records.set(event.requestId, {
      url: event.response.url,
      type: event.type ?? "Other",
      fromServiceWorker: Boolean(event.response.fromServiceWorker),
      fromCache: Boolean(event.response.fromDiskCache || event.response.fromPrefetchCache),
      encoded: 0,
      decoded: records.get(event.requestId)?.decoded ?? 0,
      finished: false,
    });
  });
  cdp.on("Network.dataReceived", (event) => {
    const record = records.get(event.requestId);
    if (record) record.decoded += event.dataLength;
  });
  cdp.on("Network.loadingFinished", (event) => {
    const record = records.get(event.requestId);
    if (record) {
      record.encoded = event.encodedDataLength;
      record.finished = true;
    }
  });
  cdp.on("Network.requestServedFromCache", (event) => {
    const record = records.get(event.requestId);
    if (record) record.fromCache = true;
  });
  return { cdp, records };
}

async function waitUsable(locators: Locator[], timeout: number): Promise<void> {
  for (const item of locators) await item.waitFor({ state: "visible", timeout });
  const locator = locators.at(-1);
  if (!locator) throw new Error("A route needs a usable selector.");
  const deadline = Date.now() + timeout;
  while (!(await locator.isEnabled())) {
    if (Date.now() > deadline) throw new Error("Usable selector stayed disabled.");
    await new Promise((done) => setTimeout(done, 25));
  }
  await locator.click({ trial: true, timeout });
}

async function measure(
  page: Page,
  artifact: Artifact,
  route: RouteSpec,
  fixture: Fixture,
  profile: DeviceProfile,
  state: State,
): Promise<Sample> {
  const { cdp, records } = await instrument(page, profile);
  const origin = perfOrigins[artifact];
  const started = Date.now();
  await page.goto(`${origin}${route.path(fixture)}`, { waitUntil: "commit", timeout: 120_000 });
  await waitUsable(route.usable(page, artifact), 60_000);
  const usableMs = Date.now() - started;
  const metrics = await cdp.send("Performance.getMetrics");
  const scriptSeconds = metrics.metrics.find((metric) => metric.name === "ScriptDuration")?.value;
  const fcpMs = await page.evaluate(
    () => performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? null,
  );
  const all = [...records.values()].filter((record) => !record.url.startsWith("data:"));
  const isApi = (record: RequestRecord) => /\/(v1|health)\//.test(new URL(record.url).pathname);
  const js = all.filter((record) => record.type === "Script" && !isApi(record));
  const sum = (items: RequestRecord[], key: "encoded" | "decoded") =>
    items.reduce((total, record) => total + record[key], 0);
  await cdp.detach().catch(() => undefined);
  return {
    artifact,
    profile: profile.name,
    route: route.key,
    state,
    usableMs,
    fcpMs: fcpMs === null ? null : Math.round(fcpMs),
    scriptMs: Math.round((scriptSeconds ?? 0) * 1000),
    requests: all.length,
    transferBytes: sum(
      all.filter((record) => !isApi(record)),
      "encoded",
    ),
    jsTransferBytes: sum(js, "encoded"),
    jsDecodedBytes: sum(js, "decoded"),
    apiTransferBytes: sum(all.filter(isApi), "encoded"),
    swServedRequests: all.filter((record) => record.fromServiceWorker).length,
  };
}

async function waitForControllingWorker(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  if (!(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)))) {
    await page.reload({ waitUntil: "load" });
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), null, {
      timeout: 60_000,
    });
  }
}

async function sample(
  browser: Browser,
  artifact: Artifact,
  route: RouteSpec,
  fixture: Fixture,
  profile: DeviceProfile,
  state: State,
): Promise<Sample> {
  const context = await browser.newContext({
    ...profile.context,
    serviceWorkers: state === "cold" ? "block" : "allow",
  });
  try {
    await signIn(context, perfOrigins[artifact]);
    if (state === "warm") {
      const primer = await context.newPage();
      await primer.goto(`${perfOrigins[artifact]}${route.path(fixture)}`, { timeout: 120_000 });
      await waitUsable(route.usable(primer, artifact), 120_000);
      await waitForControllingWorker(primer);
      await primer.close();
    }
    const page = await context.newPage();
    return await measure(page, artifact, route, fixture, profile, state);
  } finally {
    await context.close();
  }
}

const rawSizes = new Map<string, Promise<number>>();
/** Uncompressed size of a static response, fetched once outside the browser. */
function rawSize(url: string): Promise<number> {
  let size = rawSizes.get(url);
  if (!size) {
    size = fetch(url, { headers: { "accept-encoding": "identity" } })
      .then((response) => response.arrayBuffer())
      .then((body) => body.byteLength)
      .catch(() => 0);
    rawSizes.set(url, size);
  }
  return size;
}

/** Service-worker install on an unthrottled desktop context (CDP throttling does not reach workers). */
async function swInstall(browser: Browser, artifact: Artifact): Promise<SwInstall> {
  const desktop = deviceProfiles.find((profile) => profile.name === "desktop");
  const context = await browser.newContext({ ...desktop?.context, serviceWorkers: "allow" });
  try {
    await signIn(context, perfOrigins[artifact]);
    const workerRequests: { started: number; ended: number; encoded: number; decoded: number }[] =
      [];
    const pending: Promise<void>[] = [];
    context.on("requestfinished", (request) => {
      if (!request.serviceWorker()) return;
      pending.push(
        (async () => {
          const timing = request.timing();
          const sizes = await request.sizes();
          workerRequests.push({
            started: timing.startTime,
            ended: timing.startTime + Math.max(timing.responseEnd, 0),
            encoded: sizes.responseBodySize + sizes.responseHeadersSize,
            decoded: await rawSize(request.url()),
          });
        })(),
      );
    });
    const page = await context.newPage();
    const navigated = Date.now();
    await page.goto(`${perfOrigins[artifact]}/today`, { timeout: 120_000 });
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    const activeAfterNavigationMs = Date.now() - navigated;
    // requestfinished can trail activation slightly.
    await new Promise((done) => setTimeout(done, 1_000));
    await Promise.all(pending);
    const starts = workerRequests.map((request) => request.started);
    const ends = workerRequests.map((request) => request.ended);
    return {
      artifact,
      requests: workerRequests.length,
      transferBytes: workerRequests.reduce((total, request) => total + request.encoded, 0),
      decodedBytes: workerRequests.reduce((total, request) => total + request.decoded, 0),
      installMs: workerRequests.length ? Math.round(Math.max(...ends) - Math.min(...starts)) : 0,
      activeAfterNavigationMs,
    };
  } finally {
    await context.close();
  }
}

const artifacts = list<Artifact>(process.env.PERF_ARTIFACTS, ["vite", "expo"]);
const profileNames = list(process.env.PERF_PROFILES, ["desktop", "mobile"] as const);
const routeKeys = list<RouteKey>(process.env.PERF_ROUTES, ["today", "mail", "calendar", "finance"]);
const states = list<State>(process.env.PERF_STATES, ["cold", "warm"]);
const out = resolve(argument("--out") ?? "e2e/perf/results/latest.json");

const browser = await chromium.launch();
const browserVersion = browser.version();
const sha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
// PERF_APPEND=1 adds this run to an existing results file (for example a second profile).
const previous =
  process.env.PERF_APPEND === "1" ? JSON.parse(await readFile(out, "utf8").catch(() => "{}")) : {};
const startedAt: string = previous.startedAt ?? new Date().toISOString();
const samples: Sample[] = [...(previous.samples ?? [])];
const failures: {
  artifact: Artifact;
  route: RouteKey;
  profile: string;
  state: State;
  error: string;
}[] = [...(previous.failures ?? [])];
const installs: SwInstall[] = [...(previous.swInstalls ?? [])];

/** Written after every cell so an interrupted run keeps what it measured. */
async function save(): Promise<void> {
  await mkdir(dirname(out), { recursive: true });
  const document = {
    candidateSha: sha,
    startedAt,
    finishedAt: new Date().toISOString(),
    browserVersion,
    fixture: fixtureAccount,
    samplesPerCell,
    routes: routes.map(({ key, path, expoOwner }) => ({
      key,
      path: path({ threadId: "<thread>", accountId: "<account>" }),
      expoOwner,
    })),
    profiles: deviceProfiles.map(({ name, context, network, cpuSlowdown }) => ({
      name,
      viewport: context.viewport,
      deviceScaleFactor: context.deviceScaleFactor,
      isMobile: context.isMobile,
      network,
      cpuSlowdown,
    })),
    samples,
    swInstalls: installs,
    failures,
  };
  await writeFile(out, `${JSON.stringify(document, null, 2)}\n`);
}

try {
  const fixture = await resolveFixture(browser);
  for (const artifact of process.env.PERF_SKIP_SW === "1" ? [] : artifacts) {
    for (let index = 0; index < samplesPerCell; index += 1) {
      const install = await swInstall(browser, artifact);
      installs.push(install);
      process.stdout.write(
        `sw ${artifact} #${index + 1}: ${install.requests} requests, ${install.transferBytes} B, ${install.installMs} ms\n`,
      );
    }
  }
  await save();
  // Interleave artifacts inside each cell so drift on the host affects both equally.
  for (const profile of deviceProfiles.filter((item) => profileNames.includes(item.name))) {
    for (const route of routes.filter((item) => routeKeys.includes(item.key))) {
      for (const state of states) {
        for (let index = 0; index < samplesPerCell; index += 1) {
          for (const artifact of artifacts) {
            try {
              const result = await sample(browser, artifact, route, fixture, profile, state);
              samples.push(result);
              process.stdout.write(
                `${profile.name} ${route.key} ${state} ${artifact} #${index + 1}: ${result.usableMs} ms\n`,
              );
            } catch (error) {
              const message =
                error instanceof Error ? (error.message.split("\n")[0] ?? "") : String(error);
              failures.push({
                artifact,
                route: route.key,
                profile: profile.name,
                state,
                error: message,
              });
              process.stdout.write(
                `${profile.name} ${route.key} ${state} ${artifact} FAILED: ${message}\n`,
              );
            }
          }
        }
        await save();
      }
    }
  }
} finally {
  await browser.close();
  await save();
}
process.stdout.write(`wrote ${out}: ${samples.length} samples, ${failures.length} failures\n`);
