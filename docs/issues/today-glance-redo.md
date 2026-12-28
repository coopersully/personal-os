# Redo Today at a Glance

Cooper asked on December 25, 2026 for a better loading state, a summary sentence at the top, tasks,
mail and events that look as they do in their own workspaces, and a page that is easy to take in at
a glance. [Mockups](https://claude.ai/artifact/VaSE74b2aSwr3KipF6b4Ep). The rules are in
[Today](../design/pages/today.md#iphone-page-approved-december-22-2026). It follows the
[December 22 redesign](today-ritual-redesign.md).

## The day in a sentence

- [x] The coordinator publishes a sentence with the records it rests on and when it runs out.
- [x] nohmi stops showing it when one of those records is done, moved or not readable by the reader.
- [x] Without one, the title is put together from the calendar and one need, and never counts them all.

## The page

- [x] Mail is a row of letters, tasks are Tasks' short rows, events are Calendar's rows.
- [x] The sun and the events left today are drawn in the sky when no ritual is due.
- [x] The website and Mac app share the sentence, letters, tasks and loading.

- [x] Tasks planned for today without a time or deadline show in the checklist, and the Tasks API's and
      agents' Today list includes them, as the Tasks page already did.
- [x] The bug sweep's note that the first questions load the old interface in a browser does not happen:
      Today only asks them on iPhone (`todaySetupAvailable`), and a test holds that.

## Loading

- [x] iOS shows the nohmi mark while the app starts, on the same color `LaunchMark` uses.
- [x] Today greets the person over shapes the size of what is coming.
- [x] An iPhone opens on what Today last showed that day. Another account, another day or a sign-out
      never sees that copy.
- [ ] Seen on an iPhone build that has the new start-up screen.

## Acceptance

- [x] Focused tests cover the sentence, letters, short tasks, Calendar's rows, a calendar that can't be
      read, loading, failure and the saved copy.
- [x] Looked at in a browser at iPhone width: full, one letter, clear, evening, loading and failed,
      in light and dark.
- [x] All browser acceptance, the web release and the Windows and Intel Mac builds passed on `36a4be9`. The
      Apple silicon job was cancelled before a runner picked it up, so it runs on main.
- [x] The [ritual changes](https://github.com/coopersully/personal-os/pull/765) edit the same page and merge
      onto this.
- [x] After the [shared motion change](https://github.com/coopersully/personal-os/pull/773): the sentence pops
      each time Today opens, and Today only polls while it is shown.
- [x] Checked on production on December 28: the coordinator writes the sentence, and planned tasks, letters
      and events arrive. The sentence was dropped when it named a task set for later today that is only in
      the checklist; every open task on Today's list now counts as something it can rest on.
- [x] The coordinator's order and reasons were dropped as a whole when it moved one row past a more urgent
      one, which happened on December 28. Now its order counts between rows that tie, and its reasons stay.
- [x] On December 28 the live line was also dropped by day when it named an appointment tomorrow, because
      tomorrow was only read in the evening. Now it is read whenever the line names something today lacks.
