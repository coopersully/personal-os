# Web performance baseline: Vite vs Expo export

> **Historical.** This compared the Expo export with the Vite build, which was removed on
> December 25, 2026 with its benchmark in `e2e/perf`. The tools and raw results are in Git
> history at `9fbeecda`.

Recorded for NOH-144 (package 04 of the Expo platform migration, NOH-140) on December 5, 2026.
It implements the "Representative benchmark" in section 10 of the
[target architecture and migration plan](../implementation/specs/2026-12-05-target-architecture-and-migration.md)
for the web artifacts only. The iPhone scrolling/input-latency and VoiceOver parts of that section
are not covered here.

> **The budgets below are proposed and need Cooper's agreement** before they gate any promotion.
> Until then the check command reports them, and nothing in CI runs it.

> **These are relative numbers, not production numbers.** The host is a loopback Node server on a
> developer Mac, not the Cloudflare edge. There is no TLS, HTTP/2 or HTTP/3, brotli, edge cache or
> real radio. Compare Vite and Expo with each other under these settings only.

## What was pinned

| Item | Value |
| --- | --- |
| Candidate SHA | `903244fe7f795f32eca3dea46a2577eaefa96c99` (both artifacts built from it; the benchmark files are not app source) |
| Vite artifact | `pnpm --filter @personal-os/web build` → `apps/web/dist`. This is the production build with its Workbox service worker, not the Vite dev server that `e2e/serve.ts` runs |
| Expo artifact | `pnpm --filter @personal-os/mobile export:web --clear` with `NODE_ENV=production`, `EXPO_PUBLIC_API_BASE_URL=` (same-origin) and `EXPO_PUBLIC_API_URL`/`EXPO_PUBLIC_APP_URL=http://127.0.0.1:5284` → `apps/mobile/dist`, including `expo-sw.js` |
| Host | `e2e/perf/host.ts`. Both artifacts are served by `e2e/export-host.ts` (the nginx/gateway mirror from NOH-142: `no-cache` HTML, immutable `/assets/`, `/_expo/`, `/skills/`, SPA fallback, `/v1` proxied same-origin). Vite on `:5274`, Expo on `:5284`, one API on `:8897` |
| Compression | Identical on both: a front proxy gzips (level 6) `text/*`, JavaScript, JSON, XML, manifest JSON and SVG static responses when the request accepts gzip. API responses are not compressed. Chromium does not offer brotli over plain http, so gzip stands in for the edge's brotli. **Transfer bytes are CDP `encodedDataLength` (compressed body plus headers) of real compressed responses**, not estimates |
| Data | One PostgreSQL 17.5 container, migrated through the historical archive, `loadQaFixtures`, Finance setup completed for `demo-full` over HTTP, `QA_FIXTURE_CLOCK=true` (adds daily demo transactions so the Finance table is as large as fixtures allow). Every sample signs in as `demo-full` through `POST /v1/auth/login`; sign-in is not timed |
| Browser | Playwright 1.61.1 bundled Chromium 149.0.7827.55, headless |
| Machine | Apple M1 Max, 64 GB, macOS 27.2.1, Node 22.23.3, other work idle |
| Desktop profile | Playwright "Desktop Chrome" (1280×720), no network throttle, no CPU throttle |
| Mobile profile | Playwright "Pixel 5" (393×727 @2.75, touch, mobile UA) with CDP `Network.emulateNetworkConditions` 150 ms latency, 9 Mbit/s down, 1.5 Mbit/s up ("Fast 4G"-like) and `Emulation.setCPUThrottlingRate` 4× |
| Samples | 5 per cell, artifacts interleaved sample by sample so host drift hits both equally |

Profiles live in `e2e/perf/profiles.ts`; change them only together with this page and a new
baseline.

## Routes and "usable"

Usable time is wall-clock from `page.goto` until every listed locator is visible and the last one
is enabled and accepts a Playwright trial click. FCP comes from the paint timing entry.

