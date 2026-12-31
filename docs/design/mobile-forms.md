# Mobile settings-style forms

Parent contract: [Mobile frontend standards](mobile-frontend.md).

This is the shared contract for Expo record editors, preferences, and association controls.
Tasks, Reminders, Lists, and Projects are the first consumers. It supplements the design system;
API contracts and existing ownership/revision rules continue to determine mutation behavior.

## Row anatomy and alignment

A settings row reads as **entity icon (when meaningful) → label → current value → accessory**.
Center all four vertically within the row. Give the label and value bounded, flexible width;
long values truncate in the trigger and remain available in the picker. Labels may wrap without
clipping, and larger accessibility type must grow the row. At larger text sizes, shared navigation
and read-only detail rows stack the label above the full-width value so neither becomes a narrow
word column; retain the semantic icon, accessory and complete accessible name. Use explicit accessible names containing
both the label and current value. Preserve disabled and selected states.

Content cards are a different pattern: their identity icons, task checkboxes and trailing record
actions anchor to the top edge. Do not apply that rule to settings rows. The same entity icon can
therefore be top-aligned on a project card and vertically centered in a Project association field.

## Shared components and geometry

- `TitleField` owns the prominent, growing record name/title input.
- `Field` owns a persistent label and its text input. Stacked labels and multiline notes are one
  field block, not a key/value row; multiline text starts at the top of its input.
- `Choice` owns finite single-selection choices using the shared app-drawn menu, or both choices in the row
  with `pair` when there are always two short ones ([menus](menus.md)). `SearchableChoice` owns entity association selection with
  the canonical entity icon, search, selection, cancellation, and a no-results state.
- `ToggleRow` owns label/switch presentation. `DateField` owns the native date/time control.
- `Section`/`Group` own rounded surfaces and inset seams. `FormBody` owns scroll and keyboard insets.
- `formRow` (`components/forms/form-row.ts`) is the single row geometry: minimum 56 points high,
  16-point side padding, 12-point vertical padding and gaps, vertically centered contents. Every
  label/value, toggle, picker, navigation and action row uses it; `styles.settingRow` is an alias.
  Keep interactive targets at least 44 points. Use the theme's 4-point spacing scale and 16-point
  grouped-surface radius. Never give one screen's row its own padding.
- Rows always sit inside a `Section`/`Group`. `SectionNote` owns explanatory or read-only copy in a
  group (secondary, ink or warning), `SectionItem` gives a content row such as `RecordRow` the
  group's side padding, and `SectionFootnote` sets copy under the group it explains.
  A group's title and footnote start on the group's edge, never indented to its rows. Rows passed in a
  fragment get the same seams as any other row.
- `insetRow` is the same row for a surface that already pads its sides, such as a finance card.
  When a shared row component (`EnumChoice`, `Field`, `ToggleRow`) sits in such a surface, wrap it
  in `PaddedSurfaceRows` so it lines up with the surface's other rows instead of indenting twice.
  `formBlock` is the padding of a stacked block: a label above its editor or chips.
- **Text lines up with the text around it.** A lone `Action` starts its words on the page's or card's
  own edge, and straight inside a group on the rows' edge. It works that out itself, so never wrap one
  in a margin or padding. Commands that follow text and sit side by side go in `Actions start`. In a
  row that already pads its sides, pass `inline`.
- Shared rows bring their own side padding. Inside a `Card`, wrap them in `PaddedSurfaceRows`, or they
  sit one step deeper than everything else.
- An expanding row (date, time, tags, an inline finance editor) ends with `Actions`: one
  right-aligned line of text `Action`s, dismissing command first and confirming command last.
- `TitleField` owns the leading identity slot of a record title; do not position an icon beside it.

### Shared chrome

These live in `apps/mobile/src/components` and are the only way to build form and settings chrome:

