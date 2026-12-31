# Calendar

## Immediate job

See when commitments occur across the selected calendars, then open or place an
event without losing the shape of the day.

Calendar stays bounded to the viewport across all view modes. When narrow app chrome grows taller,
the calendar takes the remaining height and scrolls its own timeline rather than extending the page.

## One frame, five views

In the browser and on the Mac, Day, Agenda, Next, Week and Month share one frame, `BrowserCalendarGrid`.
Where older sections below describe a view differently, this section wins.

- **The views run from close to wide:** Next, Agenda, Day, Week, Month, in the switch, on the 1 to 5 keys and on
  the iPhone. Calendar opens at Next.
- **Nothing moves between views.** The title, the line under it, the arrows, Today, New event and the view
  switch keep their places, and every view fills the same full width. No view has a reading column of its own.
- **The line under the title always names today.** Day says “Today”, “Tomorrow · Today is Wednesday, Dec 30” or
  “In 10 days · …”; a view of many days says “Today is Wednesday, Dec 30”.
- **One mark for a day everywhere** (`dayMark`): today is Calendar's blue, as a ring until it is the day on screen;
  the day on screen is filled, in ink when it isn't today. Week and Month also wash today's column or cell in
  the same blue. The iPhone's week strip and the date picker use the same marks.
- **Today is a place, not a trick.** The button stays put and goes quiet when today is already on screen.
- **The grid never stops short.** Day and Week draw all 24 hours, and hours grow until midnight reaches the bottom
  of a tall page. An empty day, a first load and hidden calendars still draw the grid; what is wrong is said
  above it. Month draws only the weeks that touch the month, each an equal share of the page, and lists as many
  events in a cell as fit. Days of the months around it are quieter, never blocked out.
- Day sits under its week, with a dot on each day that has something. Its tasks and reminders are one line
  in the all-day lane, “5 due, show”.
- A narrow page opens Week at the day being looked at, and shortens titles instead of cutting them off.
- The time now is said in the hour rail, beside its line.

## A calendar you can touch

Every way of making or changing an event also has a button: the round + (iPhone) or New event, the event's own
page and its editor.

### iPhone

`PhoneCalendar` draws Next and Agenda as lists, and Day, Week and Month as pages the size of the screen.

- **Swipe sideways** for the next or last day, week or month. The page follows the finger, and the pages beside it
  are already drawn. The arrows, the week strip and Today move the same pages.
- **Pinch out** to come closer (Month, Week, Day) and **in** to step back. Zooming in lands on the day under the
  fingers. Tapping a day in Month or a day's name in Week opens that Day.
- **Tap an empty time** to add an event at that half hour. **Hold and drag** to draw how long it lasts. Both open
  the editor with the day, time and length filled in.
- **Hold an event and drag** to move it, in Week to another day too, in steps of 15 minutes. Letting go where it
  was picked up opens its menu. A move says “Event moved” with Undo.
- An event that repeats, has guests or can't be changed isn't lifted. Holding it opens its menu.
- Day and Week open at now, or a little before the first event of another day. They keep the hour when the page turns.
- What lasts all day sits above the hours. Tasks and reminders due are one line there.

### Mac and web

- **Click an empty time, or drag over it,** and a small box asks only for a title. It shows the time, a calendar if
  there are several, More options and Add event. Return adds it and Escape puts it away. A click elsewhere puts away
  only an empty box, never a typed title. More options carries the title, time and length into the full editor.
- In Month, clicking the empty part of a cell opens the same box, with the saved usual time and length.
- **Drag an event** to move it, or **drag its bottom edge** to change its length. Both have Undo.
- **On a trackpad**, a sideways swipe turns one page and a pinch steps between Day, Week and Month at the day under
  the pointer. Where the days don't fit the width, a sideways swipe scrolls them instead.
- Day on a page at least 960 px wide has a small month and that day's agenda beside the hours. Narrower, it keeps
  the week strip.
- A phone-sized browser opens the full editor instead of the box.
- If nohmi can't tell whether an event was saved, the box stays and checks the calendar before trying again.

Not built: dragging an event to another day in Month.

## Agenda timeline

Agenda on iPhone, the browser and the Mac is one component, `AgendaDays`. Next draws the rest of today
with the same `AgendaTimeline`.

- **All day is not a time.** What lasts all day is a chip under the day's name, tinted with its calendar's
  color. Longer ones say "day 6 of 8". The middle day of a timed event that runs for days is a chip too.