| Route | URL | Owner inside the Expo export | Usable when |
| --- | --- | --- | --- |
| Today | `/today` | Expo (B-1) | Vite: heading "up next". Expo: the workspace "Cards" button |
| Mail thread (deep link) | `/mail?thread=<first inbox thread>&account=<its account>` | Expo (A-M2) | The first message from Maya Chen is rendered (Vite: its "Collapse message" button; Expo: the sender address), then Vite's inline "Reply" or Expo's "Conversation actions" button |
| Calendar week | `/calendar?view=week` | Compatibility web Calendar (A-C4) | The "Dinner with Maya" event button, then "Create event" |
| Finance table | `/finances/transactions` | Compatibility web Finance (A-F8) | The "Open FIGMA transaction" row button |

Calendar week and the Finance table are not Expo-owned routes yet; inside the export they render
the web screen through the compatibility router. They are kept because they measure what a user
of the export gets today, including the cost of shipping the web host inside the Expo bundle. The
Expo-owned spending list (`/finances/spending?period=month&mode=Transactions`) was not used: Vite
ignores `mode` there and shows the breakdown, so the two screens would differ.

**Cold:** a fresh context with service workers blocked and an empty HTTP cache. **Warm:** the
same route loaded once in the context, the service worker installed and controlling, then the
route opened in a new page (a returning visit with a primed HTTP cache). Service-worker install is
measured separately.

## Results

Times in ms (median / p90, coefficient of variation in brackets). JS is the sum over script
responses (static, not API) of compressed transfer / decoded bytes, in KiB. Transfer is all static
(non-API) transferred bytes until usable. Raw results, including every sample:
`e2e/perf/results/baseline.json`.

| Profile | Route | State | Vite usable | Expo usable | Expo/Vite | Vite FCP | Expo FCP | Vite JS KiB gz / raw | Expo JS KiB gz / raw | Vite transfer KiB | Expo transfer KiB |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| desktop | today | cold | 431 / 468 (7%) | 1544 / 1594 (4%) | 3.58× | 84 | 1232 | 824 / 2817 | 4531 / 15788 | 1294 | 4635 |
| desktop | today | warm | 408 / 418 (5%) | 940 / 966 (3%) | 2.30× | 56 | 512 | 0 / 2817 | 0 / 15788 | 370 | 0 |
| desktop | mail | cold | 419 / 777 (49%) | 1878 / 1917 (7%) | 4.48× | 80 | 1272 | 824 / 2817 | 4530 / 15780 | 1294 | 4629 |
| desktop | mail | warm | 398 / 472 (13%) | 908 / 920 (1%) | 2.28× | 64 | 524 | 0 / 2817 | 0 / 15780 | 370 | 0 |
| desktop | calendar | cold | 1013 / 1033 (18%) | 2463 / 3259 (23%) | 2.43× | 96 | 2056 | 824 / 2817 | 4527 / 15776 | 1294 | 4628 |
| desktop | calendar | warm | 552 / 623 (10%) | 1101 / 1378 (20%) | 1.99× | 56 | 616 | 0 / 2817 | 0 / 15776 | 370 | 0 |
| desktop | finance | cold | 592 / 965 (29%) | 1690 / 2262 (19%) | 2.85× | 80 | 1204 | 1049 / 3668 | 4830 / 16991 | 1519 | 4925 |
| desktop | finance | warm | 610 / 739 (15%) | 1035 / 1600 (29%) | 1.70× | 56 | 544 | 0 / 3668 | 0 / 16991 | 370 | 0 |
| mobile | today | cold | 3367 / 3581 (4%) | 9076 / 10142 (9%) | 2.70× | 704 | 7540 | 824 / 2817 | 4531 / 15788 | 1294 | 4632 |
| mobile | today | warm | 2075 / 2831 (25%) | 3048 / 3374 (9%) | 1.47× | 252 | 1652 | 0 / 2817 | 0 / 15788 | 370 | 0 |
| mobile | mail | cold | 3645 / 3762 (4%) | 9629 / 10178 (8%) | 2.64× | 688 | 8124 | 824 / 2817 | 4530 / 15780 | 1294 | 4628 |
| mobile | mail | warm | 2746 / 2936 (11%) | 3924 / 4936 (22%) | 1.43× | 276 | 2416 | 0 / 2817 | 0 / 15780 | 370 | 0 |
| mobile | calendar | cold | 3893 / 4057 (8%) | 10469 / 12392 (18%) | 2.69× | 952 | 9420 | 824 / 2817 | 4527 / 15776 | 1294 | 4622 |
| mobile | calendar | warm | 2245 / 2619 (10%) | 3004 / 3088 (6%) | 1.34× | 248 | 2120 | 0 / 2817 | 0 / 15776 | 370 | 0 |
| mobile | finance | cold | 4687 / 5295 (9%) | 9471 / 10262 (5%) | 2.02× | 676 | 7336 | 1049 / 3668 | 4830 / 16991 | 1519 | 4925 |
| mobile | finance | warm | 2979 / 3315 (9%) | 3298 / 3801 (9%) | 1.11× | 220 | 1576 | 0 / 3668 | 0 / 16991 | 370 | 0 |

