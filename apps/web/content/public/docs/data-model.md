# Data model

Every record has one owner, one home and a history of who changed it.

::diagram ownership

## Who owns what

| Record | Owned by | The original is |
| --- | --- | --- |
| Conversation, message, draft | Mail | At the mail provider. Drafts start in nohmi |
| Task, list, project, habit, goal | Tasks | In nohmi |
| Event | Calendar | At the calendar provider |
| Time block | Calendar | In nohmi |
| Account, transaction | Finances | At the bank |
| Category, bill, budget, money goal | Finances | In nohmi |
| Page, collection | Notes | In nohmi |
| Memory | Memory | In nohmi |
| Ritual and its answers | Rituals | In nohmi |

Every record also belongs to one person. Ownership is part of each query, so one person’s data can’t come back for another.

## Links, not copies

When a page mentions a task, it stores the task’s id. Opening the page reads the task as it is now. If the reader has no access to Tasks, the link says so and doesn’t give away the title.

## Pages

A Notes page is one row. Its content is an ordered list of blocks in JSON, with text kept as inline Markdown. Agents read and write pages as Markdown, and edit by block id so that two edits to different lines don’t collide.

## Memories

A memory has a type, a value, the sources it rests on and an origin: `stated` by the person or `inferred` by an agent. A correction adds a revision instead of replacing the past. A stated memory can’t be overwritten by an inferred one.

## Money

Amounts are stored as whole cents, never as floating-point numbers. A pending charge and the posted one that replaces it count once. A transfer between two of your accounts is linked as a pair and left out of spending.

## Habits and weeks

A habit’s week runs Monday to Sunday in the time zone it began in. A day with nothing logged is `open`. It is never recorded as missed.

## Changing safely

| Rule | What it prevents |
| --- | --- |
| The client picks the id | A retry making a second copy |
| A change names the version it read | Overwriting a newer edit |
| Notes, tasks and memories go to Trash first | Losing something by accident |
| Undo is its own recorded change | A history with holes |

## Agent runs

A run has a start, an end and an outcome: `changed`, `nothing` or `failed`. A run that changed nothing still reports it, so silence is never mistaken for success.
