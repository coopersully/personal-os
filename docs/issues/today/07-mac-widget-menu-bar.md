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

- After merging #505 at 4b538ebd (main with the Mail widgets): `cargo test` 90 passed; `swift test`
  for the macOS package 173 passed; `build-widgets.sh` built the extension with the Today, Mail and
  Finance sources together.
- A debug bundle (`tauri build --debug --bundles app`, separate review identifier so the installed
  app's settings and Keychain session are untouched) launched against the worktree's local API and
  showed the sign-in window.
- Not run: signing in to a fixture account and opening the real menu bar dropdown (no app-control
  approval in that session), and the widget gallery, which needs a signed, installed bundle.

## Review fixes (head dc84de28)

- **Reused glance read as current (blocking).** When `/v1/today/glance` fails, times out or
  returns another version, the host reuses the last glance for the same account and sets
  `todayGlanceStale: true` (`coordinator::choose_glance`). The widget and menu bar treat
  `stale || todayGlanceStale` as stale. The snapshot's own `stale` is untouched, so Tasks &
  Reminders is not degraded.
- **Finance rows without the opt-in.** The menu bar hides finance-review rows and the money line
  unless `NativeSnapshot.financesVisible(in:)` holds for the Mac's ambient (widget) workspaces,
  the one gate the Finance widgets and the Today glance widget snapshot also use. Finances in the
  pet alone does not open it.
- **Out-of-order menu updates.** `today_menu` bypasses the action queue and the startup gate. Each
  update carries the companion's increasing sequence, and the host drops any that is not newer,
  so a signed-in menu cannot overwrite the cleared one after sign-out.
- **Menu rebuilt every refresh.** The host keeps the current menu and its items alive until it
  is replaced. It skips unchanged entries, changes text in place when the items are the same,
  and rebuilds only when the structure changes.
- **Inert widget parameters.** The unused Mail, Goals and Motives shortcut parameters are
  removed from the widget configuration.
- Calendar rows need a `calendar:` id prefix. Both surfaces say "N more in nohmi".
  `TodayMenuModel.items` is marked as a test helper.

## Glance contract update (#505 at 246c6d69)

- `no_access` verdict: "nohmi can't see your workspaces from here". It never ages into
  "Last checked", shows no menu bar count and no "N more in nohmi".
- An unknown future verdict kind decodes as `unknown` and shows as stale instead of blanking the
  widget and menu bar.
- `uncheckedWorkspace` gives "Couldn't check Mail". Last-checked lines name the day in the
  person's zone ("Last checked yesterday 6:10", "Last checked Dec 7 6:10").
- The money line is Finance's own sentence from the glance and is absent when Finance can't tell.

## Follow-ups

- Wire Calendar's model into the seam when #511 lands.
- Unverified on a device: a structural change that lands while the tray menu is open still
  replaces it. Text-only changes now update in place.
- Removing the three widget parameters may reset an already-placed widget's configuration to
  its defaults.
- Expect a conflict with Mail's #498 in `build-widgets.sh` and the widget bundle list; keep both
  sides.
