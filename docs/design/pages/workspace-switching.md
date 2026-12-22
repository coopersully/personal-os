# Workspace switching

## Immediate user job

The Expo shell that replaces this one follows the
[shell contract](../mobile-frontend.md#shell-navigation-and-motion). This page describes the Vite shell.

Move directly between Today, Calendar, Tasks, Mail, and Finances without
mistaking temporary content for a committed destination.

## Surface grammar

| Visible group | Block | Purpose |
| --- | --- | --- |
| Desktop workspace rail | Navigation | Exposes all five workspace icons before contextual navigation; the active link has a selected surface. |
| Narrow workspace trigger | Orientation | Names the active workspace and opens the selector. |
| Workspace menu | Choice | Lists every destination in manifest order using its unframed identity icon and label. |
| Destination surface | Primary material | Appears only after the person selects a workspace and navigation commits. |

Above 900 px, the 64 px workspace rail keeps its full viewport height.
The primary navigation sits above the content, between any sidebar and docked chat.
Show one distinctive page title in this header. The native desktop app omits
breadcrumbs and qualifies shared destinations such as Conversations and To Do List. Browser headers keep their ancestor links. The contextual sidebar and resize handle
use the full workspace height. Reserve space at the top of the sidebar
for the workspace switcher when the rail is collapsed. Keep collection
controls aligned with the content column. The sidebar and content scroll
independently. On Mac, pinned views remain above the scrolling groups.
Keep Inbox first in Mail, Today above All and Upcoming in Tasks, and
Overview above Spending and Activity in Finances. Rail links and Go commands open today's tasks,
Conversations, My Finances and the current Calendar day with Follow Today.
Explicit links retain their requested scope. All in Tasks includes reminders.
Give each user collection a directory, a pinned-only option and icon choices. Today and Calendar have no contextual sidebar.
Each 48 px link has an accessible workspace name and a tooltip on hover or keyboard focus. The selected workspace uses a filled glyph and a colored control surface, with
no icon frame or inner border. Inactive workspaces use neutral outline glyphs. Today uses the same icon and target dimensions
as the other workspaces. Settings is a separate neutral link pinned
to the bottom and stays selected throughout account utilities. Route ownership
controls selection, so Reminders continues to highlight Tasks.

On Mac the expanded rail, profile and sidebar buttons use plain surfaces.
Keep hover, drag and keyboard focus visible. Use the same circular glass
switcher and leading inset on every workspace when the rail is collapsed. Switch on release over a destination. Keep the current route
on hover alone. The avatar sits at the bottom of the rail and moves to the
trailing app bar when the rail is hidden. It replaces the window pin.
The account menu shows identity, Agent Chat, Settings and confirmed logout.
Indent the named workspace settings and Agent Settings under Settings.
Agent Settings groups connected agents, setup, reviews, workspace access and
review policy. Keep account identity separate from the menu actions.
Agent Chat reveals the pane for the current workspace. Keep identity text
inside the web view. Use an AppKit pop-up for the compact switcher with the
mobile workspace icons, manifest order, current checkmark and Show workspace
rail. Keep the same profile menu in both rail states.
Put Workspace Automations immediately before Search nohmi in Mail and
Finances. Manage the financial profile in Finances Settings and use the
agent pane for finance conversations.
Dismissing either menu leaves the route alone. Reserve room for the compact
switcher beside the title. On Mac the window title bar owns the leading
rail and sidebar toggles and the trailing Search nohmi and chat buttons. Omit the contextual
toggle without a sidebar. Preserve drag handles and keyboard equivalents.
Use the native View menu for pane commands and Go for workspace navigation.
Returning to a Mac window restores pane state, recomputes native positions
and checks stale data without a reload. A drag interrupted by deactivation
returns to the last committed corner and size.

The Mac agent pane follows the sidebar motion and reduced-motion preference.
Dragging past half the minimum open width or pressing Home collapses it.
Restore the last usable width and the unsent draft on reopening.

In the Mac window the expanded contextual sidebar adapts between 13 and 16 rem
except in Settings, which keeps its full width. The header toggle and keyboard
shortcut share the existing collapse behavior. The keyboard handle remains
available even if both navigation columns are minimized.

On other hosts the narrow selector is a standard shadcn `DropdownMenu`. It does not preview routes,
mount destination trees, show live summaries, or move a custom hover indicator.
The menu is for choosing a destination, not inspecting one.

Settings is the final, visually separated utility destination in the narrow selector.
It remains neutral and is not treated as a colored workspace identity.
The desktop rail remains available when Settings is active. The
Settings sidebar has no account footer; its Account group contains Account and
Setup. Change password and Log out remain actions inside the Account page rather
than navigation destinations.

Today has no contextual sidebar; Tasks remains the workspace owner for
Reminders. Goals, Motives, Activity, and setup remain inside account utilities rather than
becoming workspace destinations. [Reviews](reviews.md) is a workspace-scoped dialog/drawer
opened from its attention alert, Settings header, or workspace search; it is not a separate
account utility or workspace identity.

At 900 px and below, the desktop rail/sidebar is replaced by a persistent bottom
app bar styled as a floating pill with a translucent theme surface and 20px backdrop
blur. It sits above the safe area, with inset edges and a bounded width. Scrollable
panes extend behind it and include trailing space to keep the final item reachable.
The workspace selector remains at the top left. The bottom bar exposes
at most three stable primary destinations, followed by “more” when the workspace
has additional pages. More opens a shared modal Drawer containing the full page
hierarchy, including account/list children. Mark the selected primary destination;
mark More when the current page is outside those shortcuts. Preserve safe-area
insets and reserve content space for the bar.

Tasks exposes tasks and reminders; Mail exposes inbox, snoozed, and drafts;
Finances exposes overview, spending, and budget. Calendar exposes day, week, and
month while preserving the current date/query. Today exposes today and goals.
Settings uses its first three canonical destinations and More for the full list.
Creation, search, filtering, and review actions belong in the top header; opening
an editor may still use the existing dialog or floating editor surface.

Tasks, Mail, Finances, and Settings share the title/header frame. On mobile,
workspace actions occupy row one and the editable title sentence row two. Today
uses a compact single row. Desktop contextual sidebars retain their workspace
identity and page hierarchy.

## Interaction contract

Desktop links navigate on activation only. Hover and focus expose their labels
without navigating or prefetching destination data. Normal Tab navigation, Enter,
and browser link actions remain available. The active link has `aria-current="page"`.

For the shared web selector:

1. Opening the selector performs no route data prefetch and does not change the
   visible workspace.
2. Each menu item contains one workspace identity icon and one label. The
   current item also exposes `aria-current="page"`, a filled glyph, and a selected surface.
3. Pointer hover and keyboard focus use the standard menu highlight only. They
   never mount, animate, or navigate a destination.
4. Selecting an item navigates immediately to that workspace's default route.
5. Dismissing the menu with Escape or by moving focus away leaves the current
   route and content unchanged.
6. Destination loading, error, and freshness behavior belongs to the selected
   route after navigation, not to the selector.

## Accessibility and responsive behavior

- The trigger exposes menu state through the shared dropdown primitive.
- Every destination remains a normal linked menu item with keyboard navigation.
- Workspace identity is carried by accessible names, tooltips, and stable glyphs;
  color is never the only cue.
- No hidden or inert destination tree exists behind the menu.
- The desktop rail and mobile dock consume the same workspace manifest order.

## Acceptance checks

- Hovering and focusing every item leaves the current workspace unchanged.
- Opening the selector issues no destination-specific preview requests.
- Selecting each item navigates once and preserves normal route loading states.
- The current destination is announced and visibly selected.
- Escape closes the selector without changing the route.
- Desktop, 320 px layout, high contrast, and reduced motion remain usable.

All desktop contextual sidebars share one collapse control at their trailing edge. Drag inward to collapse to a 48px icon rail and outward to restore the fixed 256px sidebar; arbitrary width expansion is unavailable. Arrow keys, Home/End, and Enter/Space provide keyboard equivalents. The shared preference persists across workspaces. The sidebar, primary app bar, and secondary app bar share the sidebar surface token, without a resting divider at the sidebar edge. The workspace rail uses a slightly lighter semantic surface in each theme.

The desktop workspace rail can also be minimized by dragging its trailing edge inward (or using Home/ArrowLeft on its handle). The compact picker then occupies the leading slot in the primary app bar. Reserve space for it independently of the contextual sidebar state. The picker includes Show workspace rail. Outside Mac glass mode it also includes Settings. The minimized preference persists across routes and reloads; mobile navigation is unchanged.

Rail and sidebar width changes, header space reservation, and the compact picker slide use the shared fast motion duration (140ms) and spatial easing. Layout moves with the controls; hidden navigation is inert. Reduced-motion users receive the same final layout immediately.

The compact picker uses the active workspace's filled, unframed icon and colored selection surface. Dropdown destinations use neutral outline icons; only the current workspace receives its palette, filled icon, and selected surface, matching the rail.

Primary and secondary navigation text remains on one line and clips at constrained widths. Mail sync timing is available from the Sync button tooltip on hover or keyboard focus instead of taking permanent header space.

Minimizing the rail from its keyboard handle transfers focus to the compact picker.
Showing the rail returns focus to its active workspace link, never to an inert control.

The contextual sidebar's Shadcn provider is controlled by the same persisted state as its
collapse handle and width. Cmd/Ctrl+B and collapsed-item tooltips therefore follow the
visible sidebar. Mail sync recovery details open in a portaled popover, outside clipped
navigation chrome; the compact Sync/Retry action remains reachable at narrow widths.
The shortcut only changes the preference while a desktop contextual sidebar is present.
Collapsing while focus is inside that sidebar transfers focus to its persistent handle;
every surviving icon destination supplies its label to the Shadcn tooltip primitive.
Mail sync details open automatically only after a user-started sync fails. Background
account-query errors expose the details control without opening it or stealing focus.

The selected picker row has a filled identity glyph, explicit check and a second
line reading “current workspace”. Other rows retain their single label. Keep the
existing palette and highlight tokens; selected meaning must not rely on color.
The second line uses the shared brief content fade and reduced-motion policy.

Mobile scroll owners use `--mobile-app-bar-clearance`, including the full backdrop
fade and safe area, so the last content can scroll entirely above the decoration.
Page and pane scroll owners use the same value without double-insetting panes.
