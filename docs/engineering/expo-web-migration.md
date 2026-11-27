# Expo web migration

nohmi's web UI and its iPhone app are moving into one Expo project (`apps/mobile`), so both
platforms build from one routing tree and one set of shared modules. This document is the plan and
the record of what has landed. Code, tests and the implementation log remain the authority for
what ships; this page does not change any deployment.

Execution tracking uses [COO-281 — Personal workstation](https://linear.app/coopersully/issue/COO-281/personal-workstation).

## Local demo

The worktree runtime runs Metro from `apps/mobile` on its assigned loopback origin.
The browser uses the signed-in web shell for the rail, preview and docked manager.
Expo Router supplies Today, full-screen manager chat, Tasks and Reminders, the Mail reader
and composer, Calendar day and agenda views, supported Finance views, native detail links,
and the four workspace decision queues. The route guards preserve advanced browser layouts
and unsupported query options. Both chat presentations share the account’s conversation,
draft and native feature cache. Browser requests use the account cookie. The desktop demo
uses the native HTTP and Keychain bridge, and iOS uses its secure native session.
Direct URLs, reloads, and links from compatibility pages can enter the shared routes.

- `apps/mobile/src/app/_layout.web.tsx` supplies an Expo Router slot for migrated
  paths. The shell mounts the slot after its account and setup checks. Folder navigators
  retain the active URL while the compatibility UI is visible. Inactive Expo screens stay unmounted.
  `+not-found.web.tsx` leaves unknown paths to the compatibility router.
- `apps/web/src/web-root.tsx` owns the host-independent provider tree (motion, query client,
  router, desktop overlays). The Vite entry (`main.tsx`) and the Expo host both render it, so the
  two bundles cannot drift. The Vite entry registers its shipping PWA worker. The Expo export generates a separate browser-only worker.
- `apps/web/types/expo-host.d.ts` is the typed boundary: the Expo project type-checks against the
  declaration instead of compiling web sources with mobile compiler options.
- `apps/mobile/web-host/` teaches Metro what Vite already does: the `@/` alias and NodeNext `.js`
  specifiers (`resolve.cjs`), one React copy per bundle, `import.meta.env` mapped to Expo values
  (`import-meta-env.cjs`), Tailwind through PostCSS (`postcss.config.mjs`), Geist font URLs
  (`font-urls.mjs`) and the same-origin `/v1`, `/health` and `/mcp` proxy in development
  (`dev-proxy.cjs`). Native platforms resolve the web host to an empty module, so the DOM UI
  never enters the iOS bundle.
- `apps/mobile/scripts/sync-web-public.mjs` copies `apps/web/public` assets and the Geist font
  files into the ignored `apps/mobile/public/`; `public/index.html` mirrors the web document
  without Expo's react-native-web scroll reset.

Environment mapping: `import.meta.env.DEV`/`PROD`/`MODE` follow `NODE_ENV`; `VITE_<KEY>` becomes
`EXPO_PUBLIC_<KEY>` (for example `EXPO_PUBLIC_API_BASE_URL`). An unmapped key fails the build.

Vite remains the production builder for the PWA, the Tauri desktop shell, Docker images and
Playwright acceptance. Nothing in deployment reads the Expo web export yet.

### Running it

```sh
pnpm env:start                                  # worktree-owned Expo, API, MCP and database
pnpm --filter @personal-os/desktop build:expo-demo  # local macOS app bundle with Expo assets
pnpm --filter @personal-os/mobile web          # standalone Metro with its configured proxy targets
pnpm --filter @personal-os/mobile export:web   # static export in apps/mobile/dist
```

`PERSONAL_OS_WEB_API_PROXY_TARGET` (or the existing `VITE_PROXY_API_TARGET`) points the dev proxy
at another API; `PERSONAL_OS_WEB_MCP_PROXY_TARGET` does the same for MCP. A static host for the
export must serve `index.html` for unknown paths, as nginx already does for the Vite build.

The desktop demo uses a separate bundle identifier and the current worktree’s
loopback origin for a fresh native profile. It runs a clean Expo export before
packaging the unsigned debug app. The normal desktop build continues to use
its existing release configuration.

Run `pnpm test:e2e:expo` with Docker available to exercise the Metro workstation on
desktop and phone Chromium. The harness creates its own PostgreSQL container and
seeds demo and QA accounts. Each viewport signs into its assigned account through two
independent browser sessions, pins a
dashboard card, opens a task from Today and returns, and records a decision deferral
through the real API. The test has no Claude dependency. `pnpm test:e2e` continues
to use the shipping web renderer.

## Remaining phases

Each phase is its own PR and keeps Vite working until the cutover phase.

1. **Routes onto Expo Router.** Replace the React Router tree in `app.tsx` one workspace at a time
   (Today, Calendar, Tasks/Reminders, Mail, Finances, Messages, Settings, public pages) with Expo
   Router web routes that render the existing feature pages, and move `Link`/`useNavigate`/
   `useLocation`/`useSearchParams` callers onto an adapter over Expo Router. Exit: no
   `react-router-dom` import remains and deep links, redirects and search parameters behave the
   same in the Playwright suite.
2. **Shared modules.** Move host-neutral view models, query hooks and formatting from
   `apps/web/src/features` and `apps/mobile/src/features` into shared ownership where both
   platforms encode the same rule, per `code-placement.md`. Presentation stays per platform
   (DOM/Tailwind on web, native components on iOS) unless a component is genuinely shared.
3. **Web platform features on Expo.** Verify the exported offline shell on release infrastructure, migrate
   the generated public documentation pages and agent-skill files that `vite.config.ts` emits,
   and the Tauri desktop shell's dev server and `frontendDist`.
4. **Acceptance on the Expo export.** Run the Playwright suite (`e2e/serve.ts`) against the Expo
   web build, including production style checks, and compare bundle size and load time with Vite.
5. **Cutover.** Point the Docker web image, deploy workflow, desktop release workflows and CI at the
   Expo export, then remove Vite and its plugins. This phase changes production and needs explicit
   approval.

## Known differences in phase 1

- The Expo web bundle also contains the native screens' lazy route chunks; migrated routes render
  the shared screens on web. Trim unused chunks when remaining routes have moved.
- The web UI runs on the Expo project's React version (19.3) in this target and on the web app's
  (19.2) under Vite until the cutover aligns them.
- A browser Expo export includes the shared installation manifest, content-versioned static assets and an offline page with a retry link. OAuth callbacks and API requests use the network. Metro skips registration and removes an earlier Expo worker on the same origin. The opt-in Tauri build excludes the worker.
- Run `pnpm --filter @personal-os/mobile export:web` followed by `pnpm test:expo-pwa` to verify installation, offline navigation, reconnection and private API isolation against the local export in Chromium.

### Local manager host

Run `python3 scripts/dev/local-demo-claude.py` on the Mac after starting the worktree
and signing in to the Claude CLI. Leave it running to answer pane messages and check the
dashboard hourly, or use `--chat-only` when Claude Desktop owns the hourly schedule. Use `--routine` for a single hourly invocation or `--once` for one
pending message. While the computer is asleep, messages remain queued in PostgreSQL.
The first check at or after the configured morning hour (8 am by default) in the demo account’s planning timezone publishes the morning board.
Sunday includes the previous completed week. Later checks consider changes to the current board.

The adapter authenticates the seeded fictional user at the exact loopback worktree origin.
Host claim and completion require an additional worktree credential. The API stores each
message in the canonical Texting transcript on a disconnected fixture connection. A short-lived
scoped token publishes Today and reads permitted domains. Specialist consultations use separate
requests, target-specific grants and model invocations. The Claude CLI runs in a temporary
directory with tools disabled and receives only the supplied records. Host failures remain
visible in the conversation. An expired claim can be recovered. The local path has no SMS
provider submission or delivery receipt. A running CLI host and a Claude Desktop scheduled
routine have separate lifecycle and verification requirements.
