# Mobile frontend standards

This is the canonical entry point for nohmi's Expo mobile UI. It consolidates the accepted
interaction decisions from the mobile workspace and Tasks refinement work. It defines the target
contract; code, tests and the implementation log establish what is delivered. The frontend owner
maintains this document and [mobile forms](mobile-forms.md) together with shared components.

## Platform and shared product

Share API/domain contracts, entity vocabulary, account preferences and product behavior with web.
Use native mobile presentation where it improves interaction; parity does not require identical
layout. Follow the design system, feedback rules and account/record authority boundaries.
Use theme tokens, shared atomic primitives and feature compositions instead of page-local copies.

Use Apple's actual native tab bar on supported iOS, including system Liquid Glass, selection,
dragging, labels and animation. Do not recreate it with a blurred custom bar. Native menus and
pickers own their selection marks, sections and dismissal. Use real platform glass rendering for
approved glass controls, with an honest fallback on unsupported platforms/web. The vertical
workspace selector is an explicitly accepted custom interaction using native glass, not a claim
that Apple provides a vertical tab bar. Avoid fake glass shaders or custom tab indicator physics.

## Shell, navigation and motion

Keep shell chrome small and stable. The top search row spans available width; its leading
workspace icon opens the workspace selector and replaces the magnifier. Its trailing account
control opens account identity, Settings, Workspace settings, Agent settings and Log out.

The workspace selector supports tap-to-open/tap-to-select and press/drag/release selection,
with native haptic selection feedback on meaningful changes. Leading menu icons align with the
trigger icon; selection accessories sit at the trailing end. Use the same glyph's outline and
solid states with workspace color for highlighted/selected identities. Unselected glyphs stay
neutral. Prefer system interaction behavior wherever available.

Workspace changes communicate a vertical relationship; pages within a workspace communicate a
horizontal relationship. Animate contents inside stable search/body/tab-bar bounds, not the
entire shell flying away. Keep transitions brief and responsive to rapid selection; interrupt
rather than queue them. Respect Reduce Motion, avoid loading flashes and keep existing content
visible during refresh. System tab-bar animation takes precedence over custom motion.

Workspace-specific tab definitions belong to the navigation registry. Selected icons use the
solid counterpart and workspace color; unselected icons retain outline and neutral color. Keep
standard Apple tab labels where supported. Never replace working native dragging with a mock.

## Components, geometry and identity

Use the 4-point spacing scale, 16-point grouped-surface radius and 44-point minimum touch targets.
Content cards/rows anchor their identity icon or checkbox top-left and their action top-right;
wrapped titles do not vertically center these glyphs. Keep checkbox-to-content spacing compact
without overlapping hit targets. Completed checkbox containers contain a plain checkmark.
Settings rows instead vertically center icon, label, value and accessory.

Use the canonical entity dictionary for association fields and headings. Entity icons appear
before List/Project labels and project/list page titles. Use the canonical reicon registry and
generated native assets; system control rendering is not permission to introduce another icon pack.
Customizable record icons/colors are separate from workspace identity and reflect saved choices.

[Mobile forms](mobile-forms.md) owns identity/title/description composition, example placeholders,
compact idle rows, expanded editing, tags, appearance, dirty state and floating Save. No ordinary
fields hide behind More details/Show more. Record time zones always inherit account preferences.

## Actions and feedback

Zero actions means no control; one action means an accessible icon button; multiple actions use
a native vertical-ellipsis menu. Put ordinary actions first, then a separated destructive group
at the bottom in red. Actions have semantic icons. Record cancel/trash are destructive; Close or
Cancel in a picker only dismisses that draft. Preserve explicit destructive confirmations.

Primary capture uses a floating glass plus, not a small heading-level Add link. Editors use the
floating bottom-right plain-check Save, with safe-area and keyboard clearance. Close sits top-left
until an explicit edit; then Cancel prompts before discarding. Untouched Save is disabled; dirty
Save also respects validity, pending, conflicts and permissions. Lifecycle actions stay top-right.