Service-worker install, measured separately: a fresh desktop context, signed in, opening `/today`
with workers allowed. Requests are those Playwright attributes to the worker; transfer is
compressed body plus headers; install time spans the first worker request to the last response;
"active" is navigation to `navigator.serviceWorker.ready`. Five samples each.

| Artifact | Worker requests | Transfer KiB median (CV) | Decoded KiB | Install ms median / p90 (CV) | Active after navigation ms |
| --- | --- | --- | --- | --- | --- |
| Vite (Workbox) | 39 | 899 (0%) | 6087 | 299 / 328 (8%) | 513 |
| Expo (`expo-sw.js`) | 576 | 20457 (0%) | 33130 | 1338 / 1499 (10%) | 1850 |

### Reading the numbers

- The Expo export is 2.0–4.5× slower to usable cold and 1.1–2.3× warm, in every cell. Even with
  run-to-run variance taken into account (≤ 49% CV in the noisiest cell), no cell is within
  parity.
- The cause is mostly bytes and parse. The Expo entry ships 4.4 MiB gzip / 15.4 MiB decoded of
  JavaScript on every route, against Vite's 0.8 / 2.8 MiB; Vite also splits Finance into its own
  chunk (+225 KiB). Expo's FCP is a blank-to-content paint at 1.2–2.1 s desktop / 7.3–9.4 s mobile,
  against Vite's sub-100 ms shell paint. Script time dominates under the 4× CPU throttle.
- Warm runs serve all Expo static responses from its worker (0 bytes transferred). Vite's warm
  runs still fetch about 370 KiB outside its Workbox precache. The remaining warm gap is parse and
  execution, not network.
- The Expo worker precaches 576 files (20.0 MiB transferred, 32 MiB decoded) on first visit,
  23× Vite's install transfer and 15× its request count. On the mobile link above that is roughly
  19 s of downlink alone (not measured; see the gaps). This confirms the section 7 finding: a
  minimal critical precache is needed before promotion.
- Variance: most cells are under 20% CV. Desktop Vite Mail cold has one 777 ms outlier (CV 49%),
  which widens its tolerance and ratio cap; rerun it if it matters for a decision.

## Proposed budgets (needs Cooper's agreement)

`e2e/perf/budgets.json` is generated from the baseline by `e2e/perf/derive-budgets.ts`. Two
gates:

**Promotion (Expo may replace Vite).** Measured in the same run, on the same host:

| Budget | Rule | Baseline result |
| --- | --- | --- |
| Usable time parity, every profile/route/state | Expo median ≤ Vite median × (1 + max(10%, 2 × CV)), with CV the larger of the two artifacts' CVs | Fails 13 of 16 cells; passes mobile warm Today, Mail and Finance |
| Cold JS transfer parity, every profile/route | Expo median compressed JS ≤ Vite × 1.10 | Fails all 8 cold cells (4.6–5.5×) |
| Service-worker install | Expo transfer ≤ 2 × Vite (1.75 MiB) and requests ≤ 2 × Vite (78) | Fails (20.0 MiB, 576) |

