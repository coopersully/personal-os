# Progress: how each workspace is going

Every workspace has a page called Progress, and one page shows all five. They answer three questions: how
am I doing, what changed, and what one thing would help. Approved by Cooper on January 2, 2027.

## Rules

- **Compared only with yourself.** "Usual" is the middle value of the nine finished weeks before the last
  three. There is no score, no target nohmi made up, and no comparison with other people.
- **Slow to judge.** A number is behind when at least two of the last three weeks were clearly worse than
  usual: by a quarter, and by a fixed step for that number. Better works the same way the other way around.
- **Honest about not knowing.** Under six known weeks (five months in Finances) the page is gray and says it
  is too early. A source that can't be read is named and never counts as fine.
- **One suggestion at most**, as a card in the shared decision stack. "Not now" rests it for four weeks.
- **No alarm.** No red, no notification, no streak to lose.
- Hours with people, notes written, mail filed, tasks added and money spent are shown and never judged.
- Every number opens the records it counted. In Finances it opens Months.

## What is counted

| Workspace | Numbers | Can be behind |
| --- | --- | --- |
| Tasks | Finished, added, open over 60 days | Finished, open over 60 days, and more added than finished |
| Mail | Time to reply, filed for you, you moved back | Time to reply, you moved back |
| Calendar | Hours with people, evenings free, plans that clash | Evenings free, plans that clash |
| Finances | Kept and spent each month, from the same figures as Months | Kept |
| Notes | Notes written, older notes you came back to | Nothing |

Weeks run Monday to Sunday in the person's time zone, and only finished weeks count. Tasks that repeat are
left out. Progress in Tasks also has Habits and rituals, twelve weeks for each one, and how many goals have
no measure or are past their date. A good week for a habit is half its target, rounded up.

Everything is worked out when it is read, from records nohmi already keeps. There is no table for it. "Not
now" is kept with the other put-away decisions.

Open over 60 days leaves out a task handed to somebody in a shared project, because removing it may not
be the person's call. Filed for you counts
what an agent put away; rules leave no record of the day they filed something.

## Where it opens

- In each workspace's "…" and, on a wide window, its sidebar or toolbar.
- The page with every workspace: "How it’s going" in the "…" of Today and of the week's plan, and a row on
  Today on Sundays. A wide window has no "…", so the row stays all week there.

## Sorting old tasks

The suggestion in Tasks opens one question per task that has waited over 60 days: keep it or remove it, with
Undo. Removed tasks go to Trash. A kept task isn't asked about again on that device for 60 days.

## The coordinator's weekly look

Once a week, in the run that prepares the week, the coordinator reads the same numbers with
`get_workspace_progress`. It raises at most one workspace, and only when nohmi names one as behind and the
person hasn't said "Not now" (`putOff`). It asks that workspace's own agent to offer one concrete change as a yes/no
question. Three weeks after a change the person accepted, that agent says once whether it helped and offers
to undo it. It sends no message about any of this. Without an agent, the Progress page asks by itself.

## Limits

- How long someone has been waiting for a reply right now, plans made and kept, to-dos left in notes, and
  past budget limits are not stored by week, so no number is made from them.
- Evenings and clashes use the calendar as it is now. An event deleted since is not counted.
