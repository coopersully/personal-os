# Decision log

Every product and process decision Cooper made in the December 2026 project conversations, in
order. ~~Struck~~ entries were superseded; the entry that replaced them is linked by date. Proposals
he never answered are in [open questions](open-questions.md), not here.

## December 3: direction

- nohmi is both a layer and a destination. It holds all your data and is how you interact with it.
  Agents use nohmi's MCP, not Gmail's, and people stop using the Gmail app. Same for every
  workspace.
- nohmi aims to rival Claude Duet and can also be the MCP plugged into Duet. Ship a standard
  automation structure, but keep it modular.
- Built for everybody, Cooper first. Grant co-builds; Jacob tests Finances only; Maddie later.
- Chat is the interface for now. Ship a product first, then refine.
- Hosting stays on the Mac Mini. Cooper already uses the iPhone app daily.
- One nohmi hub in Notion; every wiki page rewritten in minimal copy. Status words: Decided, Built,
  Open. Work lives in the tracker, not the wiki.
- Grant call: finances first; Expo-only foundation; invite-code roles (admin sees all, testers see
  only Finances); nothing required; tactile design; community project Cooper owns; no business
  model until after the beta (confirmed Dec 5).
- ~~One assistant chat across all workspaces, not one per workspace.~~ Refined Dec 4 and Dec 8:
  one channel per workspace, and the coordinator's channel is the main chat.

## December 4: automations and tooling

- One upkeep routine per workspace in the person's Claude or Codex, not one combined hourly run.
- Each workspace has one channel; every automation and chat for it posts there as one identity.
- Design skills: every feature should feel inevitable; benchmark the best apps in the category.
  Domain skills for agent chat, memory and rituals.
- Dev threads run through Remote Control on the MacBook Pro in worktrees off the latest
  `personal-os`.
- Calendar answers "what's next?", then today, then what affects today. Highlight free hours,
  meals, must-dos, burnout. May show tasks with an easy toggle.
- Finances answers "Am I okay this week?" as a verdict. Keep forecast, goals, net worth,
  reimbursements and policies as customizable tiles. Fixed vs flexible matters.

## December 5: brand, pattern, money scope

- Brand: native calm in the product, paper on the site. Landing page: combine boards A and C,
  leaning A. Public guide may describe the finished product as one searchable page.
- Approved copy variations: plain, "personal harness", "digital exoskeleton". nohmi wants a
  standalone domain (not yet bought).
- Every workspace follows the Mail redo pattern: onboarding, smart app with no agent, agent
  features hidden until added.
- Workspace questions always go to that workspace's thread.
- Finances: no manual financial management; synced accounts only; typing only for fixes.
- Finances: customizable budget period; heads-up triggers; start clean on the backlog.
- Finances target is "the Light". Build toward it with Plaid webhooks and sync on open, then alert
  emails, then the verdict on Today. Include the sync layers in onboarding.
- Mail providers: IMAP first, ~~then Outlook~~. Outlook deferred December 18.

## December 6: onboarding and holds

- Mail: all ten research answers yes (see [Mail](workspaces/mail.md)).
- Calendar: all research answers yes (see [Calendar](workspaces/calendar.md)).
- Tasks: all research answers yes (see [Tasks](workspaces/tasks.md)).
- Finances: receipts and order emails link to transactions; two-part onboarding; detailed
  onboarding rules; "Spent this month" counts pending and subtracts refunds; a duplicate account
  link is merged automatically; a "Finances MVP" epic.
- ~~Never auto-merge Calendar or Tasks PRs (Grant may be working there).~~ Calendar lifted Dec 9,
  Tasks lifted Dec 17.
- Document only confirmed work in the tracker; agent suggestions are not tasks.

## December 7: widgets, Siri, merging

- Every workspace plans iPhone and Mac widgets and Siri around what a person wants to know at a
  glance. All recommended answers approved for Mail (12), Calendar (11), Tasks (11), Finances (10)
  and Today (20).
- One shared iPhone widget target via `@bacons/apple-targets`.
- Morning briefing comes through quiet hours like an alarm; turning notifications off still stops
  it.
- ~~Goals, motives and routines fold into Tasks; Tasks grows into the "you" workspace.~~ Replaced by
  the Dec 14 four-view Tasks design.
- With GitHub Actions minutes out, merge without CI and run `pnpm verify` locally afterwards.
  Admin access granted; merge everything that reviews clean.
- Start a brand and cohesion audit, including satisfying completion animations.

## December 8: agents, rituals, design rules

- One hourly agent per workspace plus a coordinator set up in onboarding and shown on Today.
- Finance chat moves into the Finance channel now. The coordinator's channel is the main Agent
  Chat. The coordinator is the first agent set up.
