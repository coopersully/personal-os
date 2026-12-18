# Open questions and unverified work

As of December 18, the [accepted defaults](../product/master-plan.md#accepted-product-decisions--december-18)
are sufficient to start all six epics. Use [operations](operations.md#domain-and-host-readiness)
for access evidence and the [delivery plan](../issues/master-plan/README.md) for implementation.

## Needs Cooper

- **Access when needed.** Complete Apple Developer sign-in to verify the registered phone
  and extension profiles. For a future domain migration confirm the DNS provider and
  production switch separately. Namecheap and the existing Mini tunnel were accessible.
- **Before release.** Try the demo Mac app before the signed Mac and web cutover. Review
  desktop mockups before adopting the redesign. Approve the manifesto before publication.

## Remaining validation and choices

- Resolve the proposed eleven spoken shortcuts against the ten-slot budget before the next
  Tasks and Finances additions. Check for overlap with the seven already registered.
- Test the [Mail thresholds](workspaces/mail.md#accepted-starting-behavior--december-18) and [Finance defaults](workspaces/finances.md#accepted-defaults--december-18)
  on representative histories. Preserve current freshness limits of 2 hours for Mail,
  6 for Calendar and 24 for Finances, subject to earlier owner warnings.
- Compare the [standalone journeys](../issues/master-plan/standalone.md) in beta. Record
  which enhancements can follow the first complete release. Reconcile missing design
  references before using them and keep essay proposals separate from adopted principles.
- Defer Outlook and its Microsoft Entra application. Neither is a release requirement.
  Additional CI concurrency remains optional.

## Remaining documentation work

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