**Regression (Expo must not get worse than this baseline while it is improved).**

| Budget | Rule |
| --- | --- |
| Usable-time ratio per cell | Expo/Vite median ratio ≤ baseline ratio × (1 + max(10%, 2 × CV)); caps 1.31 (mobile warm Finance) to 8.86 (desktop cold Mail, widened by the outlier) |
| Cold Expo transfer per cell | Expo median JS transfer and total static transfer ≤ baseline × 1.05 (about 4.6–5.1 MiB) |
| Expo service-worker install | Transfer ≤ baseline × 1.05 (21.0 MiB) and requests ≤ 605 |

Ratios rather than absolute times are used for timing regressions because absolute times move
with the machine; both artifacts are always measured in the same run.

**Rollback and pause signals** for an Expo web promotion, alongside the section 10 table:

- Any promotion budget failing on the frozen candidate blocks promotion. A product trade-off that
  accepts a miss must be recorded with the cell, the measured ratio and the owner.
- After a promotion, rerunning this benchmark against the served candidate with any regression
  budget failing, or any cell's Expo/Vite usable ratio above 1.5 × its last accepted value,
  triggers the documented web reversal: restore the previous immutable HTML/assets and compatible
  worker behaviour.
- Service-worker install failures or interrupted installs in production telemetry, or install
  transfer above the promotion cap, pause rollout until the precache is reduced.

## Running it

Docker is required. Build the artifacts at the candidate SHA, start the host, run the benchmark
in another shell, then check:

```sh
pnpm --filter @personal-os/web build
EXPO_PUBLIC_API_BASE_URL= EXPO_PUBLIC_API_URL=http://127.0.0.1:5284 \
  EXPO_PUBLIC_APP_URL=http://127.0.0.1:5284 NODE_ENV=production \
  pnpm --filter @personal-os/mobile export:web --clear
pnpm exec tsx e2e/perf/host.ts            # or PERF_BUILD=1 to build both first

# Desktop with service-worker install, then the mobile profile appended (about 25 minutes).
PERF_PROFILES=desktop pnpm exec tsx e2e/perf/benchmark.ts --out e2e/perf/results/latest.json
PERF_APPEND=1 PERF_SKIP_SW=1 PERF_PROFILES=mobile \
  pnpm exec tsx e2e/perf/benchmark.ts --out e2e/perf/results/latest.json

pnpm exec tsx e2e/perf/report.ts e2e/perf/results/latest.json            # markdown tables
pnpm exec tsx e2e/perf/check-budgets.ts e2e/perf/results/latest.json --gate regression
pnpm exec tsx e2e/perf/check-budgets.ts e2e/perf/results/latest.json --gate promotion
```

`check-budgets.ts` prints every budget and exits 1 on any enforced violation in the selected
gate (`promotion`, `regression` or `all`, the default) and 2 on unreadable input. On the
committed baseline, `--gate regression` exits 0 and `--gate promotion` exits 1 with 23
violations. `PERF_SAMPLES`, `PERF_ARTIFACTS`, `PERF_ROUTES` and `PERF_STATES` narrow a run. The
results file is rewritten after every cell, so an interrupted run keeps what it measured. To
re-derive budgets after an agreed new baseline:
`pnpm exec tsx e2e/perf/derive-budgets.ts <results.json> e2e/perf/budgets.json`.

## After the first bundle and precache cut (NOH-140)

Raw results: `e2e/perf/results/noh-140-after-split.json` (desktop, Today and Mail, cold and warm,
plus service-worker install; five samples). `baseline.json` is unchanged.

What changed:

