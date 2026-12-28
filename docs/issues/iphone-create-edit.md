# Make every create and edit screen simple, and let things look like yours

Outcome: a person can add a task, budget, bill, memory or ritual step without reading a long form, and
can recognize their own lists, projects, calendars and categories at a glance. Last build step of the
December 23 plan to restore the iPhone app's polish. Cooper approved the rest of the plan on December 23.

## Done

- [x] One look (icon, color, description) for lists, projects, calendars, rituals, habits, goals, budget
      buckets, categories, accounts and mail lists. Migration 0271, one read route and one change route, one iPhone sheet.
- [x] Lists as slim rows with round icons. Projects as cards with square icons, progress and next step.
- [x] Short forms for a new task, budget, bill and memory, with one shared More options.
- [x] Ritual steps in a list you drag, with one sheet for each step.
- [x] X at the top right and the saving button at the bottom right on every sheet.
- [x] A new budget bucket takes its categories in the same form.
- [x] The + on Accounts opens the bank sign-in on iPhone.

## Evidence

- `apps/api/src/routes/appearances.integration.test.ts`: ownership, kinds and limits against PostgreSQL.
- `features/appearance/look-editor.test.tsx`, `features/finances/category-look.test.tsx`.
- `features/finances/budget-plan.test.tsx`: a bucket that is added while its categories fail says so.
- `features/rituals/settings.test.tsx`: dragging, moving from the sheet, and steps that keep their identity.
- `components/launch-mark.test.tsx`, `placeholder.test.tsx`, `when.test.ts`, `app-tests/layout.test.tsx`.

## Decisions

- A look is stored in nohmi only. It never changes a Google or iCloud calendar.
- A look on a saved record is saved on Done, not with the form, so it can't be lost with a discarded draft.
- A memory saved without a tag is filed as "personal", because the API requires one.
- A Finances-only account sees and changes looks for its Finances records only.
- A record keeps its standard icon when looks can't be read.

## Remaining

- [ ] Look at the forms, the drag and the launch animation on a simulator.
- [ ] Agents can't read or change looks yet.
- [ ] "Replacement memory ID" in the memory editor still asks for an ID.
- [ ] The first-run tour returns once these menus settle, as the plan says.

## What could still fail

- Dragging a step uses the native gesture handler, which tests stand in for.