- **One rail.** Time on the left, a dot in the calendar's color, the name, then one quiet line: how long
  it lasts, then where. A start time shared by two events is said once.
- **What is on says what is left** ("Now, 21 min left"). A work day or anything of four hours or more says
  when it ends.
- **Today** folds what is over under "Earlier today", marks the present moment in red, and names free time
  only when every calendar was read. A meal with no room or a stretch with no break sits at its own time.
- Tasks and reminders due that day follow the timeline.
- The first day has no heading where the page title already names it.

A meal named on the calendar is room for that meal and a break. An event that only marks work hours
("Work", "Office", "WFH") holds other events, so it takes no free time, is never an overlap and never makes a
stretch without a break. The words are in `packages/domain/src/calendar-titles.ts`.

A repeating event is listed once for each time it happens, under one id. Use `occurrenceKey` for keys.
Opening one shows the time that was opened; a change still applies to the whole series.

## Axis layout contract

Calendar has two wayfinding axes: the top date/all-day rail and the leading time rail.
All axis surfaces use `--calendar-axis-background`, mapped to the default page `--background`,
in every view and theme. Mark axis elements with `data-calendar-axis="top"`,
`"left"`, or `"corner"`; the shared CSS rule owns their background. Do not apply
weekday alternation, gradients, or event colors to these surfaces. The current-day
Week header is the explicit exception: it shares `--calendar-today-background`
with its timeline column. Month uses that same tint for today’s date cell; Day
remains neutral, including its all-day lane.
Today's date button can still indicate the current date.

| View | Top rail | Leading rail | Alignment |
| --- | --- | --- | --- |
| Day | Inline all-day bar | `TimeAxis` | Both use `--calendar-time-gutter-width` |
| Week | Weekday/date cells and All Day corner | `TimeAxis` | Header and timeline share the gutter token and day-column template |
| Month | Inline weekday bar | None: month has no time scale | Seven equal columns align with the date grid |

Keep spatial secondary bars inline with their view, not in the shell's secondary
outlet. Week's header stays vertically pinned, and the time gutter plus both corner
cells stay pinned to the leading edge during horizontal scrolling. Its all-day event
lanes belong to the day columns: their fades remain below the date rail and never
paint the time gutter. This separation preserves grid context without coloring the axes.

Implementation: `week-grid.web.tsx` and `month-grid.web.tsx` in
`apps/mobile/src/features/calendar`; shared axis tokens and `[data-calendar-axis]` rules in
`apps/web/src/styles.css`. When adding a view, identify its axes, apply these markers,
and verify matching computed backgrounds and column alignment in both themes.

## Composition

- Calendar is the one full-screen workspace and does not render the contextual
  or mobile workspace sidebar. Date jumping and calendar visibility stay
  available in Calendar-owned controls instead of consuming grid width.
- Calendar composes the shared secondary app bar in every view. The day bar
  owns all-day material, the week bar owns weekday/date controls and all-day
  material, and the month bar owns weekday wayfinding.
  These bars use the shared inline-placement option rather than the default
  layout outlet, preserving horizontal alignment with the spatial grid.
- The week secondary bar expands only for real all-day material and meets the
  timeline without a decorative divider.
- All-day events use compact rounded event bars. A multi-day event is one
  continuous bar spanning its occupied day columns, while overlapping events
  stack into separate all-day lanes. Each all-day control retains at least a
  24 px target with spacing between adjacent lanes. Provider date-only events
  stay on their source dates instead of shifting with the planning time zone.
- Visible event feeds collapse provider mirrors into one canonical occurrence.
  A shared iCalendar UID plus the exact start, end, and all-day state is the
  preferred identity. When no shared UID exists, non-local events may match
  only across different calendars and different connected accounts when their
  Unicode-normalized, whitespace-collapsed, case-insensitive title and exact
  occurrence fields agree. Events within one calendar, and every local event,
  remain distinct under that fallback. Managed busy/detail blocks are excluded
  from both mirror identities so separate source commitments remain actionable.
  The first visible projection supplies
  the canonical event while source associations remain available for linked
  block behavior. Backing source calendars are excluded from block destinations,
  and duplicate block relationships to one destination are presented as one
  effective visibility state while changes apply to every backing relationship.
  This conservative display rule does not merge provider
  records, and two independently created cross-account events with identical
  fallback fields remain a known false-positive boundary.