- **Tree shaking for web-only exports.** `apps/mobile/scripts/export-app.mjs` sets
  `EXPO_UNSTABLE_METRO_OPTIMIZE_GRAPH=1` and `EXPO_UNSTABLE_TREE_SHAKING=1` when every
  `--platform` is `web` (an explicitly set variable wins; iOS exports keep the default graph).
  Metro had kept every export of package barrels: `simple-icons` alone was 5.6 MiB of the
  14.7 MiB `__common` chunk and `date-fns` 1.1 MiB. `__common` is now 6.2 MiB decoded.
- **Minimal service-worker precache.** The worker installs only the scripts and styles the
  exported HTML loads, the offline page, manifest, icons and the Latin Geist faces (18 files,
  about 7.9 MiB decoded). Every other export file (route chunks, images, other fonts) is cached
  on first use. The worker still stores nothing outside the export's own file list: no API
  responses, OAuth callbacks, documents or query-string variants
  (`apps/mobile/web-host/service-worker.test.mjs`).

Expo Router async routes were already on for web (the plugin default), so Expo-owned screens were
already separate chunks. The remaining entry cost is the shared web host (`ExpoWebHost` renders
the complete web UI and is the shell for every route) and modules Expo hoists into `__common`.

| Cell | Baseline Expo/Vite | After Expo/Vite | Expo JS KiB gz / raw, before → after |
| --- | --- | --- | --- |
| desktop today cold | 3.58× | 1.81× | 4531 / 15788 → 1893 / 7456 |
| desktop today warm | 2.30× | 0.99× | — |
| desktop mail cold | 4.48× | 2.30× | 4530 / 15780 → 1896 / 7461 |
| desktop mail warm | 2.28× | 1.25× | — |

| Service-worker install | Requests | Transfer KiB |
| --- | --- | --- |
| Expo before | 576 | 20457 |
| Expo after | 29 | 2181 |
| Vite (same run) | 41 | 911 |

The run happened on a heavily loaded host (load average above 400 from parallel builds), so
absolute times are roughly 2× the baseline for both artifacts; compare ratios only. With
`--gate regression` every enforced budget passes. `--gate promotion` still fails cold JS
transfer (about 2.3× Vite), desktop cold Mail usable parity and the service-worker install
transfer (2.2 MiB against a 1.75 MiB cap).