- Calendar gets events from Mail only when a time is agreed or given, never guesses a booking time, and may
  look for conflicts with mail and tasks. Sunday plan: Tasks picks what, Calendar picks when, the
  coordinator may refine.
- Agents' purposes must not overlap.
- The Tasks agent may close a task itself when evidence shows it's done, with Undo.
- Rituals redo (all answers): ~~custom rituals~~ (limited to morning and evening on Dec 13), no step cap, Show and Decide steps; auto-done; skip is
  one tap plus Undo; keep the streak number without warnings; remove snooze; Mac floating card off
  by default; nothing floats on web; agents read past answers by default; every ritual notifies by
  default. Rituals look special, not like a Needs you row.
- Design: rethink each product from the ground up; all redos share `docs/design/redesigns/`; the
  iPhone Finances redesign wins conflicts; decisions stack, never list; no decorative left edges;
  desktop chat is a side panel that can become its own window.
- Linear is full: specs go in `docs/specs/`.
- Never show "provide the missing detail" without a real question.

## December 9 to 10: merging and research

- ~~Sunday plan and payday become rituals.~~ Reversed Dec 13.
- Put issue notes in a Markdown file in the PR, then merge without Linear.
- Merge any finished, clean PR automatically. Calendar hold lifted.
- Finances data tools: progressively disclosed Spending; Transactions filters, sort, export and
  table views.
