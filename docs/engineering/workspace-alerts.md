# Workspace alerts and icon counts

What each workspace may show on an iPhone, and who decides. Delivery itself (registration, retries, which
app shows an alert) is described in [the workspace apps](../issues/workspace-apps.md#notifications).

## Choices

`workspace_alert_settings` holds one row per person and workspace, and none until something is changed.
The defaults are in `packages/domain/src/workspace-alerts.ts`.

| Choice | Default | Applies to |
| --- | --- | --- |
| Count waiting decisions | on | all |
| Sound | on | all |
| New decisions: never, once a day, as they come | once a day; Finances as they come | all |
| Agent replies, updates | on | the workspaces that have them |
| Before an event: never, 0, 5, 10, 15, 30 or 60 minutes | 10 | Calendar, in noCalendar |

Turning a whole app off stays where it was: its switch, or iOS Settings. Quiet hours and the limits of 4 an
hour and 12 a day also cover decision alerts. Alerts before an event have their own limit of 30 a day.

## The count on the icon

- The number is `GET /v1/decisions/open` per workspace, the same count as the Decisions widget. A
  workspace's own app counts its own. nohmi adds up every workspace whose count is on.
- `POST /v1/native-push/badge` counts again. The app calls it when it opens, 4 seconds after an answer and
  when it is left with an answer not yet counted. Signing out clears the number.
- The server counts every 10 minutes and sends a push with only a number when it changed.
- A count that fails leaves the old number. It is never shown as zero.

## When decisions are news

`workspace_decision_counts` remembers how many the person knows about. The first count, and opening the
app, make everything known. An alert needs more than that, and enough time since the last one: an hour for
“as they come”, 20 hours for “once a day”. nohmi itself sends one of these at most every 4 hours.

## Before an event

The server looks for timed events the person attends, and reads the event again just before sending: a
moved, declined or deleted one sends nothing. One that is over 5 minutes late is dropped. The alert says
only “An event starts in 10 minutes.”, because Apple carries the text.

## What can still fail in production

- Apple refuses a workspace app's pushes while the push key doesn't cover its bundle ID. nohmi then shows
  the alert. The count on that app's icon changes only while the app is open.
- iOS can hold back pushes that only carry a number, in Low Power Mode for example. Opening the app fixes it.
- An app allowed before counts existed asks iOS silently to add them the next time it opens.