- `editorDismissOptions` declares a stack screen's leading Close, Cancel, Back or Done. On iOS it
  is a native bar item, so UIKit owns the glass, label width and centered title. Do not pass a
  custom view as `headerLeft`: the bar wraps it in a second, icon-sized glass capsule.
- `editorActionsOptions` declares trailing record actions: none renders nothing (never an empty
  glass circle), one is a native icon button, several use the shared ellipsis menu. It takes the
  screen's theme so a destructive action stays red. Never set `headerRight: () => null`.
- `SheetHeader` is the header of an in-content sheet. Both side slots reserve the wider side's
  width, so the title is centered on the sheet and a long title truncates between the controls;
  the title is hidden until both sides are measured. Its way out is always at the top right: an X
  for Close and Cancel, or the word Done when closing keeps the changes. `leading` holds an optional
  secondary control. The confirming control is never in the header: use `FormSave` at the bottom right.
- Name the task in the stack header, such as “Edit transaction.” A record title keeps its spelling. A screen has one title: the bar names the kind of screen and the
  page heading, when there is one, shows the record's own name. Never repeat the bar title as
  the page heading; set the bar title to `""` when the page heading already says it.
- `stackChromeOptions` is the `screenOptions` of every native stack. It sets the bar's interface
  style from the app theme; a stack without it draws light glass controls under the dark theme.
- The `SheetHeader` title grows with large text no further than the glass controls (1.3 times)
  and shrinks to fit before it truncates.