- Friends and shared projects on the recommended path (sharing at the Project level, owner and
  member roles, cap of 8, agents can't invite, no comments in v1). Build and merge it.
- Full authority to merge PRs.
- Nine design research essays, one thread each; a docs hub on the public site.
- Mobile app bar without Liquid Glass, Codex-style.
- Long runs go to the MacBook; fall back to the cloud after 2 minutes and say so.

## December 13 and 14: step back and consolidation

- Decision 1: adopt the [glossary](../product/glossary.md) as the contract. Automations are any
  recorded, scheduled run using nohmi and other tools; each workspace has a recommended upkeep
  automation with its own chat; the coordinator combines them on Today; rituals are the morning
  and evening chore chart. Drop "routine".
- Sunday plan moves to the coordinator automation and payday to the Finances automation.
- Live chat goes through a "Continue with [preferred agent]" split button; onboarding asks for the
  preferred agent.
- Decision 2: Tasks is the actions workspace with four views (Today, Lists and Projects, Habits,
  Goals). One Goal record. A reminder is a time on a task. Charts edited under Tasks. No Tracking
  area. Name stays "Tasks".
- Decision 3: Expo is the one UI; web and Mac wrap it; Swift only for native extras. No new feature
  work in `apps/web`. PR 520 closed. PR 562 continues as Cooper's work and converts later. A native
  Mac app is a someday goal.
- Decision 4: PR 578 is the Finance base; drop nothing from it; it stays one PR with a reading
  guide. Audit fixes from the 533 stack are rebuilt on top.
- Decision 5: no hard feature pause. Turn hundreds of branches into tens and iterate one
  workstream at a time; Foundations first.
- Decision 6: back up local-only work to `backup/` branches, then clean worktrees.
- Dec 14: keep the caught-up PRs merging without asking. Start converting the desktop app to Expo.
- Dec 14: CI must take no longer than 5 minutes on any PR.
- Dec 14: a production health check runs daily; Claude-app widgets for to-dos (finances cannot be a
  Claude widget).
- Dec 14: back up, then fix production transfer data and merge duplicate card accounts. Build a
  Repair account tool and other heal tools.

## December 15 to 18: autonomy

- Dec 15: CodeQL default setup disabled; Swift and Rust scans move to main. Keep coverage minimums
  high and write tests to close gaps.
- Dec 15: never wait on Cooper for consolidation or Expo conversion PRs.
- Dec 15: MCP tools must be as good as the UI and never show less.
- Dec 16: confirmed category answers for the transactions blocking Finance upkeep.
- Dec 17: approved the transfer groups. Categories said out loud are recorded as decisions.
- Dec 17: check stale branches for useful work before asking to drop them.
- Dec 17: agents should be able to do everything. Do not ask for approval again. Run workstreams in
  parallel and merge them.
- Dec 17: everything can merge, including the app bar redo and Tasks. Only surface what truly
  needs Cooper.
- Dec 18: consolidate all nohmi knowledge into repository docs (this knowledge base).

## December 18 · Workspace priorities and accountability

- First make Mail, Tasks, Calendar and Finances primary apps someone can use independently.
  Then let upkeep reduce work to the simplest useful decisions across all four.
- Make 100% of actions by people and agents auditable. Give the person and authorized agents
  on-demand access to view and export the original records and inspect their history. Support
  recurring reviews for omissions, misclassification and changes suggested by past corrections.
- See [master requirements](../product/master-plan.md#auditability-and-access-to-your-data)
  for coverage and [the delivery comparison](../issues/master-plan/reconciliation.md) for
  proposals still awaiting implementation and validation.

## December 18 · Defaults approved for delivery

Cooper accepted the [workspace and release decisions](../product/master-plan.md#accepted-product-decisions--december-18)
for all six epics. Keep implementation and release evidence separate.

- One app with selectable workspaces and scoped roles. Everyone including beta users can
  edit personal automations within their grants. Experimental access is separate.
- Global preset, workspace overrides and capability controls. Organize high-confidence
  reversible work automatically within authority. Ask on consequences and require explicit
  authorization for external effects. Watch only reads. Credentials, escalation and social
  actions stay human-only. Let people inspect and restrict cross-workspace context.
- Retain original data and revisions indefinitely by default with configurable retention,
  full export and erasure. Expose stored learning and its influence. Run continuous checks,
  weekly exceptions, monthly audits and on-demand reviews. Require previews for material repairs.
- Capture tasks first. Preserve deadlines and require explicit cancellation. Support private
  holds and opt-in flexible moves. Suggest habits, goals and targets for approval. Record
  reliable observations with Undo. Keep the verdict and Needs you stable.
- Prioritize Gmail, iCloud and generic IMAP. Defer Outlook and its Microsoft Entra app.
  Private reply suggestions are allowed. Sending stays under the person’s control.
- Adopt [Finance defaults](workspaces/finances.md#accepted-defaults--december-18), including
  irregular income, visible money-habit notes and optional report-only investment insights.
- Cooper purchased nohmi.xyz through Namecheap and confirmed app and iPhone registration.
  Cooper then approved Cloudflare DNS with Namecheap retained as registrar.
  [Operations](operations.md) tracks verification. Application, API and MCP origins stay unchanged.

## December 22: Today and rituals on iPhone

- Today's title is the most important text on the page and never a timestamp. This replaces “Last
  checked 6:10” as the stale title on the page.
- The due ritual's card is last in Today's header (it was above the title), semi-transparent glass
  that blends with the sky, tappable anywhere, and never a bullet list.
- Alerts use one standard style and can be dismissed with an X at the top right.
- Buttons go from most secondary on the left to primary at the bottom right.
- No section title without something under it, and no line about when things were last fetched.
- Opened rituals show one step at a time when short and the whole path when long. The ritual Live
  Activity shows what is left, can be acted on, and shares one design across rituals.
- Details: [Today](../design/pages/today.md#iphone-page-approved-december-22-2026) and
  [rituals](../design/redesigns/rituals/spec.md#card-and-opened-ritual-on-iphone-cooper-december-22-2026).

## December 23: access per person

- Friends get access per person through their invitation. The first choice is Finances only, for the
  first outside tester. See the [checklist](../issues/per-person-access.md).

## December 24: one interface, and no old builds

- The website and the signed Mac app switch to the Expo interface, and the old Vite interface is
  deleted once the switch is verified live. Three gaps are accepted as follow-ups.
- Never test or review an old build. The goal is that every merge to main builds and installs the
  Mac and iPhone apps by itself; the [checklist](../issues/expo-cutover-and-auto-ship.md) says how
  far that is.
- Toasts are for what can be undone or happened out of sight. Everything else shows on the button, in
  the form, on the page, or not at all. The [five questions](../design/feedback.md) decide, for settings
  too, and Undo stays six seconds. A held email keeps its ten.

## December 25: Notes is a workspace

- Notes is similar to Notion: made of blocks, no imposed structure, and connected to every workspace. It
  supports Markdown, HTML, CSS and JavaScript/TypeScript. Cooper approved the mockups and asked for the
  build. See the [spec](../specs/notes-workspace.md).

## December 25: the site and the app have their own addresses

- `nohmi.xyz` is only the landing page, the documents and similar public pages. The app on the web is
  `app.nohmi.xyz`. The API and MCP addresses stay. See the [checklist](../issues/app-nohmi-xyz.md).
- The landing page shows the app's newest screens and is refreshed when they change.

## December 30: workspaces are also apps on the iPhone

- Cooper wants Mail or Finances to open from the Home Screen with no page in between, and to pick between
  them in the app switcher. The same nohmi app is installed once per workspace instead of splitting the
  code. nohmi stays the full app. See the [checklist](../issues/workspace-apps.md).

## January 2, 2027: Progress

- Every workspace tracks how it is going in its own terms, and the coordinator helps when one falls behind.
  Cooper approved the mockups: five Progress pages, one page with all of them, and a weekly look by the
  coordinator. See [Progress](../product/progress.md).