- The persistent Calendar orientation occupies the shared workspace app bar's
  `identity` slot beside the workspace switcher, with Today and the view
  selector in `context`. The primary bar remains one vertically centred 52 px
  row: its controls share one optical height, never wrap, and shed secondary
  labels before truncating the selected date. It names the selected day, week,
  or month; the calendar body begins directly with its spatial material and
  only that body scrolls.
- Week views keep their shared secondary bar vertically pinned and their time
  axis horizontally pinned. Month views keep the shared weekday bar pinned
  while the date grid scrolls. These are wayfinding anchors, not optional
  decoration.
- The app-frame controls keep Day/Week/Month, Today, period back/forward, and
  the synced-calendar disclosure in that order. The disclosure uses the shared account icon/count trigger
  with an accessible `X of X calendars` label and uses switches for visibility.
  At widths of 600 px or less, Today and Previous/Next period commands move
  into the Calendar view menu after the view choices, keeping the app bar compact.
- Timeline columns carry 15-minute rules with an hour/half-hour/quarter-hour
  weight hierarchy. Half-hour labels in the gutter make the hierarchy readable
  without counting subdivisions. At scroll-top, the midnight label remains
  fully visible below the pinned week bar. Every rule is quieter than the
  standard border token, with half- and quarter-hour marks progressively more
  subdued. Rules remain behind events, drag previews, and the current-time
  marker.
- Overlapping timed events divide their day column into equal side-by-side lanes,
  including transitive overlap groups. Reuse a free lane when an event ends exactly
  as another starts. Preserve event time/duration and accessible individual targets;
  there is no stacked/spread interaction.
- In a Mac week with native glass, reserve at least 24 points of width per
  appointment and keep the date rail aligned with the timeline. Allow the week
  to scroll horizontally when needed. Hovering or focusing an overlapping
  appointment shows its full title and time range without moving the appointment.
  Escape dismisses the preview. Enter opens the event. Closing its details
  returns focus to the same appointment if it is still present. Tab continues
  to the next appointment.
- Vertical day separation remains visible. Horizontal rules communicate time,
  not card boundaries. Week timelines alternate between two subtle
  neutral row-style surfaces so adjacent days read as distinct tiles. Today
  overrides that alternation with a restrained tint of Calendar's
  blue.
- The pinned week bar keeps weekday and date labels on its opaque navigation
  surface. Immediately below that label row, a per-day downward fade inherits
  the corresponding column surface, so alternating and current-day tints flow
  naturally into the timeline. The surface-colored fade
  with bounded backdrop blur carries through the remaining all-day area and
  into the scrolling timeline so content recedes without a hard edge. The fade
  remains translucent and paints behind header and all-day material; navigation
  content itself stays fully opaque and sharp.
- Above 900 px on Mac, put View and Date in the shared filter row. Let
  people browse months before committing a date. Picking a day pauses Follow
  Today. Choosing Calendar from the rail returns to the current day in the
  planning time zone and resumes Follow Today. Keep New event in a circular
  glass button at the lower right and return focus to it on dismissal.
  Other hosts use a shared floating pill for date jump and event creation.
  Search stays in the top navigation. The pill's resting surface uses
  the shared translucent navigation treatment, with both actions inheriting its
  foreground. Each action transforms the pill in place. Creation exposes the
  standard event fields without launching a second surface.
- The pill and its date, create, and event-detail states share one
  persistent Motion layout surface. Bounds morph with a restrained spring while
  outgoing and incoming content only crossfade; they never run a competing
  positional transform. Exiting controls become inert, and the global
  reduced-motion preference remains authoritative. On collapse, expanded
  content fades deliberately while the pill waits until the surface is near its
  resting size, preventing a full-width pill-navigation flash. Opening a pill
  surface moves focus to its primary control; Escape closes it and restores
  focus to the action that opened it.
- Selecting a spatial Calendar event replaces that pill with an event-details
  card in the same floating host used by creation. The card retains the full
  event inspector—including write capability, linked busy blocks, provider
  context, notes, edit, and deletion—without opening the legacy side sheet.
  Event inspection initiated outside Calendar keeps its existing surface.
  Its title is followed immediately by the same compact time range used on the
  spatial event card. Active events expose a live time-remaining status, and
  linked calendars live in an outlined `Shared With` section. `Details Included`
  calendars receive the full event; `Shown as Busy` calendars receive only the
  occupied time. Both rows remain visible, and their calendar-colored badges can
  be removed or added with inline controls that write through to synchronization.
  Event cards repeat this distinction in their calendar-color rails: solid for
  details included and dotted when shown as busy.
