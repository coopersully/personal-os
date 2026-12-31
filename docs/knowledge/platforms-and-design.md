# Platforms and design

## One UI codebase (decided Dec 14, confirming the Dec 5 plan)

- iPhone: the Expo app (`apps/mobile`) with native controls.
- Web: one Expo web build of the same screens.
- Mac: Tauri keeps the window, updates and sign-in, and shows the Expo screens. Swift is only for
  native extras: menu bar, widgets, notifications, glass.
- No new feature work in the old Vite app (`apps/web`); fixes only until each screen moves, then
  delete it.
- A fully native Mac app is a someday goal, not now.
- PR 520 (Vite web Today) was closed. PR 562 (Mac Liquid Glass) was Cooper's own Codex work to think
  through structure; he merged it Dec 14 and it is being converted to Expo.

State Dec 18 ("Convert the desktop app to Expo"): the Expo shell, quick actions, page titles,
floating chat, Finance ledger, sign-up, Settings, Mail compose and item reviews all run on Expo. The
Mac app loads the Expo build for local and CI builds (PR 647). Left: a hands-on pass in the demo Mac
app, then switch signed Mac releases and production web to the Expo build, then retire `apps/web`.

December 18 settled the earlier split-app question. Ship one app with selectable workspaces.
Since December 30, Cooper's iPhone also has a copy of it for
[each workspace](../issues/workspace-apps.md); the code stays one app.
A Finances-only role limits the accessible records even through tools and deep links.
Use the [brand kit](../design/brand-kit.md) for native system type, Geist on web and DM Mono
for times and counts. Reconcile the remaining redesign references before building those screens.

## Mobile app bar (Dec 10, merged Dec 18 as PR 553)

No Liquid Glass, no pill, no border. Icons sit on the page over a fading, blurred page-color
backdrop, like the Codex app. The iPhone dropped NativeTabs for the shared WorkspaceDock. Needs a
new native build (blur, gradient and masked-view packages).

## Widgets and Siri (Dec 7)

- One shared iPhone widget target for every workspace, added with `@bacons/apple-targets`; the iOS
  project stays Expo-generated. App Group and keychain sharing hand the session to widgets.
- Lock screen shows the last cached glance until unlock. Siri phrases are registered inside the app.
- Apple allows 10 spoken App Shortcuts per app. The planned split (Today 3, the other four
  workspaces 2 each) adds up to 11, so the allocation is unresolved; see
  [open questions](open-questions.md).
- Deep-link scheme `personal-os://` on iPhone, `nohmi://` on Mac.
- Per-workspace plans are on each workspace page.

## UX redesign rules (Dec 8)

- nohmi design starts by rethinking each product's purpose from the ground up.
- All UX redos share `docs/design/redesigns/` (iphone/, desktop/, rituals/ and shared.md for common
  components and style) and stay aware of each other. The iPhone Finances redesign wins on
  conflicts for now.
- Decisions always show as a stack, never a vertical list.
- Never style a card's left edge decoratively.
- In the Finance chat, an expanded decision joins the chat by unrounding the borders between them,
  with animated transitions. Transactions look like transactions. "Add info" was removed because a
  reply to the agent already does it.
- Desktop (Dec 8): chat is a side panel that can expand into its own window.

Only `rituals/` is on main. `shared.md`, `desktop/spec.md` and `iphone/spec.md` were written on
branches that did not merge; see [open questions](open-questions.md).

## Tactile feel (Dec 7, PR 504)

Completing a task gives a light haptic, a springing check, a soft tick that respects the silent
switch, and the row slides away. Mail archive and Finance review swipes tick at the commit point.
The Today hero states what the day holds instead of a slogan.

## Frontend rules from AGENTS.md

- Feedback follows the [five questions](../design/feedback.md#five-questions) (December 24, 2026):
  nothing when the page already shows it, the button while it works, the form for form problems, an
  alert for lasting problems, and a toast only for Undo or something out of sight. This replaced the
  rule that all feedback used Sonner.
- reicon is the only icon pack, through `@/components/icons`. Brand marks use `BrandMark`.

## Brand and public site

- Brand direction (Dec 5): native calm in the product, paper on the site. Details in
  [docs/design/brand-kit.md](../design/brand-kit.md).
- Landing page (PR 450): minimal, premium, block-based, CSS-drawn devices; inspired by Apple,
  Dyson and teenage engineering but less brutalist.
- Public guide (PR 451): one searchable page that may describe the finished product.
- Docs hub (PR 555) for guides, research essays and the manifesto. Essays stay off the site until
  Cooper lists them.
- Manifesto: drafted Dec 5 in Cooper's voice, research-backed. Not yet approved for Notion or the
  site.
- Namecheap retains nohmi.xyz registration. Cooper chose Cloudflare for DNS. The website, API and MCP server
  move there under [this checklist](../issues/nohmi-xyz-domain.md).

## Design research essays (Dec 10)

Nine essays in [docs/design/research/](../design/research/README.md): inevitability and care (Jony
Ive), concepts not features (Ryo Lu), less but better (Dieter Rams), calm technology, reducing to
fundamentals, agents in the loop, the design of everyday things (Don Norman), platform-native calm,
emptiness and attention (Kenya Hara). Their proposed rules are not adopted until Cooper says yes.
