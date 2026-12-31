# Settings that show what they do

Requested by Cooper on Dec 31, 2026: headers that only describe the options below them should be a small live
picture of those options (“when you change conversation layout, it should show you”), names like “agent triage
preferences” should make sense, and blocks of text should be shorter, a picture, or both. The rules are in
[the Settings page](../design/pages/settings.md#pictures-and-words).

## Workspace pages

- [x] Pictures for Mail swipes, row size and window; Calendar week and window; Finances spending, Spending
  page and month end; Tasks row details; widgets on a locked phone; a text message.
- [x] Plain names and one short line at most under a group.
- [x] Row size and list width change Mail's list.
- [x] Settings that changed nothing are not shown. Stored values are kept.
- [x] The agent's notes: one “Your agent” group, plain choices, no version numbers.
- [x] Notifications, Texting, Widgets and briefing text shortened. The SMS consent wording stays whole.

## Front page

- [x] “Your day” on top of Settings on iPhone: drag the sun (morning briefing), the ends of Work and the moon
  (when quiet starts). Each saves on release. The rows under it change the same things without a drag.
- [x] One tap switches Mail, Finances and Tasks alerts on this iPhone.
- [x] Workspaces are colored tiles. Notes has no settings, so it has no tile.
- [x] The shared rules are called “Texts and alerts”, because they hold alerts as well as texts.
- [ ] Seen on a real iPhone: dragging inside the scrolling page, and the alert tiles.

Not built: “only what needs me” per workspace, which needs the server to sort alerts first. Alerts for due
tasks are made on the iPhone and do not wait for quiet hours to end; neither does the morning briefing.

## After the merge

- [x] The browser test for an unconfirmed save used the old name “Show tags”. Fixed with PR 896.
- [x] The Tasks review of changed preferences names settings the way the page does.
- [x] Tests for the new settings code, after main's branch coverage fell to 93.99% (the floor is 94%).