Use Sonner for discrete pending/success/failure feedback, preserving one toast through the action.
Do not inject action-result banners into content. Successful background autosaves remain quiet.
Never treat an uncertain write as failure that can be blindly retried. Preserve drafts/revisions.

## Task organization and view controls

Tabs are To-do, Projects, Lists, Browse. To-do defaults to open items due today or overdue, ungrouped, with Auto ordering.
The due filter is removable and all view options remain editable; Reset view restores these defaults. Pinned lists/projects occupy only their horizontal pinned
section; omit an empty pinned row. Inbox remains the default list for unorganized tasks under Lists.
Browse has no Add action. Upcoming and History share its top cards; below them group Task views
(All, Tasks, Reminders, Scheduled), Storage (Archive, Trash), and Preferences.

Upcoming means due/reserved after today; Scheduled means a task has reserved time, regardless of
date. History contains completed/cancelled records outside archived containers. Archive contains
archived containers, not merely closed projects. Trash contains deleted records and supports
Restore. Give Archive and Trash distinct icons. Trash does not offer capture or permanent deletion
without an explicit product decision and confirmation. A failed restore keeps the item recoverable.

Filters live in a bounded sheet; sort/group use native selected menus. Display human-readable
active chips and effective sorting/grouping beside results. Preserve fixed destination scope,
distinguish filter reset from view reset, and make saved defaults explicit. See the detailed form
contract for geometry, state and reset behavior. Do not scatter configuration through result lists.

## Account health presentation

Finance account lists and detail screens omit the default Plaid source label; other providers
remain explicit. Update times are relative (for example, “10 min ago” or “3 days ago”) and
refresh while visible. Use semantic warning yellow for stale/retrying or missing synchronization,
and destructive red for blocked/reconnect-needed accounts. Keep status text alongside color;
manual accounts are not synchronization failures. Account lists keep health styling separate
from institution identity and balances.

## Record quick actions

Today task rows and Tasks rows expose native long-press menus with Complete/Reopen,
Defer 1 hour, Defer to tomorrow, Defer 1 week, Cancel task and Move to Trash as applicable.
Tasks retains Select in this menu for bulk operations. Read-only records expose no mutations;
Trash offers Restore. Cancel and Trash require confirmation. Deferral uses the existing account-
timezone shortcuts: one elapsed hour, or 9 a.m. tomorrow/seven calendar days from today.
Confirmed mutations refresh both Today and Tasks and use Sonner, including undo for lifecycle actions.

Finance transaction rows offer View and Edit through long-press. Plan category rows offer View
transactions, Rename category and Change icon. Name/icon customizations are account-backed display
preferences keyed by the original category, preserving budget IDs and transaction matching. Plan and
its category detail use those customizations; they do not rename provider taxonomy or recategorize
transactions. Concurrent preference changes require reopening the editor before another save.

## Accessibility and verification

Preserve Dynamic Type, meaningful accessible labels, checked/selected/disabled states, keyboard
avoidance, safe areas and sufficient contrast. Color and haptics supplement text/shape, never carry
meaning alone. Verify creation/editing, populated/empty/long content, modal cancellation, rapid
navigation, native tab dragging, filter clearing, conflicts and recovery. Never claim native
visual acceptance from web preview or unit tests alone.

Notification permission is contextual and user initiated. Use standard OS permission/settings
flows, account-owned scheduling and generic lock-screen copy. Report only confirmed scheduling
or delivery outcomes. Local notifications do not guarantee always-on cross-device monitoring;
see the notification boundary record for current limitations.

## Glass contrast and action consistency

