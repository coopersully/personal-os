# One summary for every workspace

Outcome: a person opens a workspace, reads one sentence about it, and puts it away with one tap. Cooper
asked on December 25, 2026 for summaries that belong together, then for quieter and shorter ones that leave
the workspace bar in sight, and approved the
[second mockups](https://claude.ai/artifact/7qn8uVoH8BPjW4vUicogSk). The rules are in
[pictures](../design/pictures.md#the-summary-over-a-page). Mail's summary is tracked in its own checklist.

## Done

- [x] One shared summary over the page, with an X in the place of "…" and "Show summary" as its first row.
- [x] Tasks: what is left today, what is next, and Open task.
- [x] Calendar: the next event, and Join call, Directions or Open event. A question on the page goes first.
- [x] Finances: what is left until payday, what that is a day, and See bills.
- [x] Today: two lines at the top of the page, with nothing blurred.
- [x] The sky is the same height on all of them and says the page's name.

## Acceptance

- [x] Tests cover opening once a day, X, Show summary, problems, questions, empty pages and loading.
- [ ] Seen on an iPhone simulator with a Release build: each page with and without its summary, light and dark.

## Decisions

- iPhone only. The browser and the Mac keep their layout.
- Chosen while building, not by Cooper: a summary comes back once a day, and never covers a
  question its answer rests on, a lasting problem or an empty page.
