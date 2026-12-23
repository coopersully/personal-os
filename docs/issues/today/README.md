# Today: briefing, rituals, widgets and Siri (decided December 7, 2026)

These files are the issue records for the Today work Cooper approved on December 7, 2026 ("all as
recommended"). By Cooper's instruction on December 9, 2026 they replace Linear issues for this work:
"Go ahead and just mark the issues in Markdown files in each of these documents, and then you can
merge them without Linear." Each issue file is added by the pull request that delivers it and kept
current there. Related Linear issue: NOH-59 (ritual card). The [repository tracking lifecycle](../../engineering/work-context.md#mandatory-tracking-lifecycle)
now supersedes the original Today exception.

- Product contract: [master design 6.2](../../product/master-design.md#62-today-the-daily-operating-surface)
  and the ritual part of 6.6.
- Page contract: [Today page spec](../../design/pages/today.md#briefing-decisions-december-7-2026).

## Issues

| Issue | Title | Pull request | Base |
| --- | --- | --- | --- |
| [01](01-decisions-docs.md) | Record the decisions in the canonical docs | #502 | main |
| 02 | One glance payload: domain type, API, MCP | #505 | #502 |
| 03 | Ritual resting card on web and macOS | #509 | main |
| 04 | iPhone Today briefing and ritual card | #515 | #505 |
| 05 | Web Today rebuilt as the briefing | #520 | #505 |
| 06 | Today setup and the daily morning notification | #519 | #515 |
| 07 | Mac "Today at a Glance" desktop widget and menu bar briefing | #513 | #505 |
| [08](08-iphone-widgets-siri.md) | iPhone widgets, Siri and Shortcuts | [#517 — iPhone briefing](https://github.com/coopersully/personal-os/pull/517) | main |
| 09 | Ritual Live Activity | #518 | #517 |
| [10](10-decision-inbox.md) | Full-day order, batches, chart cards and interruptions | [718](https://github.com/coopersully/personal-os/pull/718) and its follow-up | main |

## Stack and merge order

502 → 505 → 515, 520 and 513 → 519. 509 is independent of the stack. Mail’s shared widget target and the ritual Live Activity are now on main. Issue 08 uses that target.

Link each remaining record when its pull request lands.
Decision numbers refer to the [numbered decisions](../../design/pages/today.md#numbered-decisions)
in the Today page spec.