Glass controls must remain readable over their actual rendered material, not merely the page
background. Header capsules use a legible dark foreground on the native light glass treatment;
menu content follows its light/dark menu appearance. Keep enabled text/glyphs at primary emphasis
and disabled buttons visibly present with a distinct disabled state. Inspect both appearances
and the editor header, floating Save and native popup together. Retain native glass rendering.

Menu text and icons share the same semantic color, including destructive red. Dropdown action and
choice glyphs are 16 points alongside 17-point labels; the workspace selector uses 18-point glyphs.
Native menu artwork is single-resolution at its intended point size because UIKit extracts its
original pixels and can ignore SwiftUI frame modifiers. UIImage menu
assets preserve original pixels, so use generated semantic-color assets when template tint is
unavailable. Reuse the exact Trash/Archive glyphs from their destination pages. Cancel record
uses the cancel glyph; never substitute a disconnected-link icon. Ordinary actions and their
icons remain neutral. Keep these rules in shared controls, not page-specific patches.


### To-do urgency and rescheduling

Auto ordering is server-side before pagination: open items due within the next ten minutes rank
first, then High/Medium/Low priority, then earliest deadline, then stable identity. The default
membership includes only open items with a deadline before the end of today in the account's
planning timezone; undated, completed and future-due items remain available through filters.
A reservation today does not pull a future-due item into this default. Display groups, when
explicitly chosen, take precedence; Auto orders within each group. Cursor pages share their first
page's clock; a fresh refresh recalculates urgency. Mobile Auto views refresh every minute.
Auto is a view option and To-do default, not a persisted workspace-wide sort preference.

Overdue means an open, non-trashed item whose due timestamp is in the past, including earlier
today. Use a subtle destructive-color surface tint and a red, explicitly named Overdue date;
keep title and other metadata in their normal colors. Include deadline time. The due-date editor
retains red date treatment while the draft deadline is past. Quick draft-only choices are In 1
hour, Tomorrow at 9 AM, and In 1 week at 9 AM, all relative to now/today in the account timezone,
not relative to the old overdue date. Use calendar days across DST. Save/Cancel retain their
existing semantics; a shortcut never saves automatically. Clear removes the deadline.


### Permanent lists, header rhythm, and toast presentation

Inbox is the permanent default List. Show a quiet secondary “Permanent” label alongside its
name in the directory and below its name when pinned. Do not imply that it is locked or unusable;
it still opens and can be pinned. Its protected identity has no edit/archive action.

Page titles have 16 points before unfiltered content. A title row containing view actions owns
12 points below the row; the heading and action must not add their own bottom margins inside it.
Active filter chips have 8 points below them, then the result summary has 12 points before rows.
Use the same 20-point page inset across lists and directories. Avoid additive margins that leave
a large empty band between the title and filters.

Use AppToaster everywhere, with one active default-channel host: the root normally, or the host
inside the native task/container editor sheet. Enable Sonner stacking with up to three visible
notices, 8-point separation, and five-second ordinary notices (Undo keeps its longer window).
Use an opaque contrasting surface, legible text, subtle border/shadow, and an explicit close
control; never translucent glass for feedback. Keep Undo buttons at least 44 points tall. Update
one toast ID for loading/result; name outcomes such as “List pinned” rather than a generic Saved
when the action has a more informative name. Do not duplicate the same toast in root and sheet.

### Finance workspace destinations

The approved mobile Finance map uses Overview, Spending, Plan, Accounts, and Assistant
as five stable native tabs. Spending owns Summary and Transactions; Plan owns Budget,
Cash flow, and Wealth. Assistant presents the existing conversation, review queue,
and recorded activity; it does not create a second decision store. Preserve the native
system tab bar, selected workspace tint and filled icons.

Finance summaries must preserve the server's currency, contribution basis, coverage,
and freshness qualifications. Unknown included balances are not zero. Do not display
legacy aggregate totals unless included balances, ownership and currencies are known.
Expected recurring amounts must distinguish income from obligations with signs and labels.
A scoped spending ledger identifies its contribution total separately from full record
amounts. Shortcut destinations preserve the intended subview on repeated navigation.

