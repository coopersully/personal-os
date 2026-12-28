# Reviews and workspace decisions

Reviews collect human decisions and actionable conditions. Use the [Expo item review](../../../apps/mobile/src/features/decisions/item-review.tsx)
and [decision stack](../../../apps/mobile/src/features/decisions/decision-stack.tsx) for new work.
The Vite dialog and drawer in `features/reviews/flow.tsx` document earlier behavior to test
during cutover. Preserve the originating page and focus on return.

## Proposed shared decision inbox

Extend this flow with [a cross-workspace scope](decision-inbox.md#enter-and-leave-a-review).
Reuse exact workspace actions, actor checks, receipts and revisions. Preserve the existing
single-workspace entry points and the current behavior documented below until the new navigation
is verified. In the proposed flow, **Next** moves on for this pass. **Show later** explicitly
defers the item across devices. Neither answers the question.

## Schedule deferrals

The [day-based deferral API](../../../apps/api/src/routes/decision-deferrals.ts) checks
the signed-in person's planning date and workspace read access. For Tasks and Calendar,
it accepts a deferral only for the current revision of a pending proposal whose source
still qualifies. A stale revision or changed source returns a conflict. Reads omit
superseded or inaccessible deferrals.

The [shared queue](../../../packages/api-client/src/features/workspace-decisions.ts)
matches a schedule deferral by workspace, choice ID and decision revision. Legacy
proposals without a decision revision use `1`. Once Calendar records a new revision
on Undo, an earlier deferral leaves the reopened choice visible. See
[M3](../../issues/master-plan/04-communication.md#m3--one-decision-inbox) for the
remaining schedule route and device checks.

## Mac chat decisions

The Mac composer has one queue across workspaces. Its hand stays neutral. The
mark beside a question identifies its source. Show the first ten items in
server order and request one more page when two items remain on the current
page. Keep the current item available if the next cursor expires and offer
a fresh read. A partial read cannot establish the total or an empty queue.

Show one question at a time with two visible actions. A left or right swipe
matches the corresponding button. Answer in the dock. Next moves to another
item without changing the current one. For a possible transfer, show the
merchant, amount, account, date and direction. Yes confirms the transfer.
No opens an inline category picker. Back cancels and Save applies the choice.
Use signed provider direction when recorded. For unsigned transfer entries
check the original transaction against the current revision before using its
sign or currency. If that fails, offer Retry and withhold changes that require
the missing direction. Never ask the person to reconstruct the bank sign.
Keep the full snapshot behavior below for explicit workspace review links.

## Entry and retained layout

Two persistent product entry locations are the workspace's attention alert (SidebarFooter/SidebarMenu for
Mail, Tasks and Finances; beside the Calendar title), and the action at the top right of its workspace
Settings header. Use the shared hand icon and **N items need review**, with singular grammar. Pending
work uses semantic warning tones; confirmed zero is neutral; unavailable counts never display zero.
Workspace search also exposes **Items needing review**, linking to `/<workspace>?review=open`
and opening the same scoped flow. It is a search result, not a separate queue or review authority.

The previous `ReviewsPage` bento layout remains in code, with its search, filters and sorting, but is
not routed or advertised. `/<workspace>/decisions` and old Finance/Mail review links redirect into the
workspace flow. Old Mail `reviewRule` links open the corresponding item in Settings. Removed item links
must report unavailable instead of silently substituting a different decision. `/reviews` falls back
to Account; Today, account summary cards and Finance's Views menu no longer advertise review pages.

## Generated links and remaining navigation gaps

At the `2d957702` merged-source checkpoint, Finance notification composition and delivery use
`/finances?review=open`. Exact contextual-question and case links use
`/finances/review?contextualQuestion=<uuid>` and `/finances/review?case=<uuid>`; the legacy Finance
route redirects into the scoped flow while retaining the target. Saved contextual answers can
reopen their owner-scoped read-only result after leaving outstanding work. These links let a
person inspect the evidence behind a message without giving the URL approval authority.

The cutover remains incomplete: assistant context still advertises `/reviews`, and Texting reply
status still returns `/settings?section=reviews`. Both fall back to Account rather than opening
the requested work. MCP approval mappings also retain legacy or bare workspace destinations.
[Texting](../../product/texting-operations.md) also retains an accepted requirement for one
unified destination when a message spans workspaces. The current flow accepts only one
workspace, so that cross-workspace destination is not implemented. Migrating single-workspace
links alone cannot satisfy it; do not substitute one workspace for the complete requested set
or claim that the current UI fulfills this target. The proposed shared flow above addresses
the gap once implemented and verified.

The producer and contract inventory distinguishes migrated Finance paths from remaining work:

- `packages/domain/src/notification-policy.ts` and `apps/api/src/notifications/service.ts`: SMS
  composition and delivery now use the Finance flow; preserve their routing coverage.
- `apps/api/src/agents/assistant-service.ts`: assistant context approval links.
- `apps/api/src/routes/texting-recovery.ts` and the literal `reviewHref` schema in
  `packages/domain/src/texting.ts`: Finance reply recovery links.
- `apps/mcp/src/app-links.ts`, attached by `apps/mcp/src/tool-surface.ts`: every MCP `approvals`
  mapping, including assistant/default legacy links and domain-specific destinations. Mail,
  Calendar, Tasks, and Reminders currently link to bare workspace routes without opening the
  review flow. Cover all mappings in `apps/mcp/src/app-links.test.ts` and navigation tests;
  arriving in a workspace alone does not prove that the requested review opens.
- `apps/mobile/src/navigation/dispatch.ts`: legacy redirects and which screen opens a review.

Migration evidence must cover notification composition/delivery, assistant context, Texting schema
and recovery route tests, MCP app-link/tool-result tests, and authenticated browser navigation.
Tests that merely assert the old URL do not prove the destination opens the requested work.
This limitation does not change domain approval or recovery requirements.

## Session behavior

- Load all snapshot pages in server priority order. A session is scoped to one workspace.
- Show one card with the decision, explanation, evidence and domain-specific actions. Use short,
  reduced-motion-aware transitions and focus the new card's title when advancing.
- Keep completed, remaining and initial total counts visible. Later skips only for this pass; it
  neither writes a dismissal nor increases completed. Offer another pass over remaining items.
- After a successful action, reload authoritative work. Advance and count completion only when that
  item is absent and the workspace source read is complete. Clarification, blocked/failed outcomes,
  and refresh errors keep the card outstanding. Disable navigation while a mutation is pending.
- Close returns to the same page and preserves its other query parameters. A newly opened session
  loads fresh work. New work arriving during a session belongs to the next session.
- Partial source reads visibly qualify the total. An unavailable source cannot produce “caught up.”

## Domain actions and authority

`review-actions.tsx` composes domain-owned APIs and existing Finance controls. Attention uses its
current version; Mail answers retain question versions and do not generalize; rule activation must
show exact bounded candidates, account scope, timing, and preserve candidate IDs, rule version,
preview timestamp and fingerprint. Active profile and successful reads remain required. Finance
uses its existing evidence/revision/idempotency and server policy checks. Neither the shared flow
nor a swipe may invent a generic approval or bypass those checks.

Source repair and provider reconnection can require leaving the flow for the source's editor or
authorization. Offer that explicit operation and retain the item until the server verifies resolution;
never present a generic Done button as proof of repair. Maintenance blockers without an answerable
question remain outstanding and can be left for later.

## Verification

Cover complete versus partial reads, failed writes, stale revisions, missing targets, Later, progress,
reopen freshness, scope preservation, keyboard focus, and desktop/dialog versus mobile/drawer behavior.
Approval-specific tests retain all evidence bindings when presentation changes.

## Transaction card refinements

Finance transaction reviews omit generic visible titles and descriptions. The transaction preview, decision kind, reason, and searchable category form a two-column grid on desktop and one column on narrow screens. Preserve an accessible card heading for focus announcements. Shared modal/drawer headers and footers use the same page-background surface. Category completion only updates the draft; the explicit decision action still submits the version-checked change.

Review flows lead with progress and decision material, without a generic workspace-review heading or instructional introduction. Keep the accessible dialog name. Suppress wrapper titles/previews when a domain adapter already renders the question, rule, or transaction; retain meaningful attention-item questions and approval consequences. Finance uses `TransactionSummary` for merchant, date, direction, and amount, with an explicit category-labeling prompt. Do not infer currency when it is missing.

On mobile the responsive drawer spans the viewport, including widths between 640px and the desktop breakpoint. Review footer actions remain side by side: Later is a quiet ghost action, Check status is secondary, and Review remaining is the primary continuation. The close icon is the only explicit dismissal control; do not duplicate it with Done or Close in the footer.

## Review recovery and exact targets

Attention action reads filter by the exact owned item ID before applying the result limit. Mail
question cards use the signed-in, owner-scoped `GET /v1/mail/questions/:id` endpoint rather than
searching the bounded status overview. Check status refreshes the selected action's revision as well
as the session snapshot, so a version conflict can be recovered without reopening the flow.

Mail rule approval always displays the match condition and future actions, including retention timing,
even when the bounded preview has no candidates. Mail maintenance blockers retain their title,
explanation, and preview evidence when no question is available to answer.

Reviews navigation always uses a compact hand action with a content-sized count pill, at desktop and mobile widths and in both sidebar states. The accessible label and tooltip retain the exact count.

Decision queues show one card face at a time. Next advances the queue. In manager chat, a workspace-colored outline encloses the decision and composer when replies reference that decision. A disclosure above the card shows the pending count. Collapsing it detaches the draft and leaves one borderless row above the composer. Expanding it links the draft to the visible decision. Sent replies retain their decision reference after the queue advances.
