# Today: briefing, rituals, widgets and Siri (decided December 7, 2026)

These files are the issue records for the Today work Cooper approved on December 7, 2026 ("all as
recommended"). By Cooper's instruction on December 9, 2026 they replace Linear issues for this work:
"Go ahead and just mark the issues in Markdown files in each of these documents, and then you can
merge them without Linear." Each issue file is added by the pull request that delivers it and kept
current there. Related Linear issue: NOH-59 (ritual card).

- Product contract: [master design 6.2](../../product/master-design.md#62-today-the-daily-operating-surface)
  and the ritual part of 6.6.
- Page contract: [Today page spec](../../design/pages/today.md#briefing-decisions-december-7-2026).

## Issues

| Issue | Title | Pull request | Base |
| --- | --- | --- | --- |
| [01](01-decisions-docs.md) | Record the decisions in the canonical docs | #502 | main |
| [02](02-glance-payload.md) | One glance payload: domain type, API, MCP | #505 | #502 |
| [03](03-ritual-resting-card.md) | Ritual resting card on web and macOS | #509 | main |
| [04](04-iphone-today.md) | iPhone Today briefing and ritual card | #515 | #505 |
| [05](05-web-today.md) | Web Today rebuilt as the briefing | #520 | #505 |
| [06](06-setup-morning-notification.md) | Today setup and the daily morning notification | #519 | #515 |
| [07](07-mac-widget-menu-bar.md) | Mac "Today at a Glance" widget and menu bar briefing | #513 | #505 |
| [08](08-iphone-widgets-siri.md) | iPhone widgets, Siri and Shortcuts | #517 | Mail #500 |
| [09](09-ritual-live-activity.md) | Ritual Live Activity | #518 | #517 |

## Stack and merge order

502 → 505 → 515, 520 and 513 → 519. 509 is independent of the stack. 517 and 518 sit on Mail's
widget target stack (#497 → #498 → #500) and merge only after that stack lands.

A link above resolves once its pull request has merged.