Native Finance implementation and its remaining web-parity work are tracked in
COO-210 — Mobile Finance; this target map is not a claim of full delivery.

## Finance totals and recovery

Money uses `$1,234.56` for USD; missing currencies remain explicit and other currencies retain
their code. Cash, investments, debt and net worth qualify independently through the shared domain
calculation. A source issue must not suppress an unrelated position. Unknown balances are never
zero; preserve signed assets and liability credits. Show an unavailable amount with its specific
reason and link to the affected account, not a repeated “View by account” placeholder. Never
combine currencies or include possible duplicates without resolution.

Spending retains its date range between summary and transactions. Search and posted/pending
filters operate on server results, not only loaded pages. Exact category drill-downs retain their
server revision and contribution scope. Native tab return refreshes relevant stale reads rather
than invalidating the whole workspace. Missing account timezone offers a Settings destination.

Plan separates monthly category limits, budget proposals, upcoming schedules and wealth; a bill
schedule must never imply a projected bank balance. Conversation sends require server readiness,
retain the draft and delivery key after uncertain results, and acknowledge only confirmed delivery.
Review actions use displayed revisions and disclose whether a decision was actually applied.

Sonner status icons must be visually distinct from the single dismiss X. Action labels are centered
in consistently rounded controls with at least 44-point height.

Overview KPI cards show their label and amount, with a separate 44-point information trigger.
Calculation assumptions, included accounts, coverage and source freshness belong in a scrollable
native info sheet. Healthy cards have no explanatory subtitle. Meaningful limitations retain a
short tappable status (Partial total, Needs update, Unavailable); the sheet explains all applicable
limitations. Keep the amount’s destination separate from the information action.

Accounts uses the shared header search and the same segmented control as Spending for Cash,
Investments and Debt; show Other only when needed to keep uncategorized assets reachable.
Budget summary and monthly category utilization share one card. Each progress track compares
spending with its own category limit, with spent/limit amounts and explicit remaining or over-limit
text. The spending-budget ring uses authoritative whole-month totals from the human-qualified
baseline, including unbudgeted/uncategorized spending in that baseline's account universe. Never
compare to the latest proposal or sum nested display groups. Require a matching month, complete
coverage and a positive baseline spending budget; otherwise show unavailable. The proposal amount
remains separate because it can also allocate money to savings, debt or goals. Expose the ring's
baseline spending denominator in its accessible description. Preserve approved/proposed state and
the period for each source.

Budget headers use a readable month name and compact version (v1). Hide the normal Approved
state; retain proposal and other exceptional states.

Budget category bars use the Finance tint within pace, warning amber when the spent fraction
exceeds the elapsed local-day fraction of the current month, and destructive red after spending
exceeds the limit. Use the account timezone and the real month length, allowing the whole current
day. Pair amber with “Pacing high” and red with an explicit over-limit amount; color is not the only
signal. Do not duplicate the category heading/month within the monthly budget card. Category
progress and allocation rows reuse the domain's semantic category icon mapping and native generated
registry assets, with a category glyph fallback for custom labels.

Budget category rows open a detail view of their contributing transactions and a monthly limit
editor. Drill-downs must share the budget calculation's split, reimbursement, refund and posted-only
rules; a transaction's top-level category is insufficient. Limit edits retain the record identity,
bind to the displayed revision, and preserve server approval/input outcomes. Use the standard
Close/Cancel, discard confirmation, floating Save and above-sheet Sonner feedback.

Account identities use validated provider institution artwork without recoloring it. Missing or
failed artwork falls back to institution initials, never a fabricated company logo. Reuse the same
identity component in account rows and details.

### Transaction conversations and review

