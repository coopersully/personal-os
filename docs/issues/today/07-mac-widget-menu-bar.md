# 07: Mac "Today at a Glance" widget and menu bar briefing

- **Status:** in review (#513)
- **Pull request:** #513, base #505
- **Decisions:** 15

## Scope

- **Widget.** The existing "Today at a Glance" widget leads with the verdict, then the top needs-you
  rows, the next event, and "N more in nohmi". "Tasks & Reminders Today" is unchanged.
- **Menu bar.** The menu bar shows the needs-you count, or "–" when the glance is stale. Its
  dropdown is the briefing: verdict, up to 5 rows that open the record, next event, money line,
  handled count, per-source last-checked lines and Open Today.
- **Shared with Calendar.** Today owns the shared menu bar composition (`today_menu.rs`), with an
  empty slot for Calendar's title fragment and rows from #511.

## Acceptance

- A glance older than 15 minutes, or one that failed to refresh, reads as stale, never clear.
- Title cases: "2 · dentist 40m", "2", empty, the fragment alone, "– · dentist 40m".
- Today's next-event row is dropped when Calendar rows are present.

## Verification

- `cargo test`: 86 passed. `swift test` for the macOS package: 124 passed.
- `build-widgets.sh` built the widget extension.
- Not run: an installed, signed app, the widget gallery, and the real menu bar.

## Follow-ups

- Wire Calendar's model into the seam when #511 lands.
- Unverified: rebuilding the tray menu while it is open may close or redraw it.
- Expect a conflict with Mail's #498 in `build-widgets.sh` and the widget bundle list; keep both
  sides.
