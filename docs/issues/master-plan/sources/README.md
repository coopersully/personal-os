# Integration baseline · December 17, 2026

[Six epics](../README.md) · [Product and engineering decisions](product.md)

Start at [main ba72c93fc](https://github.com/coopersully/personal-os/tree/ba72c93fc3c1c07c6596ca8d8bfbb2c53318b987). These 28 heads were open when the plan was cut. Treat the functionality as integrated once for planning. A draft stays a draft until its owner acts. Compare the actual merged versions before taking an item off a checklist.

- **Product stack** — invited signup → site → Dream → Plaid → active cards → forecast scoring. The replacements incorporate prior branches. Never apply both migrations or add their diff sizes together.
- **Tasks stack** — onboarding → checklist → Sunday planning. The goals decision and two platform widgets are distinct. The combined charter preserves the original restricted grants.
- **Parallel changes** — Calendar, Finance and the product stack changed migration journals on different bases. Verify one ordered history and rehearse upgrades from any applied preview. Never renumber an applied migration.
- **Maintenance** — validate one dependency graph and final native build. Grouped bot proposals may overlap the curated batch.

## Local references

- [Incoming product knowledge](product.md) brings the relevant product, agent, memory, desktop and migration decisions together, with the scope each branch leaves open.
- [Active reminders plan](active-reminders.md), [design](active-reminders-design.md) and [native evidence](active-reminders-native-evidence.md) retain the original implementation reasoning. Later card settings supersede the original three-layer stack and single default.
- [Finance rethink audit](finance-rethink-audit.md) retains ideas omitted by the replacement. Treat its thresholds, automated decisions and release steps as historical proposals.

The following register pins source heads and links changed Markdown directly. Repeated identical files are listed once with their first source. Later revisions of the same path remain visible. Operational logs, generated tool catalogs and validation checklists stay with their implementation owners. The local extracts omit branch-specific dispatch instructions and rebase relative links. They confer no execution authority.

## Source register

The last column records GitHub status on December 18 at the [knowledge base merge](../reconciliation.md). The heads and contributions remain the December 17 snapshot. Closed means closed without an individual merge. Follow the receiving branch for the work that survived.

| Pull request | Head | Assumed contribution or disposition | Dec 18 |
| --- | --- | --- | --- |
| [PR #243 — Pet settings and desktop updates](https://github.com/coopersully/personal-os/pull/243) | [4f0714143](https://github.com/coopersully/personal-os/tree/4f07141434216ef77608b2cda9cbfb929de7a6a3) | Historical rail design only. Use the restart replacement | Closed |
| [PR #345 — Active cards, original](https://github.com/coopersully/personal-os/pull/345) | [4ad47e438](https://github.com/coopersully/personal-os/tree/4ad47e438b52e5e485edd1095def6938fcfc20e6) | Replaced by the integrated active cards branch | Closed |
| [PR #455 — Plaid sync, original](https://github.com/coopersully/personal-os/pull/455) | [844f63798](https://github.com/coopersully/personal-os/tree/844f63798066f7647317b7bd82f5654c13017544) | Replaced by integrated Plaid sync | Closed |
| [PR #466 — Tasks onboarding](https://github.com/coopersully/personal-os/pull/466) | [6a3cdb640](https://github.com/coopersully/personal-os/tree/6a3cdb640e045dcd17bd8b1e9a8af43c3e8e1c57) | C1, C6, I3 · manual path and limited host | Open |
| [PR #470 — Daily checklist](https://github.com/coopersully/personal-os/pull/470) | [e8763be2d](https://github.com/coopersully/personal-os/tree/e8763be2db612141c550f8fc890326705d5e0eb2) | C3, C5 · depends on Tasks onboarding | Open |
| [PR #473 — Sunday planning](https://github.com/coopersully/personal-os/pull/473) | [1e203ddf8](https://github.com/coopersully/personal-os/tree/1e203ddf8e44e85f62e99234659b88c8a551fede) | P4 · follows daily checklist | Open |
| [PR #490 — Dream, original](https://github.com/coopersully/personal-os/pull/490) | [bc90596c6](https://github.com/coopersully/personal-os/tree/bc90596c6d5e41beda9e6bfba3b5202c887f9b85) | Replaced by integrated Dream | Closed |
| [PR #499 — Mac checklist](https://github.com/coopersully/personal-os/pull/499) | [98269e937](https://github.com/coopersully/personal-os/tree/98269e937b3547192c606f194de8f54c301ba46c) | F6 · versioned completion | Merged |
| [PR #501 — Goals in Tasks](https://github.com/coopersully/personal-os/pull/501) | [8ae4d14cc](https://github.com/coopersully/personal-os/tree/8ae4d14cc5adffdb7697dde09118bd184dbcaaf3) | D1–D3 · decision only | Merged |
| [PR #508 — iPhone checklist](https://github.com/coopersully/personal-os/pull/508) | [86c2f466d](https://github.com/coopersully/personal-os/tree/86c2f466d70788091e4ede05769a5a2ffe4c3ebe) | F6 · Home Screen only | Merged |
| [PR #522 — Public site, original](https://github.com/coopersully/personal-os/pull/522) | [382c9ac64](https://github.com/coopersully/personal-os/tree/382c9ac648790306287a5c28f1a4963113e6f4fa) | Replaced by integrated site and kits | Closed |
| [PR #533 — Finance accuracy, original](https://github.com/coopersully/personal-os/pull/533) | [6dc22eaff](https://github.com/coopersully/personal-os/tree/6dc22eaff22daccecb78d5a5587be9b697417f8f) | F1–F3 · retain the audit as proposals only | Closed |
| [PR #553 — Mobile workspace bar](https://github.com/coopersully/personal-os/pull/553) | [32587e5e3](https://github.com/coopersully/personal-os/tree/32587e5e3bc77034bfba3c3098edb4c21960ba03) | F6 · narrow layout and input checks | Merged |
| [PR #590 — jsdom update](https://github.com/coopersully/personal-os/pull/590) | [75aa8e0fb](https://github.com/coopersully/personal-os/tree/75aa8e0fb413c909ef5cbffad1ad7676544075b5) | Covered by the December batch | Closed |
| [PR #596 — Floating Mac chat](https://github.com/coopersully/personal-os/pull/596) | [88575a985](https://github.com/coopersully/personal-os/tree/88575a985d085b92f440fd6a194d834262e53107) | F5–F6 · Expo shell and draft continuity | Merged |
| [PR #617 — esbuild update](https://github.com/coopersully/personal-os/pull/617) | [75397432b](https://github.com/coopersully/personal-os/tree/75397432b316074a72b82ae9e37c05ae2b8f63ef) | F6 · verify resolved toolchain once | Closed |
| [PR #620 — Invited signup](https://github.com/coopersully/personal-os/pull/620) | [b420903a7](https://github.com/coopersully/personal-os/tree/b420903a7e4d97e0ee6c9eea000c707f18abcd19) | F7 · first in the replacement sequence | Merged |
| [PR #621 — Public site and kits](https://github.com/coopersully/personal-os/pull/621) | [46cc14e62](https://github.com/coopersully/personal-os/tree/46cc14e62496cdb5ef6b01a21b8cf001f3521b4f) | F5, F7 · follows signup | Closed |
| [PR #622 — Dream review and usage](https://github.com/coopersully/personal-os/pull/622) | [24a2d08b1](https://github.com/coopersully/personal-os/tree/24a2d08b1ee51f4bf64b2a82274274ca742b8ba2) | I2 · follows site | Closed |
| [PR #623 — Plaid webhook and refresh](https://github.com/coopersully/personal-os/pull/623) | [ad91ff859](https://github.com/coopersully/personal-os/tree/ad91ff859fa675370a1b04d91734f8dd130eba81) | F2 · follows Dream | Closed |
| [PR #624 — Grouped package updates](https://github.com/coopersully/personal-os/pull/624) | [dc474555a](https://github.com/coopersully/personal-os/tree/dc474555a7269225674fdcd7f90d30615761a5e4) | F6 · reconcile overlap with December batch | Closed |
| [PR #625 — Integrated active cards](https://github.com/coopersully/personal-os/pull/625) | [d3e450fd2](https://github.com/coopersully/personal-os/tree/d3e450fd27a2bd2e721b70fc35bffc406caba3c4) | C3, F6 · follows Plaid | Closed |
| [PR #627 — December dependency batch](https://github.com/coopersully/personal-os/pull/627) | [a4c86e3e1](https://github.com/coopersully/personal-os/tree/a4c86e3e185d3023b0fa4277d3a8ccc1205ad0b4) | F6 · native runtime held for compatible SDK | Merged |
| [PR #628 — Reconciliation and forecast scoring](https://github.com/coopersully/personal-os/pull/628) | [b94d8d019](https://github.com/coopersully/personal-os/tree/b94d8d019ce50ead961b4b9590199c97e7d106c8) | F1 · follows cards, supersedes old accuracy logic | Merged |
| [PR #630 — Mail answer attribution](https://github.com/coopersully/personal-os/pull/630) | [fdf60e499](https://github.com/coopersully/personal-os/tree/fdf60e499ab94644f7684c9213655fcff578a2a2) | I3, F4 · Finance attribution remains | Merged |
| [PR #632 — Finance channel outbox](https://github.com/coopersully/personal-os/pull/632) | [7918ce57e](https://github.com/coopersully/personal-os/tree/7918ce57ee3728e148c77446a254ae653a0821d3) | F4 · separate delivery from finalization | Merged |
| [PR #634 — Withdraw stale restart confirmations](https://github.com/coopersully/personal-os/pull/634) | [1c44db791](https://github.com/coopersully/personal-os/tree/1c44db791e9735dd639bd71b5b7e999997dcad9d) | F6 · preserves restart safety without the Vite rail | Merged |
| [PR #633 — Calendar agent](https://github.com/coopersully/personal-os/pull/633) | [f67c9280d](https://github.com/coopersully/personal-os/tree/f67c9280d485e7c188b4e1d9d9594e3de49f4bd1) | P3–P4 · agreed times and local conflicts | Merged |

### Pet settings and desktop updates

- [docs/design/pages/settings.md](https://github.com/coopersully/personal-os/blob/4f07141434216ef77608b2cda9cbfb929de7a6a3/docs/design/pages/settings.md)
- [docs/issues/pr-243-today-preferences.md](https://github.com/coopersully/personal-os/blob/4f07141434216ef77608b2cda9cbfb929de7a6a3/docs/issues/pr-243-today-preferences.md)

### Active cards, original

- [.agents/skills/personal-os-frontend/SKILL.md](https://github.com/coopersully/personal-os/blob/4ad47e438b52e5e485edd1095def6938fcfc20e6/.agents/skills/personal-os-frontend/SKILL.md)
- [apps/desktop/README.md](https://github.com/coopersully/personal-os/blob/4ad47e438b52e5e485edd1095def6938fcfc20e6/apps/desktop/README.md)
- [apps/desktop/src-tauri/sounds/README.md](https://github.com/coopersully/personal-os/blob/4ad47e438b52e5e485edd1095def6938fcfc20e6/apps/desktop/src-tauri/sounds/README.md)
- [docs/design/feedback.md](https://github.com/coopersully/personal-os/blob/4ad47e438b52e5e485edd1095def6938fcfc20e6/docs/design/feedback.md)
- [docs/design/pages/desktop-background.md](https://github.com/coopersully/personal-os/blob/4ad47e438b52e5e485edd1095def6938fcfc20e6/docs/design/pages/desktop-background.md)
- [docs/design/pages/settings-architecture.md](https://github.com/coopersully/personal-os/blob/4ad47e438b52e5e485edd1095def6938fcfc20e6/docs/design/pages/settings-architecture.md)
- [docs/design/pages/settings.md](https://github.com/coopersully/personal-os/blob/4ad47e438b52e5e485edd1095def6938fcfc20e6/docs/design/pages/settings.md)
- [docs/design/system.md](https://github.com/coopersully/personal-os/blob/4ad47e438b52e5e485edd1095def6938fcfc20e6/docs/design/system.md)
- [docs/engineering/settings-ui-standards.md](https://github.com/coopersully/personal-os/blob/4ad47e438b52e5e485edd1095def6938fcfc20e6/docs/engineering/settings-ui-standards.md)
- [docs/engineering/workspace-agent-tools.md](https://github.com/coopersully/personal-os/blob/4ad47e438b52e5e485edd1095def6938fcfc20e6/docs/engineering/workspace-agent-tools.md)
- [docs/implementation/plans/2026-10-22-active-reminders.md](https://github.com/coopersully/personal-os/blob/4ad47e438b52e5e485edd1095def6938fcfc20e6/docs/implementation/plans/2026-10-22-active-reminders.md)
- [docs/implementation/specs/2026-10-22-active-reminders-design.md](https://github.com/coopersully/personal-os/blob/4ad47e438b52e5e485edd1095def6938fcfc20e6/docs/implementation/specs/2026-10-22-active-reminders-design.md)
- [docs/implementation/specs/2026-10-22-active-reminders-native-evidence.md](https://github.com/coopersully/personal-os/blob/4ad47e438b52e5e485edd1095def6938fcfc20e6/docs/implementation/specs/2026-10-22-active-reminders-native-evidence.md)
- [docs/issues/pr-345-active-cards.md](https://github.com/coopersully/personal-os/blob/4ad47e438b52e5e485edd1095def6938fcfc20e6/docs/issues/pr-345-active-cards.md)
- [docs/product/implementation-log.md](https://github.com/coopersully/personal-os/blob/4ad47e438b52e5e485edd1095def6938fcfc20e6/docs/product/implementation-log.md)
- [docs/product/master-design.md](https://github.com/coopersully/personal-os/blob/4ad47e438b52e5e485edd1095def6938fcfc20e6/docs/product/master-design.md)
- [tools/audio/README.md](https://github.com/coopersully/personal-os/blob/4ad47e438b52e5e485edd1095def6938fcfc20e6/tools/audio/README.md)

### Plaid sync, original

- [deploy/mac-mini/README.md](https://github.com/coopersully/personal-os/blob/844f63798066f7647317b7bd82f5654c13017544/deploy/mac-mini/README.md)
- [docs/engineering/connector-reliability.md](https://github.com/coopersully/personal-os/blob/844f63798066f7647317b7bd82f5654c13017544/docs/engineering/connector-reliability.md)
- [docs/engineering/external-boundary-reliability.md](https://github.com/coopersully/personal-os/blob/844f63798066f7647317b7bd82f5654c13017544/docs/engineering/external-boundary-reliability.md)
- [docs/issues/pr-455-plaid-sync.md](https://github.com/coopersully/personal-os/blob/844f63798066f7647317b7bd82f5654c13017544/docs/issues/pr-455-plaid-sync.md)

### Tasks onboarding

- [docs/engineering/workspace-agent-tools.md](https://github.com/coopersully/personal-os/blob/6a3cdb640e045dcd17bd8b1e9a8af43c3e8e1c57/docs/engineering/workspace-agent-tools.md)
- [docs/issues/pr-466-task-onboarding.md](https://github.com/coopersully/personal-os/blob/6a3cdb640e045dcd17bd8b1e9a8af43c3e8e1c57/docs/issues/pr-466-task-onboarding.md)
- [docs/product/tasks-workspace-charter.md](https://github.com/coopersully/personal-os/blob/6a3cdb640e045dcd17bd8b1e9a8af43c3e8e1c57/docs/product/tasks-workspace-charter.md)

### Daily checklist

- [docs/issues/pr-470-daily-checklist.md](https://github.com/coopersully/personal-os/blob/e8763be2db612141c550f8fc890326705d5e0eb2/docs/issues/pr-470-daily-checklist.md)
- [docs/issues/today/02-glance-payload.md](https://github.com/coopersully/personal-os/blob/e8763be2db612141c550f8fc890326705d5e0eb2/docs/issues/today/02-glance-payload.md)
- [docs/issues/today/04-iphone-today.md](https://github.com/coopersully/personal-os/blob/e8763be2db612141c550f8fc890326705d5e0eb2/docs/issues/today/04-iphone-today.md)
- [docs/product/implementation-log.md](https://github.com/coopersully/personal-os/blob/e8763be2db612141c550f8fc890326705d5e0eb2/docs/product/implementation-log.md)

### Sunday planning

- [docs/engineering/workspace-agent-tools.md](https://github.com/coopersully/personal-os/blob/1e203ddf8e44e85f62e99234659b88c8a551fede/docs/engineering/workspace-agent-tools.md)
- [docs/issues/pr-473-sunday-planning.md](https://github.com/coopersully/personal-os/blob/1e203ddf8e44e85f62e99234659b88c8a551fede/docs/issues/pr-473-sunday-planning.md)
- [docs/product/tasks-workspace-charter.md](https://github.com/coopersully/personal-os/blob/1e203ddf8e44e85f62e99234659b88c8a551fede/docs/product/tasks-workspace-charter.md)

### Dream, original

- [docs/engineering/workspace-agent-tools.md](https://github.com/coopersully/personal-os/blob/bc90596c6d5e41beda9e6bfba3b5202c887f9b85/docs/engineering/workspace-agent-tools.md)
- [docs/issues/pr-490-dream-memory.md](https://github.com/coopersully/personal-os/blob/bc90596c6d5e41beda9e6bfba3b5202c887f9b85/docs/issues/pr-490-dream-memory.md)
- [docs/mcp.md](https://github.com/coopersully/personal-os/blob/bc90596c6d5e41beda9e6bfba3b5202c887f9b85/docs/mcp.md)
- [docs/product/user-knowledge.md](https://github.com/coopersully/personal-os/blob/bc90596c6d5e41beda9e6bfba3b5202c887f9b85/docs/product/user-knowledge.md)

### Mac checklist

- [apps/desktop/macos/IMPLEMENTATION.md](https://github.com/coopersully/personal-os/blob/98269e937b3547192c606f194de8f54c301ba46c/apps/desktop/macos/IMPLEMENTATION.md)
- [docs/implementation/plans/2026-09-08-macos-native-bridge.md](https://github.com/coopersully/personal-os/blob/98269e937b3547192c606f194de8f54c301ba46c/docs/implementation/plans/2026-09-08-macos-native-bridge.md)
- [docs/implementation/specs/2026-09-08-macos-desktop-design.md](https://github.com/coopersully/personal-os/blob/98269e937b3547192c606f194de8f54c301ba46c/docs/implementation/specs/2026-09-08-macos-desktop-design.md)
- [docs/issues/pr-499-mac-checklist.md](https://github.com/coopersully/personal-os/blob/98269e937b3547192c606f194de8f54c301ba46c/docs/issues/pr-499-mac-checklist.md)

### Goals in Tasks

- [docs/engineering/issues/2026-12-09-tasks-goals-fold-in.md](https://github.com/coopersully/personal-os/blob/8ae4d14cc5adffdb7697dde09118bd184dbcaaf3/docs/engineering/issues/2026-12-09-tasks-goals-fold-in.md)
- [docs/product/master-design.md](https://github.com/coopersully/personal-os/blob/8ae4d14cc5adffdb7697dde09118bd184dbcaaf3/docs/product/master-design.md)
- [docs/product/tasks-workspace-charter.md](https://github.com/coopersully/personal-os/blob/8ae4d14cc5adffdb7697dde09118bd184dbcaaf3/docs/product/tasks-workspace-charter.md)
- [docs/product/workspaces.md](https://github.com/coopersully/personal-os/blob/8ae4d14cc5adffdb7697dde09118bd184dbcaaf3/docs/product/workspaces.md)

### iPhone checklist

- [apps/mobile/README.md](https://github.com/coopersully/personal-os/blob/86c2f466d70788091e4ede05769a5a2ffe4c3ebe/apps/mobile/README.md)
- [docs/engineering/issues/2026-12-09-tasks-widgets-siri.md](https://github.com/coopersully/personal-os/blob/86c2f466d70788091e4ede05769a5a2ffe4c3ebe/docs/engineering/issues/2026-12-09-tasks-widgets-siri.md)
- [docs/product/implementation-log.md](https://github.com/coopersully/personal-os/blob/86c2f466d70788091e4ede05769a5a2ffe4c3ebe/docs/product/implementation-log.md)

### Public site, original

- [docs/design/brand-kit.md](https://github.com/coopersully/personal-os/blob/382c9ac648790306287a5c28f1a4963113e6f4fa/docs/design/brand-kit.md)
- [docs/design/library/README.md](https://github.com/coopersully/personal-os/blob/382c9ac648790306287a5c28f1a4963113e6f4fa/docs/design/library/README.md)
- [docs/design/system.md](https://github.com/coopersully/personal-os/blob/382c9ac648790306287a5c28f1a4963113e6f4fa/docs/design/system.md)
- [docs/issues/pr-522-public-site.md](https://github.com/coopersully/personal-os/blob/382c9ac648790306287a5c28f1a4963113e6f4fa/docs/issues/pr-522-public-site.md)

### Finance accuracy, original

- [docs/issues/pr-533-finance-accuracy.md](https://github.com/coopersully/personal-os/blob/6dc22eaff22daccecb78d5a5587be9b697417f8f/docs/issues/pr-533-finance-accuracy.md)
- [docs/product/finance-workspace-plan.md](https://github.com/coopersully/personal-os/blob/6dc22eaff22daccecb78d5a5587be9b697417f8f/docs/product/finance-workspace-plan.md)
- [docs/product/implementation-log.md](https://github.com/coopersully/personal-os/blob/6dc22eaff22daccecb78d5a5587be9b697417f8f/docs/product/implementation-log.md)
- [docs/product/plans/finance-rethink-audit.md](https://github.com/coopersully/personal-os/blob/6dc22eaff22daccecb78d5a5587be9b697417f8f/docs/product/plans/finance-rethink-audit.md)

### Mobile workspace bar

- [docs/design/mobile-frontend.md](https://github.com/coopersully/personal-os/blob/32587e5e3bc77034bfba3c3098edb4c21960ba03/docs/design/mobile-frontend.md)
- [docs/design/pages/today.md](https://github.com/coopersully/personal-os/blob/32587e5e3bc77034bfba3c3098edb4c21960ba03/docs/design/pages/today.md)
- [docs/engineering/issues/2026-12-10-mobile-app-bar.md](https://github.com/coopersully/personal-os/blob/32587e5e3bc77034bfba3c3098edb4c21960ba03/docs/engineering/issues/2026-12-10-mobile-app-bar.md)

### Invited signup

- [docs/deployment.md](https://github.com/coopersully/personal-os/blob/b420903a7e4d97e0ee6c9eea000c707f18abcd19/docs/deployment.md)
- [docs/engineering/public-documentation.md](https://github.com/coopersully/personal-os/blob/b420903a7e4d97e0ee6c9eea000c707f18abcd19/docs/engineering/public-documentation.md)

### Public site and kits

- [docs/engineering/public-documentation.md](https://github.com/coopersully/personal-os/blob/46cc14e62496cdb5ef6b01a21b8cf001f3521b4f/docs/engineering/public-documentation.md)

### Dream review and usage

- [docs/engineering/workspace-agent-tools.md](https://github.com/coopersully/personal-os/blob/24a2d08b1ee51f4bf64b2a82274274ca742b8ba2/docs/engineering/workspace-agent-tools.md)
- [docs/issues/pr-490-dream-memory.md](https://github.com/coopersully/personal-os/blob/24a2d08b1ee51f4bf64b2a82274274ca742b8ba2/docs/issues/pr-490-dream-memory.md)
- [docs/mcp.md](https://github.com/coopersully/personal-os/blob/24a2d08b1ee51f4bf64b2a82274274ca742b8ba2/docs/mcp.md)

### Plaid webhook and refresh

- [docs/issues/pr-455-plaid-sync.md](https://github.com/coopersully/personal-os/blob/ad91ff859fa675370a1b04d91734f8dd130eba81/docs/issues/pr-455-plaid-sync.md)

### Integrated active cards

- [apps/desktop/README.md](https://github.com/coopersully/personal-os/blob/d3e450fd27a2bd2e721b70fc35bffc406caba3c4/apps/desktop/README.md)
- [docs/design/feedback.md](https://github.com/coopersully/personal-os/blob/d3e450fd27a2bd2e721b70fc35bffc406caba3c4/docs/design/feedback.md)
- [docs/design/pages/settings.md](https://github.com/coopersully/personal-os/blob/d3e450fd27a2bd2e721b70fc35bffc406caba3c4/docs/design/pages/settings.md)
- [docs/design/system.md](https://github.com/coopersully/personal-os/blob/d3e450fd27a2bd2e721b70fc35bffc406caba3c4/docs/design/system.md)
- [docs/engineering/workspace-agent-tools.md](https://github.com/coopersully/personal-os/blob/d3e450fd27a2bd2e721b70fc35bffc406caba3c4/docs/engineering/workspace-agent-tools.md)
- [docs/issues/pr-345-active-cards.md](https://github.com/coopersully/personal-os/blob/d3e450fd27a2bd2e721b70fc35bffc406caba3c4/docs/issues/pr-345-active-cards.md)
- [docs/product/implementation-log.md](https://github.com/coopersully/personal-os/blob/d3e450fd27a2bd2e721b70fc35bffc406caba3c4/docs/product/implementation-log.md)

### December dependency batch

- [docs/issues/dependabot-december-batch.md](https://github.com/coopersully/personal-os/blob/a4c86e3e185d3023b0fa4277d3a8ccc1205ad0b4/docs/issues/dependabot-december-batch.md)

### Reconciliation and forecast scoring

- [docs/engineering/workspace-agent-tools.md](https://github.com/coopersully/personal-os/blob/b94d8d019ce50ead961b4b9590199c97e7d106c8/docs/engineering/workspace-agent-tools.md)
- [docs/issues/finance-balance-reconciliation.md](https://github.com/coopersully/personal-os/blob/b94d8d019ce50ead961b4b9590199c97e7d106c8/docs/issues/finance-balance-reconciliation.md)
- [docs/product/implementation-log.md](https://github.com/coopersully/personal-os/blob/b94d8d019ce50ead961b4b9590199c97e7d106c8/docs/product/implementation-log.md)

### Mail answer attribution

- [docs/issues/pr-615-mail-channel.md](https://github.com/coopersully/personal-os/blob/fdf60e499ab94644f7684c9213655fcff578a2a2/docs/issues/pr-615-mail-channel.md)
- [docs/issues/pr-mail-answered-by.md](https://github.com/coopersully/personal-os/blob/fdf60e499ab94644f7684c9213655fcff578a2a2/docs/issues/pr-mail-answered-by.md)

### Finance channel outbox

- [docs/issues/pr-530-finance-chat.md](https://github.com/coopersully/personal-os/blob/7918ce57ee3728e148c77446a254ae653a0821d3/docs/issues/pr-530-finance-chat.md)
- [docs/issues/pr-finance-chat-retire.md](https://github.com/coopersully/personal-os/blob/7918ce57ee3728e148c77446a254ae653a0821d3/docs/issues/pr-finance-chat-retire.md)
- [docs/specs/workspace-agents-issues.md](https://github.com/coopersully/personal-os/blob/7918ce57ee3728e148c77446a254ae653a0821d3/docs/specs/workspace-agents-issues.md)
- [docs/specs/workspace-agents.md](https://github.com/coopersully/personal-os/blob/7918ce57ee3728e148c77446a254ae653a0821d3/docs/specs/workspace-agents.md)

### Withdraw stale restart confirmations

- [docs/issues/pr-243-desktop-restart-confirmation.md](https://github.com/coopersully/personal-os/blob/1c44db791e9735dd639bd71b5b7e999997dcad9d/docs/issues/pr-243-desktop-restart-confirmation.md)

### Calendar agent

- [docs/engineering/workspace-agent-tools.md](https://github.com/coopersully/personal-os/blob/f67c9280d485e7c188b4e1d9d9594e3de49f4bd1/docs/engineering/workspace-agent-tools.md)
- [docs/issues/pr-calendar-agent.md](https://github.com/coopersully/personal-os/blob/f67c9280d485e7c188b4e1d9d9594e3de49f4bd1/docs/issues/pr-calendar-agent.md)
- [docs/specs/workspace-agents-issues.md](https://github.com/coopersully/personal-os/blob/f67c9280d485e7c188b4e1d9d9594e3de49f4bd1/docs/specs/workspace-agents-issues.md)
- [docs/specs/workspace-agents.md](https://github.com/coopersully/personal-os/blob/f67c9280d485e7c188b4e1d9d9594e3de49f4bd1/docs/specs/workspace-agents.md)