- Needs your input cards show merchant, amount and category, and open the canonical transaction details page. Details place attention on the category row itself, with direct selection and approval. Do not duplicate the field with a separate Choose category banner/button. Notes remain optional and never count as a missing required field. This is record state, not action-result feedback.
- Money uses a currency prefix, with `$` for USD and legacy records without a currency. Explicit non-USD source currencies remain identified; missing amounts remain unavailable and mixed-currency totals are not combined.
- Message nohmi from transaction details opens the workspace conversation with a removable transaction attachment. Show merchant and amount before sending. Attachment removal preserves the draft; confirmed delivery clears it. Unavailable references block sending until removed, and uncertain retries retain both the reference and delivery key.
- Sent references remain accessible in conversation history. Chat context is distinct from a transaction note and does not itself confirm a categorization change.

### Workspace conversations

Chat uses a bounded, flex-sized transcript beneath fixed page controls. Only the transcript
scrolls; the composer stays at the bottom above navigation and follows the keyboard. User
messages align right and assistant messages left, with readable theme-aware bubbles and sender
labels. The multiline input has a maximum height and scrolls internally after that. Keep
pagination explicit: open the latest 50 messages and load older pages above them. Refresh every
five seconds only while the transcript is focused and foregrounded, so asynchronous replies appear
without reopening the workspace. Stop polling on blur/background. Preserve reading position when the user is away from the latest
messages. Sending retains the draft and idempotency key until the API confirms delivery;
connection readiness must remain honest and action outcomes use Sonner.

### Fields needing input

Preserve the standard settings-row layout, spacing, icon, label and background. Color only the value yellow when it needs attention or a decision (for example, Uncategorized). Color the value red when it is known to be incorrect or past its deadline (for example, an overdue task date). Do not add yellow row backgrounds, borders, warning icons or duplicate callout panels. Keep the actual value readable and expose the reason through an accessibility hint so color is not the only signal. Keep the label/value row vertically centered and tappable. Open a focused picker directly from details instead of requiring the full edit form for one field. Put suggestion approval beside the suggested value. Optional empty fields do not need attention styling. Clear attention only after a confirmed save or review resolution; pending, failed and unconfirmed writes retain the real record state and use Sonner for feedback. Refresh associated queues so the item also leaves Needs your input after resolution.

Finance applies value-only attention styling to unknown ownership, reconnect/sync status and unavailable expected amounts. Intentional states such as excluded-from-planning, manual accounts, optional notes and ordinary debt balances are neutral, not errors. Invalid entered amounts or ownership percentages are red; pacing high is yellow and overspending is red. Source-owned values stay read-only. User-owned planning/ownership, notes and monthly limits are editable from their detail rows with bounded controls and revision checks.

Category identity follows the record throughout transaction lists, detail rows, editor options, conversation attachments and spending/budget groups. Prefer the validated group icon supplied by the API, then the shared semantic category mapping; custom buckets use the bucket fallback. Never substitute a generic receipt/wallet for a known category, and never invent an identity for an unavailable category.

Coming next and Cash flow show the scheduled date, saved recurring type and matching icon, signed amount, and expected status. Recurring types (Income, Bill, Subscription, Savings) are distinct from transaction-category assignments; never infer a transaction category from the merchant name. Upcoming previews sort chronologically and exclude matched or superseded occurrences.

### Briefings and compact record rows

Today is a short, cross-workspace briefing: Needs you, Coming up, and Handled for you. Bound each preview to three entries and link directly to the existing entity detail or workspace view. Use Tasks' authoritative Auto ordering for today's open work, including overdue tasks; combine upcoming tasks/reminders with expected Finance occurrences using the user's timezone. Label expected amounts rather than implying payment. Only confirmed applied agent actions belong under Handled for you; pending proposals and the user's actions do not. Distinguish partial/unavailable reads from an empty or all-clear state and make freshness and refresh accessible. The current native slice covers Tasks and Finance, not Mail/Calendar or complete connection monitoring.

