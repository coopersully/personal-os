# Today and rituals

The rituals spec is [docs/design/redesigns/rituals/spec.md](../../design/redesigns/rituals/spec.md).
Today issue notes are in [docs/issues/today/](../../issues/today/).

## Today

December 18 keeps the verdict and Needs you in place and allows arranging the supporting
cards. One interruption preference supports workspace overrides and individual exceptions.
Validate the proposed ranking, grouping, batches and deferrals across real daily workflows.

The [proposed experience](../../design/pages/decision-inbox.md) exercises the glossary with
seven needs, six reversible decisions and five visible rows. Questions and repairs link to
their owners. The ranking examples and interaction tests are proposals.

Today answers **"what needs me today, and is everything else fine?"** It is the home screen and owns
no records.

**December 22 wins where it differs from the lists below:** the title says what the day needs and is
never a check time, check times are gone from the page, and the due ritual is a card last in
the header. Since December 30 the whole header is a landscape with the current weather, the day's
sentence sits on it, and the ritual is a small glass line over it. The checklist is above Needs you and
Handled for you folds. See the [iPhone page](../../design/pages/today.md#iphone-page-approved-december-22-2026).

Decided Dec 7 (all 20 as recommended), with later changes marked:

1. It owns only the briefing order, the morning and evening chart cards and the morning
   notification.
2. It opens on a one-line verdict ("2 things need you" / "You're clear"), then Needs you, Coming
   up, Handled for you. Changed Dec 25: the page opens on the day in a sentence, which the
   coordinator writes, never a count. Letters, tasks and events look as they do in their own
   workspaces. See the [iPhone page](../../design/pages/today.md#iphone-page-approved-december-22-2026).
3. No timeline: the next event plus leave-by, linking to Calendar's "now".
4. At most 3 checklist items, checkable in place; Needs you is capped at 5 across workspaces.
5. One morning notification daily, including quiet days, with an off switch. It comes through
   quiet hours like an alarm (Dec 7 decision card).
6. Every source shows when it was last checked. An unconnected or failed source is never counted
   as clear.
7. With no agent, the order is fixed rules. Cross-workspace ranking with reasons, a single decision
   stack and ritual pre-fill come only after an agent is added.
8. Widgets: lock screen inline and rectangular, home small and medium first. Locked phone shows
   counts only; titles are opt-in. The medium widget can check off or answer yes/no in place.
9. Mac: reshape "Today at a Glance" to verdict first, plus a menu bar count.
10. One shared glance payload feeds widgets, notification, menu bar and Siri.
11. Today takes 3 of the app's 10 Siri phrases: "What needs me today", "Play my briefing" and
    "Add to nohmi" (lands in the Tasks inbox).
12. Onboarding happens on the real briefing in three taps, then "You're set up", then an optional
    widget walkthrough and "add an agent". Defaults if abandoned: briefing at 7:30, rituals off.
13. Superseded: "Sunday plan is Tasks', payday is Finances'" became coordinator and Finances
    automation jobs on Dec 13.

The coordinator shows on Today (Dec 8 and Dec 13).

## Rituals

A ritual is the morning or evening chart: a short checklist the person does in any order (Dec 13, Dec 24).

Decided Dec 8, still in force:

- Rituals look special: their own card at the top of Today, not a Needs you row.
- Skip is one tap plus Undo. Keep the streak number, no warnings; drop 7-day dots.
- No full-screen takeover, no 30-second skip hold, no snooze.
- Mac floating card off by default, with a menu bar dot. On web nothing floats.
- Agents may pre-fill suggestions; a suggestion needs one tap to count. Agents never answer,
  finish or skip. An agent you direct may set a ritual up (Dec 25).
- Agents read past answers by default, with a switch to turn it off.
- Every ritual notifies by default (per-ritual switch). Live Activity is on by default for morning
  and evening.
- Decide steps use the Finances decision card style.

Changed Dec 13 to 14:

- Sunday plan and payday are no longer rituals (they had become rituals on Dec 9). The step engine
  (Ask, Show, Decide) stays for the chart.
- The charts are edited under Tasks.

Changed Dec 24:

- Steps are tiles on a dawn or night landscape and can be done in any order. Finish here ends early
  as done. Steps act: pick from To-do, sort what's left, look at tomorrow, rate, write or time.
  See the [spec](../../design/redesigns/rituals/spec.md#card-and-opened-ritual-cooper-december-24-2026).

Built: ritual resting card (509), Mac menu bar dot (559), iPhone Live Activity (560), Show and
Decide steps (561), Today briefing, glance, setup and morning notification (502 onward).

## Still open

- Decide steps and the morning and evening charts answer in the shared decision stack (Dec 21).
  Mail replies and Tasks agent items still open in their own workspace.
- Ritual pre-fill has no API.
- Real APNs delivery of the morning notification and the ritual card on a device are not verified.