- Transient Calendar action and connection-recovery failures use the app-level
  Sonner toaster. They never insert material between the shared app bar and the
  spatial calendar or shift the grid after it has rendered. A failure that
  prevents the calendar itself from loading still replaces the unavailable
  grid with an in-context error state.
- In event creation, start and end controls size to their content and stay
  start-aligned; the duration rule absorbs the remaining inline space. At
  compact widths, the pair stacks without changing its time semantics.
- Optional location, conferencing, and related-link fields expand in place and
  dismiss back to their compact add actions. Time inputs expose editable hour
  and minute segments with an explicit meridiem. An untouched end follows start
  changes at a saved default duration; a manually chosen valid end is preserved, and
  any end invalidated by a later start is repaired using that saved duration.
- Conferencing follows the selected calendar's real capabilities. Writable Google calendars can
  request a unique Google Meet conference from Google; every calendar can attach an existing Zoom,
  Teams, Webex, or other meeting URL. Provider-generated options are never shown as available when
  nohmi does not hold that provider's host authority. Provider acceptance is not treated as link
  completion: pending generation and provider failure remain explicit in the returned event and
  produce visible, non-blocking feedback.

## Acceptance

- Local calendars remain first regardless of provider response order.
- Week headers preserve weekday/date controls and all-day events while using
  less vertical space when no all-day events exist.
- Hour rules align with the time axis in day and week views.
- Current-time, selection, event, and drag states remain visually dominant over
  the quarter-hour grid. Dragging a writable event visibly lifts it and the
  drop preview advances only in 15-minute increments. Pointer range creation
  cancels with Escape. A keyboard user can start a range using the saved default duration, adjust its
  end in 15-minute increments, and commit it into the same inline composer.
- Day, week, and month views retain an explicit app-frame date-range heading
  at every scroll position. The Today control remains a standard action, not a
  selected state. Their grid wayfinding uses the shared secondary app bar, not
  Calendar-only chrome. On narrow screens, Calendar compacts primary-bar labels
  while the secondary spatial bar remains horizontally aligned with its grid.
  At compact widths the workspace identity becomes icon-only and the range
  uses a shorter equivalent label; neither becomes a second app-bar row.
- A Calendar-enabled account that requires renewed authorization produces one warning callout with
  a direct Connections link. Automatic retry and nohmi-owned service repair remain non-destructive
  freshness state and do not interrupt the calendar with credential advice.

## Schedule health review

`/calendar/review` is the authenticated, Calendar-owned review surface for the first shipped
stewardship slice. It asks the domain/API to assess a fixed window from 30 days before through 90
days after the evidence cutoff. The server-owned playbook currently reports only these finding
kinds:

- stale or unavailable source evidence;
- recurrence that this release cannot assess;
- direct overlap between timed busy events;
- transition-buffer shortfalls from the active Calendar profile; and
- tentative holds that have not been updated recently.

The page presents loading and retryable read-error states, assessment-in-progress and assessment-
error feedback, and every lifecycle in the domain contract: never assessed, stale, queued, active,
maintained, maintained with findings, blocked, and failed. It also distinguishes current, stale,
unavailable, partial, and absent source evidence; unknown finding counts; a supported-checks empty
result; prior immutable findings whose current count is unknown; and open findings whose detail is
unavailable. Partial or stale evidence is blocked or shown as unknown, never converted to a healthy
zero.

Each durable review shows its evidence cutoff, next review time, playbook version, and rulebook
version. Source rows show provider, freshness, completeness, evidence cutoff, and when the source is
read-only; attention states explain evidence that cannot be relied on. Findings retain their
evidence-bound kind, severity, and last-observed time; recommendations disclose confidence,
assumptions, and tradeoffs without implying permission to act. Review responses exclude private
event prose, attendees, locations, raw provider payloads, and credentials.

This slice is read-scoped and advisory. The API may calculate findings and publish an owner-scoped,
immutable review, but neither the page nor its typed API changes events, invitations, provider
state, or user policy. Calendar judgment and versioned playbook policy remain in the domain/API.
There is no MCP change and no external client automation; MCP remains a stateless intent surface.