**Precache dedupe (NOH-160).** The worker now registers after `load`, reads the hashed chunks
the page has just loaded through the HTTP cache and installs 12 files instead of 18 (no fonts or
install-only icons). In Chromium on the NOH-159 export its install fetched 49.5 KB raw in full
responses instead of 8.3 MB; see
[Vite worker handoff and critical precache](expo-web-migration.md#vite-worker-handoff-and-critical-precache-noh-160).
The install-transfer cell was not re-run through `e2e/perf/benchmark.ts`.

## Cold-load pass on the wave 5 base (NOH-144 follow-up)

Raw results: `e2e/perf/results/noh-144-cold-load-before.json` (base `977f1834`, Today, Mail and
Calendar) and `e2e/perf/results/noh-144-cold-load-after.json` (all four routes). Both runs used
both profiles, five samples per cell, and the same host, data and machine. Load was moderate (load
average 4 to 7). `budgets.json` is unchanged.

**Finance crashed in the export on the base.** `/finances/transactions` threw
`ReferenceError: timeParse is not defined` and never became usable, so the Finance cells had no
Expo samples. Web tree shaking drops `export var timeParse;` from d3-time-format's
`defaultLocale.js` but keeps the assignment. d3-format has the same pattern. Recharts uses both.
`apps/mobile/web-host/resolve.cjs` now resolves these two packages to their CommonJS UMD builds
for web, which Metro does not shake.

**zod locales.** The `z` namespace re-exports all 40+ zod locales (270 KiB raw), and Metro cannot
shake through a namespace object. The web resolver now gives `z.locales` English only. zod already
configures English directly in `classic/schemas.js`, and no client code reads `z.locales`. The
`__common` chunk went from 6.26 to 5.98 MiB raw (1614 to 1573 KiB gzip).

| Cell | Expo/Vite before | Expo/Vite after | Expo JS KiB gz before → after (Vite) |
| --- | --- | --- | --- |
| desktop today cold | 2.40× | 2.48× | 1917 → 1875 (840) |
| desktop today warm | 2.32× | 2.47× | — |
| desktop mail cold | 2.44× | 2.38× | 1916 → 1875 (840) |
| desktop mail warm | 2.46× | 2.50× | — |
| desktop calendar cold | 2.40× | 2.30× | 1913 → 1871 (840) |
| desktop calendar warm | 2.45× | 2.66× | — |
| desktop finance cold | never usable | 1.98× | crash → 2138 (1065) |
| desktop finance warm | never usable | 2.18× | — |
| mobile today cold | 1.64× | 1.57× | 1917 → 1871 (840) |
| mobile today warm | 1.43× | 1.50× | — |
| mobile mail cold | 1.76× | 1.75× | 1916 → 1875 (840) |
| mobile mail warm | 1.49× | 1.66× | — |
| mobile calendar cold | 1.31× | 1.34× | 1913 → 1871 (840) |
| mobile calendar warm | 1.30× | 1.25× | — |
| mobile finance cold | never usable | 1.33× | crash → 2138 (1065) |
| mobile finance warm | never usable | 1.32× | — |

A 2% byte cut does not change usable time beyond run-to-run noise. The promotion gate still fails
all 24 enforced cells:

- Every cold JS cell is about 2.2× Vite, against a limit of 1.1×.
- Usable time is about 2.4× Vite on desktop and 1.25–1.75× on mobile.

On `--gate regression`, everything passes except mobile warm Finance: 1.32 against its 1.31 cap.
That cell was never usable on the base, and it is within the cap's noise.

**Evaluated and not kept: Expo's granular chunking** (`experiments.chunking.mode: "granular"`).
It cut Today's cold JS by about 180 KiB gzip, to 1727. But the page then loaded 64 scripts instead
of 7. On this HTTP/1.1 host, desktop usable time rose from about 655 ms to 590–1080 ms, so the
change was not kept. Revisit it once the benchmark host speaks HTTP/2, like the edge.

**Where the bytes are.** Every route loads `__common` (5.98 MiB raw) and the entry (1.1 MiB:
expo-router 434 KiB, react-native-web 281 KiB, react-dom 204 KiB):

1. **The whole web app is the shell for every route.** `ExpoWebHost` renders `WebRoot` and
   `app.tsx`, which statically imports every web workspace. That is about 830 KiB gzip, roughly
   Vite's entire Today payload. On Expo-owned routes, most of it is never rendered.
2. **The legacy chunker hoists into `__common`** any module that two async routes share. That
   puts the Expo feature code of every workspace (Finance, Settings, Mail, Tasks, Briefing,
   Calendar: about 680 KiB raw) on every route, along with its parsers: tldts, entities,
   htmlparser2 and micromark (about 300 KiB raw).
3. **Metro shakes much less than rolldown.** Raw bytes, Expo vs Vite: react-router 217 vs 39 KiB,
   framer-motion + motion-dom 361 vs 127, @base-ui/react 170 vs 91, zod 240 vs 98 (after the
   locale cut).
4. **The Expo/React Native stack.** react-native-reanimated takes 625 KiB raw. Its `index.js` is
   marked side-effectful, and sonner-native needs it. Add react-native-gesture-handler (157 KiB)
   and expo-router.

Next levers, by expected size:

1. Stop mounting the full web app for Expo-owned routes. Either give Expo its own shell, or
   lazy-load the web workspaces behind the compatibility routes. This is the only lever that can
   reach the 1.1× byte budget.
2. Granular chunking with route preloads, measured on an HTTP/2 benchmark host.
3. Pre-bundled, properly shaken builds of react-router, framer-motion and @base-ui for the web
   export.
4. Preload the root layout chunk to remove one round trip from the entry waterfall. This is worth
   roughly 150–300 ms on the mobile profile.

### Lazy page bodies behind an eager shell

Raw results: `e2e/perf/results/noh-144-cold-load-lazy-pages.json` (same host, same profiles, five
samples).

Lever 1 cannot simply defer `WebRoot` until dispatch picks a web fallback. On Expo-owned routes,
the Expo screen renders inside the web shell from `app.tsx`, and the shell supplies:

- the session gates (sign-in, setup, recovery and verification)
- the rail, app bar and mobile dock
- the docked manager chat
- the browser ritual

Deferring `WebRoot` would remove all of that from Today, Mail and Tasks. What changed instead:

- **Lazy page bodies.** `app.tsx` now lazy-loads the page bodies that are imported modules:
  - Tasks/Reminders workspace page
  - managed Mail page
  - Mail and Finance chat panes
  - Finance, Ritual and Texting settings
  - the texting agent settings
  - the demo card dashboard
  - desktop downloads
  - the Tauri-only desktop settings panel
- **Pet window.** `web-root.tsx` lazy-loads the Tauri pet window.
- **Loading state.** A compatibility route shows its workspace skeleton (`PageLoading`) while its
  chunk loads. That is the same skeleton the Finance workspace already used.

The pages defined inline in `app.tsx` remain in the entry graph: Today, Calendar, Settings and
their helpers (about 195 KiB raw). So do the modules the shell's sidebars also import.

| Cell | Expo/Vite base | Expo/Vite lazy pages | Expo JS KiB gz base → lazy pages (Vite base → lazy) |
| --- | --- | --- | --- |
| desktop today cold | 2.40× | 1.95× | 1917 → 1827 (840 → 824) |
| desktop mail cold | 2.44× | 2.32× | 1916 → 1828 (840 → 824) |
| desktop calendar cold | 2.40× | 2.24× | 1913 → 1823 (840 → 822) |
| desktop finance cold | never usable | 1.91× | crash → 2090 (1065 → 1062) |
| mobile today cold | 1.64× | 1.16× | 1917 → 1823 |
| mobile mail cold | 1.76× | 1.43× | 1916 → 1826 |
| mobile calendar cold | 1.31× | 1.11× | 1913 → 1823 |
| mobile finance cold | never usable | 1.14× | crash → 2090 |

Expo's cold JS dropped about 90 KiB gzip (5%) from the base. Its usable times did not move beyond
noise (desktop about 940–970 ms, mobile cold 4.3–5.2 s). The better mobile ratios come mostly from
a slower Vite median in this run, so compare the bytes first. Both gates still fail as before:

- **Promotion:** all 24 enforced cells.
- **Regression:** only mobile warm Finance, at its 1.31 cap.

## Known gaps

- **Not the Cloudflare edge.** No TLS, HTTP/2/3 multiplexing, brotli, edge caching or real
  network; gzip level 6 is not the edge's brotli (expect smaller absolute bytes in production).
  The API is same-origin through the host, while production calls `nohmi-api.coopersully.me`
  cross-origin (an extra connection and CORS preflights). Numbers are relative only.
- **Service-worker install is unthrottled.** CDP network and CPU throttling apply to the page,
  not the worker, so the install time above is loopback desktop time. Install time on the mobile
  link, interrupted installs and storage pressure are not measured.
- **One machine, headless Chromium only.** No Safari/WebKit, Firefox, physical phone or older
  supported iPhone; emulated mobile is a viewport, UA and throttle, not a device.
- **Usable is a selector heuristic.** The selectors differ where the two UIs differ (Today,
  Mail); see the route table. Input latency, scrolling and long-task metrics are not captured;
  traces are not retained (enable Playwright tracing in `benchmark.ts` if a cell needs one).
- **Calendar week and the Finance table are compatibility web routes inside the export.** Their
  Expo numbers will change as those routes move to Expo; rerun before using them for a decision.
- **Five samples per cell** gives a usable median but a weak p90; increase `PERF_SAMPLES` for a
  promotion decision.