Record-row trailing values and disclosure/actions occupy the heading line only. Descriptions below it use the full available content width, aligned with the title; do not reserve an empty trailing column beside every description line. Leading identity icons remain top-left and actions top-right. Use the shared `RecordRow` for informational rows; preserve vertically centered settings rows for editable label/value fields.

Today’s date/title sits in a decorative hero whose sky color continues behind the native search bar and top safe area. The briefing below uses the standard page canvas with rounded top corners, exposing the hero at the corners like a resting drawer. This is a static page composition, not a draggable sheet. Keep decoration noninteractive and hidden from accessibility; preserve native search and workspace interactions and readable contrast in both themes.

Today’s accepted sky direction is Atmospheric wash: smooth location/time/weather-driven gradients
and soft haze, with no dithering, rings, illustrated sun/moon, or particles. Sky color follows solar
conditions independently of app light/dark mode; keep the briefing canvas opaque and theme-standard.
Use a small weather/location caption for opt-in and fallback clarity. See
[the mobile sky boundary](../engineering/mobile-today-sky.md) for permission, freshness and lifecycle rules.

### Transparent sticky workspace search

The workspace search header floats above page content without an opaque full-width backing strip.
Keep its native Liquid Glass capsule and reserve its safe-area-plus-header height inside page content
so initial headings never sit under the controls. Shared Screen and virtualized Tasks lists use the
same header inset; scrolling content and decorative backgrounds can pass behind the fixed header.
Keep the glass material's system appearance stable during scrolling; adapt foreground contrast
without changing the navigator or scroll surface's identity.

Today’s sky belongs to the hero, not the page canvas. The page and bottom safe area use the standard
canvas color; the rounded briefing drawer overlaps the hero’s final band. Today disables elastic
overscroll so pulling past either end never reveals an empty sky-colored gap. Status-bar and search
foregrounds follow the sky while it is behind them and return to page contrast once it scrolls away.

## Settings navigation target

Settings is an account utility, reached from the account menu. It has no bottom app bar or tabs.
Use a searchable root list of top-level destinations organized by section headings; each row
opens a child page in a native navigation stack with standard Back navigation. Account, Personal,
Workspaces, Intelligence and App are groups in the list, not additional mandatory landing pages.
Workspace Settings and Agent Settings entry points deep-link into the same tree. Follow Apple's
Settings hierarchy when an interaction is unspecified, while retaining this document's row,
identity, feedback, glass, attention-color and form contracts.

The migration includes Goals, Motives, Rituals and their history alongside account, workspace,
connection, agent and app configuration. Desktop-only controls stay platform-specific. This is
the approved target; implementation and release evidence are tracked separately under
COO-211 — Mobile Settings and the mobile Settings implementation plan.

Settings object-list pages use the shared floating plus at the bottom right for primary creation. Form submission and contextual additions within an editor retain their appropriate form controls. Settings version/build metadata appears in the root footer, not a separate About destination. Task Projects use the box identity; personal goals retain the target identity.


Native Settings uses focused children for connected accounts, device sessions, invitations, agent
setup/reviews/access/policy, Mail rules, Calendar sources and text-message policies. General rows
stay neutral and workspace subtrees retain their own accent. Routine pull refresh uses the native
spinner, silent success and one Sonner error, following Cooper's explicit preference. Native-stack
controllers own status-bar contrast, including Today sky overrides; generated iOS configuration
must enable controller-based status-bar appearance rather than suppress framework warnings.

## Ritual settings and lock-screen progress

Morning and Evening share a compact Schedule section and a numbered Steps list. Each step shows
its name, response style, repeat days, and optional status. Tapping opens one focused sheet with
Name, Step type, Optional, Repeat, and Position. Reordering preserves step identity; removal
requires confirmation and cannot remove the final step. Done returns to the unsaved routine;
the routine Save commits the draft. Avoid a separate configuration card for every step.