This is not the complete Calendar nohmi target. Durable maintenance runs and recovery,
`maintain_calendar`, MCP wiring, bounded questions and one-off decisions, explicitly approved
reusable rules, rule-authorized Calendar actions, collaboration stewardship, and travel routing
remain deferred. Live travel feasibility stays unknown until a separately approved routing
integration supplies current evidence.

## Agent-guided setup and proposals

- Calendar setup runs through the shared agent handoff and Calendar-owned skill reference; the
  Calendar page does not duplicate Settings or Agent Access.
- The durable profile names calendar/source meanings, one default writable destination,
  hard/flexible semantics, time zone, busy-block privacy, buffers, and accepted strong-evidence
  kinds.
- Removing a referenced source or losing write access to the default destination returns an active
  Calendar profile to draft for review.
- Evidence-based event creation is candidate-first. The exact destination, time, source, provider
  effect, possible exact-match hint, policy reason, and warnings are visible in the proposal
  contract before a person creates the event. Exact matching is not durable source deduplication.
  How the views fold copies of one event is in [Workspaces](../../product/workspaces.md#next-and-glances).
- The bounded intake path never adds attendees or recurrence, creates buffer events, scans Mail, or
  silently rearranges an existing non-flexible event.
- Caller-supplied evidence remains preview-only. Rule-authorized apply waits for durable,
  server-verified source ownership/revision and idempotency in a later integration.
- Important and upcoming state uses linked shared attention items after a person confirms the
  commitment, rather than duplicating event records from an unverified preview.

Day and Week both compose `CalendarAllDayEvents` with the same span layout algorithm,
plain rounded event buttons, accessible date labels, and linked-calendar indicators. Day
passes a single date; Week passes seven. Keep differences in column geometry, not
in duplicate event renderers. Month uses its date-cell event list because all-day
and timed events share that cell.

Every Calendar view consumes the available viewport below the app bar, including
narrow layouts. Floating controls overlay the calendar rather than reserving mobile
dock padding. Month rows stretch equally to fill tall viewports, retain a minimum
readable height, and scroll when that minimum exceeds the available height.

Calendar uses the default page background across Day, Week, and Month. Hour rules,
cell dividers, and the alternating `--calendar-tile-background` provide spatial
structure. The same tile token drives Week columns and their all-day fades;
Month uses it for dates outside the current month. Today remains a red tint over
the page background in Week and Month.

Floating action sizing, colors, and labels use the shared
[floating workspace actions contract](../system.md#floating-workspace-actions).
Workspace placement and opened-workflow behavior remain owned by this page.

## Saved workspace defaults

Week, month, and the date-jump picker use the saved Sunday/Monday week start. Hiding weekends still
shows Monday through Friday. New timed events, keyboard creation, and repair of an invalid end time
use the saved event duration (initially 60 minutes). Explicit selected intervals and existing event
durations retain their meaning. Default destination, buffers, and busy-block privacy are
edited through the existing versioned Calendar profile; action rules retain their approval gates.

### Shared workspace header

Calendar uses the shared title row for its date and selectable view phrase. The date remains visible at 320px. Search and account controls stay in the mobile utility row; spatial date axes remain with their grid. See [shared header rows](../system.md#shared-workspace-header-rows) for sizing and responsive placement.

Today and Calendar share `TimelineAxis`, the minute-to-pixel scale, lane geometry,
time formatting, and spatial event rendering. Today clips the grid to its remaining
day; collapsed mode shows one timed event and all-day cards with the same styling.
On Mac, keep search beside Calendar and place period arrows at the trailing end.
The phone view menu retains the arrows.

The [Mac toolbar exception](../system.md) applies only above 900 px. Phone controls
stay in the bottom-right floating surface with Choose date and Create event.
Search stays in the top navigation. The phone uses its selectable title for view switching.

### Provider calendar dates

A provider DATE names a day, with an exclusive end. Calendar and the daily brief compare
the ISO date prefixes of provider all-day events. UTC midnight carries the date through the
API, independent of the viewing time zone. Local events and timed appointments use overlap
with the planning day, so a local all-day end at 23:59 still occupies that day.

For older Google all-day rows, valid raw DATE pairs can correct a sub-day offset before
range filtering and duplicate detection. Reads keep the same record and revision. They do
not rewrite stored rows or infer a new day from an invalid or missing pair.
