# Open questions and unverified work

What is still undecided, unbuilt or unproven as of December 18, 2026. Cooper asked on Dec 17 to be
surfaced only for what truly needs him, so each item says whether it needs him.

## Needs Cooper

- **Mac hands-on pass.** The Expo build of the Mac app needs one hands-on pass in the demo app
  before signed Mac releases and production web switch to it.
- **Production controller install.** The deploy controller that ships the newest green main
  (PR 626) needs an attended install on the Mac Mini.
- **Outlook.** Needs a Microsoft Entra app registration.
- **Apple.** Register the iPhone for device builds; create the App ID for the intents extension.
- **Manifesto.** Draft awaits approval before it goes to Notion and the site.
- **Domain.** nohmi has no standalone domain yet.
- **Desktop redesign mockups.** 35 mockups await review before building.
- **Design essay rules.** Proposed rules from the essays are not adopted into `principles.md`.
- **GitHub Pro** for more CI concurrency ($4 a month). Not taken.

## Product questions without an answer

- Splitting nohmi into one app per workspace plus a hub app.
- Finances: irregular-pay budget period; whether the agent's money-habit notes are viewable; an
  optional investment-insight automation.
- Finances defaults built but not confirmed (see [Finances](workspaces/finances.md)).
- Mail learning thresholds built but not confirmed (see [Mail](workspaces/mail.md)).
- [Today’s source policy](../../apps/api/src/today-glance-service.ts) uses Mail 2 hours,
  Calendar 6 and Finances 24 or an earlier owner warning. The earlier 36-hour Finance estimate
  is unconfirmed. Keep all surfaces aligned if the policy changes.
- Upkeep: a per-workspace autonomy level vs the global review bypass; Finance's default level;
  whether "your steps" run at Watch level. (Edits on top of the subscribed version is settled in
  the [glossary](../product/glossary.md).)
- App Shortcuts: Apple allows 10 spoken App Shortcuts per app, but the plan adds up to 11 (Today 3,
  four workspaces 2 each). Mail, Today and Calendar already register 7, so Tasks and Finances
  cannot both add 2. Which phrases to cut or merge is open.
- Who in the beta may edit automations.
- Fonts: `shared.md` said Geist and DM Mono, the older master plan said Plus Jakarta Sans and DM
  Mono, and the cohesion audit said the system font on native. The brand kit is the tiebreaker.

## Docs that still disagree with the glossary

The [Tasks charter](../product/tasks-workspace-charter.md) and master design §6.6 already
describe four views. This revision aligns chart ownership, Agent Chat and synced financial
sources. [Delivery checks](../issues/master-plan/reconciliation.md) remain open for older
templates, imports, clients and tools. Preserve history when migrating them.

- The redesign rules (`shared.md`, `desktop/spec.md`, `iphone/spec.md`) are not on main, yet the
  rituals spec cites them as the tiebreaker.

## Built but not proven on a real device or in production

- iPhone widgets (Mail, Today, Tasks, Calendar) and Siri phrases.
- The new app bar (needs a native build).
- Ritual card and Live Activity on iPhone; real APNs delivery of the morning briefing.
- Mac widgets and the menu bar title in a signed app.
- Mail push in production; Fastmail and Yahoo live check.

## Not built yet

- Tasks four-view UI (Habits, Goals) and slipping alerts; [Tasks onboarding, checklist and Sunday drafts](../issues/master-plan/standalone.md#what-counts-as-underway).
- Sunday plan and payday as automation jobs; "Continue with [agent]" split button; preferred-agent
  onboarding question.
- Decision card inside ritual Decide steps; ritual pre-fill API.
- Calendar Siri actions, Live Activity, held time blocks.
- Finances iPhone widgets and Siri phrases.
- Friends: push notifications, invites in Today's decision preview, ownership transfer on account
  deletion.
- Retiring `apps/web`; retiring the old Finance chat tables.
- Mail ingest hardening against forged authentication results.