- `BackLink` is the in-page way back to a parent list shown in place rather than pushed on a
  stack (a mailbox's conversations over the mailbox list). It draws the registry chevron
  mirrored beside the parent's name; never type a "‹" character. A pushed screen uses the
  native stack back button instead.
- Retry and other text commands in a sheet or page (Try again, Retry loading) are the shared
  `Action`, inside a `SettingsAccentProvider` for the workspace, not a hand-built pressable.
- Rows in a workspace sheet or list page use the same groups as forms: `Group` or `Section`
  owns the surface and seams, a `formRow` pressable or a `SectionItem` around a `RecordRow`
  owns the padding (Calendars sheet, Mailboxes).
- `GlassButton` is the one Liquid Glass button: a 44-point capsule for a text label, a 44-point
  circle for a bar icon and a 56-point circle for the floating Save/Add. Labels are primary ink in
  both appearances; callers may place it but cannot resize or recolor its label.

Icons identify meaningful concepts, not every primitive setting. Resolve entity identities from
`src/product/entities.ts`; List and Project retain their glyph across pages, pickers and editors.
The chevron indicates navigation/selection, not a second action. Do not add overflow menus to fields
that have one clear setting interaction.

## Scan and navigation

Start with identity, then use short named sections grouped by the user's question: due/priority,
scheduling/effort, organization, details, or appearance. Keep related associations together (List
and Project). Optional means the user may leave a field blank; it does not mean the field is hidden.
Do not add Show more, More details, advanced accordions, or collapsed optional-field groups.
A scrollable form is acceptable. Avoid repeated labels, explanatory copy that repeats the control,
and empty sections. Conditionally omit inapplicable fields based on record type or availability.
Searchable picker sheets and overflow action menus remain appropriate for choosing values/actions;
they must not become a way of hiding the form itself.

## State and authority

Preserve drafts while scrolling, opening a picker, or recovering from a conflict. Cancel must not
write. Save waits for authoritative API acceptance and uses existing revision/idempotency rules.
The button says “Saving…” while a save runs. What is wrong shows under its field, or just above the
button when no single field is wrong, and everything typed stays. A save that worked shows nothing
([five questions](feedback.md#five-questions)). Date controls use the account planning timezone; forms have no record-specific
timezone selector.

## Review evidence

Check new/edit variants for each record type; selected and empty associations; long labels/values;
large text; keyboard scrolling; picker search/cancel; disabled/read-only states; and save conflicts.
Visually distinguish row-center alignment from content-card top alignment. Confirm optional fields
are reachable without disclosure and no existing draft or lifecycle action was lost.

## Record identity, tags, and actions

`RecordIdentity` is the common first section for task, reminder, project, and list create/edit.
It presents a growing title and Description together; Description maps to the domain's existing
notes or description property, without duplicating storage. A configurable record icon precedes
the title and opens one appearance sheet for icon and color. Cancel dismisses that sheet without
changing the draft; Done applies to the draft, and the form's Save persists it. Records without
appearance fields use their semantic icon rather than offering unsupported customization.

`LookRow` and `LookButton` offer the same icon, color and description for calendars, rituals, habits,
goals, budget buckets, categories, accounts and mail lists. On a saved record a look is saved when the
person taps Done, apart from the form's own Save. On a new record it waits until the record exists. An
icon suggested by the name shows until one is chosen.

A list is a slim row with a round icon and a count. A project is a larger card with a square icon, its
progress, the next step and a target date. Keep the two shapes apart wherever both can appear.

## What a create form asks first

- Show only what most people fill in: a new task asks for its title, description, day and list. A budget
  asks what and how much. A bill asks what, how much and how often. A memory is one sentence.
- Everything else goes in one `MoreOptions`, which opens by itself when a hidden field already has a value.
- An ordered list, such as a ritual's steps, uses `ReorderList`: hold and drag to move a row, tap to open
  its own sheet. Move up and Move down stay in that sheet and as VoiceOver actions.

`TagsField` renders individual removable badges in a wrapping grid with a 44-point plus button.
Adding opens a focused text entry; submit/Add commits a trimmed tag to the draft, Cancel abandons
it. Preserve domain limits (20 tags, 60 characters each), prevent duplicate tags, and allow long
badges to wrap. Do not ask people to enter comma-delimited metadata.

On a sheet, keep the X at the top right and `FormSave` at the bottom right. A stack screen keeps its
native leading Close or Cancel. Existing-record lifecycle actions
(complete, reopen, cancel record, archive, trash, restore) share the top-right action
control, reachable without scrolling. One action gets its own icon button; multiple actions use
the shared `RowActions` menu. Header glyphs are centered in their touch target;
content-card action glyphs retain top-right alignment. Record cancellation is distinct from
closing an unsaved draft. Preserve destructive confirmations and API conflict/move previews.

## Examples, compact settings, and action grouping

Use plausible, non-personal sample values as text placeholders, not instructions such as
“What needs doing?” or “Add a description.” Pair examples coherently: “Plan meals for the week”
and “Choose three dinners and make a grocery list.” Keep persistent accessible labels; examples
are never defaults or saved data. Search examples demonstrate a meaningful query.

Setting fields rest in one vertically centered row with the label leading and the value trailing.
Simple short text and numeric values edit directly in the trailing value area without expanding
the row (for example Estimate in minutes). Use an appropriate keyboard. Expand only controls
that need more space; Done returns to the compact row without losing draft changes. Title/description are content fields
and remain visible. Allow rows to grow for accessibility rather than forcing clipping.

Action menus show semantic icons. Put ordinary actions first, then a separated destructive
group at the bottom in red. Cancelling a record and deleting/trashing are destructive; dismissing
a picker or cancelling an unsaved editor is not a destructive record action. Preserve confirmations
and disabled states. `Dropdown` draws the hairline between groups and the destructive color.

## Form session state and Save

Use the shared FormSave floating 56-point glass button, inset from the bottom-right safe area,
with a plain checkmark and accessible “Save changes” label. Reserve scroll space below the final
field; keep the button reachable around the keyboard. Record actions stay top-right.

An untouched form says Close and dismisses without a discard prompt; Save is disabled. Explicit
field edits switch Close to Cancel, require discard confirmation, and enable Save subject to
validation, permissions, pending requests, and conflict safeguards. Merely opening a picker or
loading asynchronous defaults is not an edit. Once edited, the session stays edited even if a
value is changed back. Successful persistence closes the editor; failed saves preserve its draft.

## Tasks view shortcuts

The mobile Browse page promotes Upcoming and History as a horizontal card row above the remaining
view links, using the same visual hierarchy as pinned containers. Do not duplicate these shortcuts
in the list below. Inbox lives under Lists as the default destination for unorganized tasks; omit it from Browse.
Browse exposes Tasks and Reminders independently, plus History, Trash and Archive directly.

Primary page capture actions use a floating plus button with an accessible action name, rather
than a small Add text action in the heading or count row. Hide capture on History and Trash.
Completed task checkboxes use a plain check glyph inside their existing circular container.

Upcoming includes tasks/reminders due or reserved after today. Scheduled filters tasks with a
reserved time regardless of date. Keep these distinct, with short card descriptions explaining
the scope; History shares Upcoming’s prominent row and is not duplicated below.

The Tasks utility tab is named Browse. Keep Upcoming/History prominent, Scheduled in Task views,
Archive/Trash in Storage with distinct glyphs, and Task preferences in Preferences. Omit Add here.
History excludes archived containers; Archive excludes merely completed/cancelled projects.

## Filters and view configuration

Keep one top-right view-options control across list projections and container task pages. Use
Filters to open a focused sheet with compact labeled choices, followed by dates/tags. Do not
insert configuration fields into the result list. Changes preview immediately; Done dismisses
the sheet. Preserve list/project and fixed Tasks/Reminders scope; omit inapplicable type choices.

Global task views narrow by List and by Project through the searchable choice sheet used when
moving a task. A list or project browser and the Reminders view never offer these choices, so a
fixed scope cannot be filtered away. Choosing a list keeps only that list's projects on offer and
drops a project from another list; either choice returns tasks only and removes the Type choice.
A project chosen on its own stays when its own list is then chosen.
Both rows stay disabled until lists and projects have loaded, and while Type is Reminders. If
that read fails, both read Unavailable beside a retry. If a later refresh fails, the choices
already loaded stay usable beside the same retry, and the failure is the one alert every
failed read raises on the page. A selected list or project that is no
longer offered stays in its row under its name, or as Unavailable when it cannot be read; the row
and its chip always show the same label. Any list and Any project take no entity icon.

Due within offers Today, Tomorrow and Next 7 days above the date pickers. Each is a whole-day
range in the planning timezone, written to the same Due after and Due before bounds as the web
presets. A shortcut or a due date picked by hand replaces a due state such as Today & overdue,
and choosing a due state clears the range. A range edited by hand reads Custom range.

Sort by and Group by are presentation choices, separate from matching filters. Both are
titled groups in the shared menu, with its trailing check, not check characters prefixed to option text. Describe
choices in user language (Open & completed, Due date, Newest first), never raw enum values. Show
the effective sort/group summary next to the result count, including inherited defaults.

Active overrides/search use removable 44-point chips with readable values and explicit accessible
remove labels. Dates are formatted for people; a List or Project chip shows its name and a
shortcut range is one chip (Due within: Tomorrow) that removes both bounds. Reset filters preserves presentation and search;
Reset view returns to the destination's scope and saved defaults. Saving sort/group defaults is
a distinct explicit action with Sonner feedback and existing revision safeguards.


## Selection menus and dates

Finite single-selection settings such as Priority, Mail conversation layout and list density use
one compact label/value row that opens the shared menu on every platform. Compose the shared
`EnumChoice` (also exported as `Choice`); `components/dropdown.tsx` owns its surface, placement,
dismissal and selection marks. Do not expand enum options below the row, open a second menu design
or use Apple's SwiftUI Menu and Picker. Selection updates the visible value through the existing
draft/autosave callback. Two fixed, short values use `pair` and open nothing. Do not change a screen's persistence or confirmation semantics.

Vertically center the semantic field icon, leading label, trailing current value and accessory.
Use neutral value foreground across workspaces and explicit field metadata for semantic icons;
entity identities still come from the dictionary. Option labels start-align. The selected
option has a trailing check. Preserve disabled states and accessible label/current-value names. Page/view navigation retains its navigation controls;
multiselect, date/time and long searchable entity associations retain their appropriate editors.
This popup contract supersedes the earlier inline-enum expansion guidance.

Use the shared DateField for due dates, reserved time, project targets and date filters. On iPhone,
expand an Apple native inline calendar and, for timestamps, a native time wheel below the row;
Clear removes the value and Done collapses it. Date-only values remain date-only. Use the account
planning timezone for display and conversion, never a record timezone selector. Preserve locale
ordering and system accessibility. Do not add another custom calendar or raw timestamp editor on iOS.

## Undo feedback

Confirmed reversible task/reminder lifecycle actions offer Undo in a toast for six seconds,
including successful members of a batch. Name the confirmed action; never offer Undo for an
unconfirmed write. Each Undo is consumed once, uses the returned revision/updatedAt, reports its
own failure in a toast, and refreshes results and notification scheduling. A newer
change must cause a conflict, never be silently overwritten; the original API session bounds the
callback. Failed batch members remain selected. 

Container transitions can move/archive/complete children: do not advertise a false inverse.
Until the API supports transactional reversal of that whole operation, retain the explicit
confirmation and recovery flow instead of offering Undo. This is a bounded implementation gap,
not an exception to the goal of reversible actions.

References: Apple's [Pickers](https://developer.apple.com/design/human-interface-guidelines/pickers)
guidance favors contextual, predictably ordered selection and provides inline date and time
styles. [Undo and redo](https://developer.apple.com/design/human-interface-guidelines/undo-and-redo)
asks for predictable reversal and visible results. Our menu choices and Sonner actions
are nohmi's application of those principles, not claims of native UIKit menu or undo-manager behavior.

## Native Settings contracts

Settings uses the account utility navigation tree in [mobile frontend standards](mobile-frontend.md#settings-navigation-target).
Keep root search non-mutating: matching a preference opens its existing destination; it never saves,
creates or grants access. Profile, Security & Access, Connections, Activity Log, Goals & Motives,
Rituals, workspace configuration, Agents and app settings remain separate native-stack children.

Independent preference writes use partial updates and the revision the person reviewed. Serialize
writes shared by sibling editors; a rejection or uncertain result blocks further writes until an
explicit reload/review. Keep the attempted value visible. Do not adopt a remote revision and replay
an unreviewed draft. Dependent Profile, guidance, personal-record, ritual and financial-profile
forms use explicit Save. Preserve their immutable editing baseline and untouched server fields.
The existing Tasks preferences editor also retains one reviewed draft and explicit Save for its
capture, sorting, grouping, row-detail and search controls. This native editor choice does not change
the independent autosave contract of the other workspace preference rows.
Close becomes Cancel after edits; confirm discard and block dismissal during pending writes.
All dismissal paths, including system modal dismissal, use the same guard. Confirmation and a
separate Save reconcile text-policy conflicts; an already-committed result must not produce a
duplicate write. Current implementation gaps belong in the parity matrix rather than being
reclassified as platform exceptions.

Use searchable native sheets for timezone/place choices, the complete bundled timezone catalog
filtered through available DateTimeFormat support, and native time/date controls. Keep the one
account planning timezone; record editors do not create their own. A selected home place retains
its coordinates and adopts its returned timezone. Credentials use secure inputs and remain only
in their pending form; never persist an app-specific password, phone verification code or one-time
agent token in a receipt. Failed writes retain safe drafts; accepted or discarded credential forms
clear their secrets.

Provider setup is an explicit browser handoff when no registered native return exists. Browser
launch is not provider authorization; refresh authoritative connection state on return. Activity
states its latest-100 contract and filters only that loaded history; detail omits private before/after
payloads. iPhone due-alert permission/scheduling and server text-message policy are distinct
capabilities. Results follow the [five questions](feedback.md#five-questions).
Pull-to-refresh pulses the nohmi mark, with silent success and one toast on failure. Successful
background autosaves stay silent. Device acceptance never proves a visible banner, provider grant,
SMS delivery or background execution.

### Settings hierarchy and color ownership

General Settings uses a neutral ink accent. A workspace's Settings subtree uses that workspace's
accent, including child editors and guidance; Tasks color must not leak through reused controls.
Root workspace destinations have framed identity icons tinted with their own workspace color.
Labels stay leading and values trailing in compact centered rows. Long email addresses, timezone
names and identifiers must remain inspectable through wrapping or the focused editor; missing
artwork reserves its normal icon slot with a semantic fallback, never replacing the label.

Peer views such as Goals, Completed and Motives use a compact horizontal view switcher rather
than a vertical list of form choices. Activity separates compact filters from readable event rows;
metadata and identifiers are disclosed on demand. Connections leads with account identity,
services and actual status, then discloses sync details and consequential account actions.

Connected-account rows use provider-supplied profile photos with initials when missing or failed.
Account details open a native child page; they never expand inside the account list. Every Mail
or Calendar service label in connection permissions and status includes its workspace icon.


### Focused Settings detail pages

Use the shared action, read-only detail and identity rows for Settings content. A discrete action's
icon and label share one touch target; destructive actions are red, named and separated from
ordinary settings. Provider connection rows render canonical brand artwork, retaining Google's
required colors, rather than approximating logos. Provider photos use a safe initials fallback.
Choose a provider before selecting that connection's Mail/Calendar permissions; choosing services
never grants access before the existing authorization flow completes.

Security lists readable device summaries and opens technical metadata/revocation on a native
child page. Mark a session current only when the authenticated server response says `isCurrent`
is true; user-agent, IP and missing metadata cannot establish identity. That session leads the
page as "This iPhone" under This device; the rest follow under Other devices, most recently active
first. The session API returns no device name or platform, so a name is only what the user agent
supports: browser and operating system, "nohmi app" for the app's own signature, another client's
product name, or "Unknown device". A device row stacks the name over one line of recency
("Active 3 hours ago"); exact times, IP and the raw user agent stay on the child page. Sign out
sits in its own group below the ordinary account actions. Invitations have separate
list/create pages. Agents is one page of apps, upkeep and the person's own
automations, with a short page behind each row; setup material, token permissions and one-time secrets do not become a root-page wall.
Agents copy says "permissions", never "scopes", and names permissions in plain language; a
confirmation states what will happen in the same words as the screen it belongs to.
All existing human authority, role checks, scope confirmations and secret-clearing guards remain.

Notifications leads with device controls and links to separate Global and Finances text-policy
editors. Each dependent editor has a floating Save outside its scroll body and retains explicit
revision review/recovery. Deployment-unavailable Texting hides futile setup inputs but keeps actual
masked connection/consent state, legal material, refresh and named disconnect available. A code
already requested can still arrive; cancelling local setup never claims to recall it.

Workspace preferences group search, behavior and shared web/desktop presentation. Name choices
that affect other devices rather than suggesting that they change the iPhone layout. Say so when a
shared choice does change iPhone: Tasks row details and "Include finished and archived" apply to
iPhone task rows and task search as well as the web app, and their notes say what each shows. Tasks opens
its reviewed preferences editor directly, keeping guidance and device-notification links reachable.
Mail rules and Calendar sources use compact record rows and native child detail pages. Accepted
writes update the correct owner's cache; older reads cannot silently replace accepted state.

Personal editors use the shared fields, switches, action rows and native date/time controls.
Day multiselect opens a bounded native sheet with Done, not inline expanding settings rows.
API date/time/day values retain their existing formats. While Save is pending, disable every draft
input and reject queued native callbacks using the same synchronous save lock. Failed saves retain
the submitted draft; later input must not disappear when an earlier request closes the editor.
