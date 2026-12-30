# Decisions that say what they do, and one row of Mail filters

Requested by Cooper on Dec 30, 2026: All hid useful mail that sat under Filed; task decisions didn't say
whether an answer deletes, keeps or moves a task; the next card should be in sight under the current one;
Finances asked questions that weren't a yes or no and showed tool names; and views, lists and inboxes in
Mail should be one row. The rules are in [decisions](../design/decisions.md) and
[the Mail page](../design/pages/mail.md).

## Decisions

- [x] Every button names its result. Labels are required, so no card can fall back on Yes and No.
- [x] Tasks says whether the task is added, removed, kept or moved, with one line on what stays.
- [x] An answer that removes something has a red button.
- [x] A card with one answer has one button.
- [x] The next question is drawn whole under the front one, also when another owner asks it.
- [x] The Tasks channel and agent tools use the same words, and agents no longer explain how to answer.

## Finances

- [x] Questions only an agent can answer (record ids, a fresh read, lists of changes) leave the person's
  decisions, counts, Reviews and notifications. The agent still sees them.
- [x] An uncategorized charge comes with a suggested category from what the person did with the same
  merchant, or the category it arrived with. Nothing is applied until the answer.
- [x] Summaries say what is asked in plain words, without ids, field names or tool names.

## Mail

- [x] All shows every conversation in the inbox, from every sender, plus starred and waiting ones that were
  archived (Cooper, Dec 30: “It’s not kind of all”). Snoozed mail, Spam and Trash keep their own views.
- [x] Main is what the rules kept in front, Updates (was Filed) is the rest.
- [x] Views, folders and lists share one row, nohmi's own first. The folder and account pickers are gone.
- [x] `list_mail` takes `rules: all`, so agents can read the same view.

## Evidence

- `decision-stack.test.tsx`, `finance-stack.test.tsx`, `finance-decisions.test.tsx`, `item-review.test.tsx`
  and `agent-screen.test.tsx`: labels, the next card, one-answer cards and the red button.
- `category-suggestion.integration.test.ts` and `work-item-projection.test.ts`: what a person is asked.
- `upkeep.integration.test.ts` and `mail-screening.integration.test.ts`: All, Updates and the sender after next.
- `mail.test.tsx`, `mail-navigation.test.tsx` and `browser-workspace.test.tsx`: one row on iPhone and in the
  browser.

## Remaining

- [x] After deployment: check the open Finance questions in production. Questions only an agent can
  answer no longer count as the person's, and charges come with a suggested category. The suggestion
  showed the bank's raw category code, so category names now read as words on decision cards, their
  confirmations, category pickers and the reasons the API writes.
