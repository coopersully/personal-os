# Upkeep and automations

Upkeep is an agent that keeps one workspace tidy on a schedule. It runs in the app you connected, on the plan you already have there.

::phones upkeep: What the Mail agent does, and when it runs. | chat: Each workspace has one conversation with its agent.

## Turn it on

1. Open **Agents** and choose **Turn on**. The page says what the agent does, what it never does and how often it runs.
2. Finish in Claude or Codex. nohmi hands over the request. Allow nohmi’s tools there, so a run doesn’t stop to ask.
3. Wait for the first run. The page shows its result. If nothing arrives, it says what to check.

## What each one does

| Agent | It does | It asks before |
| --- | --- | --- |
| Mail | Sorts, summarizes, drafts replies | Sending |
| Tasks | Orders the day, closes what it can prove is done | Moving a deadline |
| Calendar | Finds clashes, free time and plans with no event | Anything others will see |
| Finances | Categorizes charges, spots transfers, closes the month | Anything it isn’t sure about |
| Notes | Fills in titles and links at night | Moving or combining pages |

## The coordinator

The coordinator looks across all your workspaces. It writes [Today](/docs/today/)’s sentence, puts what needs you in order and drafts the [Sunday plan](/docs/tasks/#the-sunday-plan).

## Make your own

Say what you want in your own words, such as “Every Friday, tell me which subscriptions went up.” Pick when it runs and what it may use.

It starts out able to read only, and it never sends mail, pays or deletes. You can change, pause or delete it.

## Chat with a workspace

Each workspace has one conversation with its agent. Ask a question or leave a job, and it answers on its next run. For an answer right now, ask in the app you connected.

## If a run doesn’t happen

Open the agent on the Agents page. It shows the last run and what to check. Most often a tool in Claude or Codex still needs to be allowed.