The intended lock-screen experience shows unfinished routine steps, removes only server-confirmed
answers, and ends when finished. Tapping opens the current ritual in nohmi. Keep the visible
preview to three steps plus the remaining count and a circular completion gauge, with all steps
available in the app. Its sky gradient uses the ritual’s scheduled local time so it can render
without a weather fetch.
The lock-screen card pairs the ritual title and remaining count above the step list. Today at a
Glance shows a glass shortcut inside the sky header while a Morning or Evening ritual is active,
with a sun or moon icon and a secondary ritual label. The shortcut
opens the same current ritual screen. The ritual
screen extends the Today sky behind the entire checklist. Rounded glass task rows use
completion circles. A ring beside the title and weather description tracks confirmed steps. The last saved step automatically
finishes the ritual, with a retry available if completion fails. Glass task rows show a completion circle. Answerable rows show their input type and open a sheet
where the user enters and submits an answer. The Today shortcut leads with the remaining step count.
Respect dismissed activities, disabled OS permissions, snooze, expiry, account boundaries, and
iOS's eight-hour active limit; do not promise indefinite display or guaranteed background timing.

The local implementation starts/updates an ActivityKit Live Activity when the signed-in native
app observes an active occurrence. On iOS 26+, it also hands the next four occurrences (including a
confirmed snooze deadline) to ActivityKit for scheduled starts while the app is closed. Opening
nohmi refreshes this bounded schedule; changes made elsewhere are reconciled on the next open.
Older iOS versions support foreground starts only. Expo Go cannot run the native extension.
Cross-device updates while suspended and replenishment without reopening need APNs delivery and
are not implemented. OS acceptance and simulator builds are not proof of signed-device delivery.

### Ritual Live Activity external boundary

- Owner/capability: mobile rituals projects existing authenticated API occurrences into
  `expo-widgets` / ActivityKit; the API remains the authority for answers and completion.
- Configuration/authority: the Expo widgets plugin generates the extension and app-group
  entitlement. A signed device build and OS Live Activity permission are required. Expo Go cannot
  exercise the extension. Never put API credentials in the widget payload.
- Transport: the existing authenticated HTTPS ritual API; the local ActivityKit bridge has no new
  network endpoint. APNs push-to-start/token registration and backend delivery are absent.
  The bounded `expo-widgets@58.0.27` patch exposes native iOS 26 scheduling until upstream supports
  it; remove the patch when equivalent upstream scheduling is available and verified.
- Time/capacity: foreground refresh is 30 seconds; native content is bounded to three truncated
  labels and a count. `expiresAt` is the stale date. iOS owns lifetime and dismissal.
- Commit/delivery: only confirmed ritual responses enter the shared cache and activity projection.
  Native operations serialize; duplicate activities are ended, and one start attempt per occurrence
  per mounted session avoids repeatedly recreating a dismissed activity. Pending native schedules
  reconcile by occurrence URL and serialized content, retaining unchanged entries and cancelling
  removed/changed ones before replacement. ActivityKit owns the durable future handoff; no JS timer
  is used to wake a suspended app. SecureStore records the native schedule owner, so offline launches
  preserve that owner's schedules. Confirmed sign-out or an owner change cancels both pending and
  active activities before authorizing the next owner's native operations.
- Recovery/observation: foreground refresh reconciles saved API state. Native failures use Sonner;
  the in-app ritual remains usable. Authentication boundary changes clear activities before the next
  owner can start one. API errors retain last confirmed data, never invented completion.
- Evidence: projection tests cover incomplete/invalid answers, terminal/snoozed/expired states and
  bounded content. The ARM64 Release simulator build (including the extension) compiles and launches
  to sign-in. Simulator builds use ad-hoc signing so Keychain and app-group entitlements work;
  disabling signing produces an unusable authentication/container boundary. Simulator extension
  rendering, signed-device permissions and actual background
  scheduling/push delivery require separate native evidence before release claims.
